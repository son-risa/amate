import { testTenant } from "./support/test-tenant.ts";
import "./support/auto-fake-sprites.ts";

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { type Core } from "../src/wiring.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { createServer } from "../src/api/server.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";
import { testConfig } from "./support/test-config.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";

const OIDC = "oidc:1111111111111111111111111111111111111111111111111111111111111111:am9yZGFu";
const EVIDENCE = "SSO email jordan@acme.test matched the Slack-verified directory email";

describe("refusing a principal link speaks the admin's language", () => {
  const SECRET = "principal-links-ja-source-secret".repeat(2);
  let server: Server;
  let base: string;
  let built: Core;
  let nonce = 0;

  const signed = (method: string, rawPath: string, body = "", headers: Record<string, string> = {}) => {
    const path = `${rawPath}${rawPath.includes("?") ? "&" : "?"}_n=${nonce++}`;
    return fetch(`${base}${path}`, {
      method,
      headers: {
        ...signedRequestHeaders(SECRET, method, path, body),
        ...(body ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      ...(body ? { body } : {}),
    });
  };
  const admin = { "x-admin-actor": "admin-alice@default-org" };

  before(async () => {
    built = buildApp(
      testConfig({ dataDir: mkdtempSync(join(tmpdir(), "principal-links-ja-")), signingSecret: SECRET }),
    );
    await built.app.upsertDirectory(testTenant, [
      { principalId: "U0LISTED", displayName: "Listed bot", type: "internal", isBot: true },
    ]);
    server = createServer(built.app, {
      ...testCore(),
      replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
      signingSecret: SECRET,
      admin: built.admin,
      auditLog: built.auditLog,
      keychain: built.keychain,
      secretDrops: built.secretDrops,
      deliveries: built.deliveries,
      runs: built.runs,
      signals: built.signals,
      identity: built.identity,
      principalLinks: built.principalLinks,
      directory: built.directory,
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("answers in English or Japanese by Accept-Language", async () => {
    await built.users.record({ id: "B0BOT", source: "turn", at: 1 }).then(() => built.users.markApps(["B0BOT"]));
    for (const [principalId, canonicalId] of Object.entries({
      B0BOT: "casey@acme.test",
      [OIDC]: "B0BOT",
      "sso:x": "U0LISTED",
    })) {
      const linked = JSON.stringify({ principalId, canonicalId, evidence: EVIDENCE });
      for (const [language, message] of [
        ["en", "that principal is a Slack bot or app, not a person, so it cannot be linked to one"],
        ["ja", "その相手は Slack のボットかアプリで、人ではないので、人に結びつけられません。"],
      ] as const) {
        const refused = await signed("POST", "/v1/admin/principal-links", linked, {
          ...admin,
          "accept-language": language,
        });
        assert.deepEqual([refused.status, ((await refused.json()) as { message: string }).message], [400, message]);
      }
    }
  });

  it("translates the service's fixed refusals and the ones that name the principals", async () => {
    const refuse = async (body: Record<string, string>, language: string) => {
      const refused = await signed("POST", "/v1/admin/principal-links", JSON.stringify(body), {
        ...admin,
        "accept-language": language,
      });
      return [refused.status, ((await refused.json()) as { message: string }).message];
    };
    const self = { principalId: "sso:self", canonicalId: "sso:self", evidence: EVIDENCE };
    assert.deepEqual(await refuse(self, "en"), [400, "a principal cannot be linked to itself"]);
    assert.deepEqual(await refuse(self, "ja"), [400, "相手を自分自身に結びつけることはできません。"]);

    const first = await signed(
      "POST",
      "/v1/admin/principal-links",
      JSON.stringify({ principalId: "sso:dana", canonicalId: "dana@acme.test", evidence: EVIDENCE }),
      admin,
    );
    assert.equal(first.status, 200);
    const relink = { principalId: "sso:dana", canonicalId: "erin@acme.test", evidence: EVIDENCE };
    assert.deepEqual(await refuse(relink, "en"), [409, "sso:dana is already linked to dana@acme.test"]);
    assert.deepEqual(await refuse(relink, "ja"), [409, "sso:dana はすでに dana@acme.test に結びついています。"]);
  });
});
