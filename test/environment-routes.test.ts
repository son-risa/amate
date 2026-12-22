import { testTenant } from "./support/test-tenant.ts";
import { channelPair, publicRoom, storeChannels } from "./support/directory-fixtures.ts";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Core } from "../src/wiring.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { createServer } from "../src/api/server.ts";
import { scopeId } from "../src/types.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS } from "../src/auth/capability-token.ts";
import { testConfig } from "./support/test-config.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

const SECRET = "env-route-test-secret".repeat(3);

describe("environment verbs (list / create / attach, owner-gated)", async () => {
  let server: Server;
  let base: string;
  let built: Core;

  const cap = (actorId: string, scope = scopeId("personal", actorId)) =>
    mintCapabilityToken({ actorId, scopeId: scope, exp: Date.now() + CAPABILITY_TTL_MS }, SECRET);

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const get = (path: string, headers: Record<string, string> = {}) => fetch(`${base}${path}`, { headers });

  before(async () => {
    built = buildApp(
      testConfig({
        dataDir: mkdtempSync(join(tmpdir(), "env-routes-")),
        signingSecret: SECRET,
      }),
    );
    await storeChannels(built.directory, [publicRoom("C-eng", "eng")], [channelPair("C-eng", "U-owner")]);
    server = createServer(built.app, {
      ...testCore(built),
      replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
      signingSecret: SECRET,
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  after(() => server.close());

  it("create names THIS conversation's computer; the actor becomes its owner", async () => {
    const res = await post("/v1/environments", { name: "prod" }, { "x-agent-capability": await cap("U-owner") });
    assert.equal(res.status, 200);
    const { environment } = (await res.json()) as any;
    assert.equal(environment.name, "prod");
    assert.equal(environment.ownerActorId, "U-owner");
    assert.equal(environment.id, scopeId("personal", "U-owner"));
  });

  it("list reports named environments and their attachments", async () => {
    const res = await get("/v1/environments", { "x-agent-capability": await cap("U-owner") });
    assert.equal(res.status, 200);
    const { environments } = (await res.json()) as any;
    const prod = environments.find((e: any) => e.name === "prod");
    assert.ok(prod, "the created environment is listed");
    assert.deepEqual(prod.attachedScopes, []);
  });

  it("the owner attaches another conversation freely", async () => {
    const channelCap = await mintCapabilityToken(
      { actorId: "U-owner", scopeId: scopeId("channel", "C-eng"), exp: Date.now() + CAPABILITY_TTL_MS },
      SECRET,
    );
    const res = await post("/v1/environments/attach", { name: "prod" }, { "x-agent-capability": channelCap });
    assert.equal(res.status, 200);
    const list = (await (await get("/v1/environments", { "x-agent-capability": await cap("U-owner") })).json()) as any;
    const prod = list.environments.find((e: any) => e.name === "prod");
    assert.deepEqual(prod.attachedScopes, [scopeId("channel", "C-eng")]);
  });

  it("a non-owner is refused and told to ask the owner (owner mediation)", async () => {
    const res = await post(
      "/v1/environments/attach",
      { name: "prod" },
      { "x-agent-capability": await cap("U-stranger") },
    );
    assert.equal(res.status, 403);
    const body = (await res.json()) as any;
    assert.equal(body.error, "owner_mediation_required");
    assert.equal(body.ownerActorId, "U-owner");
  });

  it("list shows only what the asking person can see: their own environments, and attachments in conversations they are in", async () => {
    await built.directory.replaceChannels(
      testTenant,
      [
        { channelId: "C-eng", name: "eng", isPrivate: false },
        { channelId: "C-secret", name: "secret", isPrivate: true },
      ],
      [
        { channelId: "C-eng", principalId: "U-owner" },
        { channelId: "C-secret", principalId: "U-owner" },
      ],
    );
    const secretCap = await mintCapabilityToken(
      { actorId: "U-owner", scopeId: scopeId("channel", "C-secret"), exp: Date.now() + CAPABILITY_TTL_MS },
      SECRET,
    );
    assert.equal(
      (await post("/v1/environments/attach", { name: "prod" }, { "x-agent-capability": secretCap })).status,
      200,
    );
    assert.equal(
      (await post("/v1/environments", { name: "other-box" }, { "x-agent-capability": await cap("U-other") })).status,
      200,
    );
    const listFor = async (actorId: string) =>
      ((await (await get("/v1/environments", { "x-agent-capability": await cap(actorId) })).json()) as any)
        .environments as Array<{ name: string; attachedScopes: string[] }>;

    const owner = await listFor("U-owner");
    assert.deepEqual(owner.find((e) => e.name === "prod")?.attachedScopes.sort(), [
      scopeId("channel", "C-eng"),
      scopeId("channel", "C-secret"),
    ]);
    assert.equal(
      owner.find((e) => e.name === "other-box"),
      undefined,
    );

    const stranger = await listFor("U-stranger");
    assert.equal(
      stranger.find((e) => e.name === "other-box"),
      undefined,
    );
    assert.ok(!JSON.stringify(stranger).includes("C-secret"), "a private channel the stranger is not in stays hidden");

    const other = await listFor("U-other");
    assert.deepEqual(
      other.find((e) => e.name === "other-box"),
      { id: scopeId("personal", "U-other"), name: "other-box", ownerActorId: "U-other", attachedScopes: [] },
    );
    assert.ok(!JSON.stringify(other).includes("C-secret"));
  });

  it("someone in an attached public channel does not learn the private channel an environment was created in", async () => {
    await built.directory.replaceChannels(
      testTenant,
      [
        { channelId: "C-eng", name: "eng", isPrivate: false },
        { channelId: "C-secret", name: "secret", isPrivate: true },
      ],
      [
        { channelId: "C-eng", principalId: "U-owner" },
        { channelId: "C-eng", principalId: "U-viewer" },
        { channelId: "C-secret", principalId: "U-owner" },
      ],
    );
    const ownerIn = (channel: string) =>
      mintCapabilityToken(
        { actorId: "U-owner", scopeId: scopeId("channel", channel), exp: Date.now() + CAPABILITY_TTL_MS },
        SECRET,
      );
    assert.equal(
      (await post("/v1/environments", { name: "vault" }, { "x-agent-capability": await ownerIn("C-secret") })).status,
      200,
    );
    assert.equal(
      (await post("/v1/environments/attach", { name: "vault" }, { "x-agent-capability": await ownerIn("C-eng") }))
        .status,
      200,
    );
    const res = await get("/v1/environments", { "x-agent-capability": await cap("U-viewer") });
    const { environments } = (await res.json()) as any;
    assert.deepEqual(
      environments.find((e: any) => e.name === "vault"),
      { name: "vault", ownerActorId: "U-owner", attachedScopes: [scopeId("channel", "C-eng")] },
    );
    assert.ok(!JSON.stringify(environments).includes("C-secret"));
  });

  it("attach to an unknown environment is a 404", async () => {
    const res = await post(
      "/v1/environments/attach",
      { name: "ghost" },
      { "x-agent-capability": await cap("U-owner") },
    );
    assert.equal(res.status, 404);
  });

  it("all verbs require a capability token (the auth gate rejects unauthed requests)", async () => {
    assert.equal((await get("/v1/environments")).status, 401);
    assert.equal((await post("/v1/environments", { name: "x" })).status, 401);
    assert.equal((await post("/v1/environments/attach", { name: "x" })).status, 401);
  });
});
