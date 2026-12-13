import "./support/auto-fake-sprites.ts";

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { buildApp, testCore } from "./support/build-app.ts";
import { createServer } from "../src/api/server.ts";
import { fileArtifactId } from "../src/files/file-artifact-store.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { scopeId } from "../src/types.ts";
import { testConfig } from "./support/test-config.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";

const SECRET = "file-web-url-secret".repeat(3);
const WEB = "https://app.example/";

describe("a file the agent API returns carries the web address that opens it", async () => {
  const servers: Server[] = [];
  let fileId: string;
  let sharedId: string;

  const token = () =>
    mintCapabilityToken(
      {
        actorId: "U1",
        scopeId: scopeId("personal", "U1"),
        audienceScopeId: scopeId("personal", "U1"),
        internalAudience: true,
        aud: CONTROL_PLANE_AUD,
        exp: Date.now() + CAPABILITY_TTL_MS,
      },
      SECRET,
    );

  const serve = async (urls: { portalUrl?: string; publicUrl?: string }) => {
    const built = buildApp(
      testConfig({
        signingSecret: SECRET,
        ...(urls.portalUrl ? { publicWebUrl: urls.portalUrl } : {}),
        ...(urls.publicUrl ? { publicUrl: urls.publicUrl } : {}),
      }),
    );
    const server = createServer(built.app, {
      ...testCore(built),
      replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
      signingSecret: SECRET,
      ...urls,
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    fileId = fileArtifactId("ledger", "out", 0);
    await built.files.put({
      id: fileId,
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      name: "ledger.txt",
      path: `artifacts/${fileId}/ledger.txt`,
      mimetype: "text/plain",
      data: Buffer.from("quarterly ledger"),
      direction: "out",
    });
    sharedId = fileArtifactId("memo", "out", 0);
    await built.files.put({
      id: sharedId,
      ownerScopeId: scopeId("personal", "U2"),
      createdBy: "U2",
      name: "memo.txt",
      path: `artifacts/${sharedId}/memo.txt`,
      mimetype: "text/plain",
      data: Buffer.from("team memo"),
      direction: "out",
    });
    await built.acl.grant(
      testTenant,
      {
        ownerScopeId: scopeId("personal", "U2"),
        ref: sharedId,
        granteeScopeId: scopeId("personal", "U1"),
        permission: "read",
        grantedBy: "U2",
      },
      "U2",
    );
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    return async (method: string, path: string, body?: unknown) =>
      (await (
        await fetch(`${base}${path}`, {
          method,
          headers: { "x-agent-capability": await token(), "content-type": "application/json" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
      ).json()) as Record<string, unknown>;
  };

  let call: Awaited<ReturnType<typeof serve>>;
  before(async () => {
    call = await serve({ portalUrl: WEB });
  });

  after(async () => {
    for (const server of servers)
      await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
  });

  it("on the file itself", async () => {
    assert.equal((await call("GET", `/v1/files/${fileId}`)).url, `${WEB}files/${fileId}`);
  });

  it("on every file in the listing", async () => {
    const page = (await call("GET", "/v1/files")) as {
      owned: { id: string; url?: string }[];
      shared: { id: string; url?: string }[];
    };
    assert.deepEqual(
      page.owned.map((file) => file.url),
      [`${WEB}files/${fileId}`],
    );
    assert.deepEqual(
      page.shared.map((file) => file.url),
      [`${WEB}files/${sharedId}`],
    );
  });

  it("on a file found by search", async () => {
    const found = (await call("POST", "/v1/search", { query: "quarterly" })) as {
      hits: { id: string; type: string; url?: string }[];
    };
    assert.deepEqual(
      found.hits.filter((hit) => hit.type === "file").map((hit) => [hit.id, hit.url]),
      [[fileId, `${WEB}files/${fileId}`]],
    );
  });

  it("from the public address when no web address is configured", async () => {
    const fallback = await serve({ publicUrl: "https://public.example/" });
    const expected = `https://public.example/files/${fileId}`;
    assert.equal((await fallback("GET", `/v1/files/${fileId}`)).url, expected);
    const found = (await fallback("POST", "/v1/search", { query: "quarterly" })) as {
      hits: { type: string; url?: string }[];
    };
    assert.deepEqual(
      found.hits.filter((hit) => hit.type === "file").map((hit) => hit.url),
      [expected],
    );
  });
});
