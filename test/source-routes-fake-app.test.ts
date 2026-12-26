import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import type { App } from "../src/api/app.ts";
import { memoryReplayDedupe } from "./support/memory-replay-dedupe.ts";
import { testCore } from "./support/build-app.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../src/auth/portal-identity.ts";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { scopeId } from "../src/types.ts";

const SECRET = "source-routes-fake-app-secret".repeat(2);

async function listen(app: App): Promise<{ server: Server; base: string }> {
  const server = createServer(app, { ...testCore(), replayDedupe: memoryReplayDedupe(), signingSecret: SECRET });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return { server, base: `http://localhost:${(server.address() as AddressInfo).port}` };
}

async function post(base: string, path: string, body: unknown, as?: string): Promise<Response> {
  const signed = withSourceAuthNonce(path, SECRET);
  const raw = JSON.stringify(body);
  return fetch(`${base}${signed}`, {
    method: "POST",
    headers: {
      ...signedHeaders(SECRET, "POST", signed, raw),
      ...(as
        ? { [PORTAL_IDENTITY_HEADER]: await mintPortalIdentity({ p: as, exp: Date.now() + 60_000 }, SECRET) }
        : {}),
    },
    body: raw,
  });
}

describe("POST /v1/directory", () => {
  let server: Server;
  let base: string;
  const upserts: unknown[] = [];

  before(async () => {
    const app = {
      upsertDirectory: async (_tenant: unknown, members: unknown) => {
        upserts.push(members);
      },
    } as unknown as App;
    ({ server, base } = await listen(app));
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("refuses a push with no members, channels or groupMembers", async () => {
    upserts.length = 0;
    const r = await post(base, "/v1/directory", { workspaceUrl: "https://x.slack.com" });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { error: string }).error, "bad_request");
    assert.equal(upserts.length, 0);
  });

  it("refuses a push whose member type is not a principal type", async () => {
    upserts.length = 0;
    const r = await post(base, "/v1/directory", {
      members: [{ principalId: "U1", displayName: "Ann", type: "robot" }],
    });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { error: string }).error, "bad_request");
    assert.equal(upserts.length, 0);
  });

  it("stores the id, name, type and bot mark of a member whose avatar is not https, and nothing else", async () => {
    upserts.length = 0;
    const r = await post(base, "/v1/directory", {
      members: [
        {
          principalId: "U1",
          displayName: "Ann",
          type: "internal",
          avatarUrl: "http://x.test/a.png",
          isBot: true,
          extra: 1,
        },
      ],
    });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, members: 1 });
    assert.deepEqual(upserts, [[{ principalId: "U1", displayName: "Ann", type: "internal", isBot: true }]]);
  });
});

describe("POST /v1/apps/:id/rollback and /redeploy", () => {
  let server: Server;
  let base: string;
  const rollbacks: unknown[][] = [];
  const redeploys: unknown[][] = [];
  const deployment = {
    id: "dep-1",
    name: "envy",
    ownerScopeId: scopeId("personal", "U1"),
    createdBy: "U1",
    currentVersion: 2,
    status: "running" as const,
    endpoint: null,
    versions: [{ version: 1, createdAt: 1, entrypoint: "x", snapshotDir: "/tmp" }],
  };
  const redeployBody = { entrypoint: "node app.js", files: [{ path: "app.js", data: "listen" }] };

  before(async () => {
    const app = {
      listApps: async () => [deployment],
      getApp: async (idOrName: string) =>
        idOrName === deployment.id || idOrName === deployment.name ? deployment : null,
      canManageApp: async (_id: string, caller: { actorId: string }) => caller.actorId === "U1",
      rollbackApp: async (...args: unknown[]) => {
        rollbacks.push(args);
      },
      redeploy: async (...args: unknown[]) => {
        redeploys.push(args);
        return deployment;
      },
    } as unknown as App;
    ({ server, base } = await listen(app));
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("refuses rollback and redeploy from someone who cannot manage the deployment", async () => {
    rollbacks.length = 0;
    redeploys.length = 0;
    const rolled = await post(base, "/v1/apps/dep-1/rollback", { version: 1 }, "U2");
    assert.equal(rolled.status, 403);
    assert.deepEqual(await rolled.json(), {
      error: "forbidden",
      message: "You don't have permission to do this. Ask an administrator if you need access.",
    });
    const redeployed = await post(base, "/v1/apps/dep-1/redeploy", redeployBody, "U2");
    assert.equal(redeployed.status, 403);
    assert.deepEqual(await redeployed.json(), {
      error: "forbidden",
      message: "You don't have permission to do this. Ask an administrator if you need access.",
    });
    assert.equal(rollbacks.length, 0);
    assert.equal(redeploys.length, 0);
  });

  it("refuses a rollback whose version is not a number", async () => {
    rollbacks.length = 0;
    const r = await post(base, "/v1/apps/dep-1/rollback", { version: "1" }, "U1");
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { error: string }).error, "bad_request");
    assert.equal(rollbacks.length, 0);
  });

  it("rolls back and redeploys for a manager and names them as the actor", async () => {
    rollbacks.length = 0;
    redeploys.length = 0;
    const rolled = await post(base, "/v1/apps/dep-1/rollback", { version: 1 }, "U1");
    assert.equal(rolled.status, 200);
    assert.deepEqual(await rolled.json(), { ok: true });
    assert.deepEqual(rollbacks, [["dep-1", 1, "U1"]]);
    const redeployed = await post(base, "/v1/apps/dep-1/redeploy", redeployBody, "U1");
    assert.equal(redeployed.status, 200);
    assert.deepEqual(redeploys, [["dep-1", redeployBody, "U1"]]);
  });

  it("answers 404 for a deployment that does not exist", async () => {
    rollbacks.length = 0;
    redeploys.length = 0;
    assert.equal((await post(base, "/v1/apps/nope/rollback", { version: 1 }, "U1")).status, 404);
    assert.equal((await post(base, "/v1/apps/nope/redeploy", redeployBody, "U1")).status, 404);
    assert.equal(rollbacks.length, 0);
    assert.equal(redeploys.length, 0);
  });
});
