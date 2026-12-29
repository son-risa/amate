import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { createServer } from "../src/api/server.ts";
import { putBinding, putBrain } from "../src/memory/registry.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

const SECRET = "admin-refusal-entrance-secret".repeat(2);
const PORTAL = "https://portal.example.com";
const ADMIN = "admin-alice@default-org";
const UMA = "user-uma@default-org";
const BOB = "bob@default-org";
const NOBODY = "U-nobody@default-org";
const OWNER = "owner-pat@default-org";
const MODEL = "refusal-entrance-model";
const MODEL_PATH = `/v1/admin/model-registry/${MODEL}`;
const SPEC = {
  id: MODEL,
  name: "Entrance model",
  provider: "openai",
  template: "gpt-5.5",
  contextWindow: 400_000,
  maxTokens: 20_000,
  cost: { input: 7, output: 21, cacheRead: 0.3, cacheWrite: 8 },
  verify: true,
};

const config = testConfig({
  signingSecret: SECRET,
  adminGrants: "admin-alice:org_admin,admin-bea:org_admin,owner-pat:owner",
  openaiApiKey: "admin-refusal-model-key",
  modelProvider: "openai",
});
const built = buildApp(config, {
  modelCredentialFetch: async () => Response.json({ data: [] }),
  modelVerificationProbe: async () => {},
});
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  portalIdentitySecret: "admin-refusal-entrance-identity".repeat(2),
  portalUrl: PORTAL,
  runs: liveRunStore(built.runs),
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["admin-alice", "admin-bea", "owner-pat", "user-uma", "bob", "U1"].map((person) => testMember(person)),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function call(actor: string, method: string, path: string, body?: unknown) {
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const target = withSourceAuthNonce(path, SECRET);
  const res = await fetch(`${base}${target}`, {
    method,
    headers: { ...signedHeaders(SECRET, method, target, raw), "x-admin-actor": actor },
    ...(raw === undefined ? {} : { body: raw }),
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Record<string, any> };
}

const audited = async (action: string, resource: string) =>
  (await built.auditLog.events(testTenant)).filter((e) => e.action === action && e.resource === resource);

test("PRM-421: a person who is not an org admin is refused with 403 when inviting an external user, while an org admin's invitation is stored, listed apart and audited", async () => {
  const email = "pat@partner.example";
  const invitation = { email, expiresAt: Date.now() + 86_400_000 };
  const invite = (actor: string) => call(actor, "POST", "/v1/admin/external-users", invitation);

  assert.equal((await invite(UMA)).status, 403);
  assert.equal(built.identity.externalMember(email), undefined);

  assert.equal((await invite(ADMIN)).status, 200);
  assert.equal(built.identity.externalMember(email)?.invitedBy, "admin-alice");
  const roster = (await call(ADMIN, "GET", "/v1/admin/users")).json;
  assert.ok(roster.externalUsers.some((user: { email: string }) => user.email === email));
  assert.ok(!roster.users.some((user: { principalId: string }) => user.principalId === email));
  assert.deepEqual(
    (await audited("external_user.invite", email)).map((e) => e.principalId),
    ["admin-alice"],
  );
});

test("PRM-592: PUT /v1/admin/model-registry/:model answers 403 to x-admin-actor bob@default-org, who is not an org admin", async () => {
  assert.equal((await call(BOB, "PUT", MODEL_PATH, SPEC)).status, 403);
  const allowed = await call(ADMIN, "PUT", MODEL_PATH, SPEC);
  assert.equal(allowed.status, 200, allowed.text);
});

test("PRM-593: DELETE /v1/admin/model-registry/:model answers 403 to x-admin-actor bob@default-org, who is not an org admin", async () => {
  assert.equal((await call(ADMIN, "PUT", MODEL_PATH, SPEC)).status, 200);
  assert.equal((await call(BOB, "DELETE", MODEL_PATH)).status, 403);
  const allowed = await call(ADMIN, "DELETE", MODEL_PATH);
  assert.equal(allowed.status, 200, allowed.text);
});

test("PRM-596: POST /v1/admin/users/invite for a@corp.example answers 403 to x-admin-actor user-uma@default-org, who is not an org admin", async () => {
  const invite = (actor: string) => call(actor, "POST", "/v1/admin/users/invite", { email: "a@corp.example" });
  assert.equal((await invite(UMA)).status, 403);
  const allowed = await invite(ADMIN);
  assert.equal(allowed.status, 200, allowed.text);
});

test("PRM-901: POST /v1/admin/users/U1/reactivate with no body answers 403 to x-admin-actor user-uma@default-org, who holds no admin grant", async () => {
  const reactivate = (actor: string) => call(actor, "POST", "/v1/admin/users/U1/reactivate");
  assert.equal((await reactivate(UMA)).status, 403);
  const allowed = await reactivate(ADMIN);
  assert.equal(allowed.status, 200, allowed.text);
});

test("PRM-930: the 8 /v1/admin/memory-registry routes answer 403 to x-admin-actor U-nobody@default-org, naming none of personal:U1, brain.acme.example or qm-personal, and the registry record stays as it was", async () => {
  const change = {
    actor: "admin-alice",
    now: Date.now(),
    overlayIds: built.memoryRegistry.overlayIds,
    key: built.memoryRegistry.key,
  };
  const brain = {
    preset: "gbrain-v1" as const,
    url: "https://brain.acme.example/mcp",
    clientId: "qm-personal",
    clientSecret: "personal-secret",
    label: "Acme personal memory",
  };
  await built.memoryRegistry.update((record) =>
    putBinding(
      putBrain(record, "acme-personal", brain, change),
      "alice",
      { brain: "acme-personal", scope: "personal:U1" },
      change,
    ),
  );
  const record = async () => JSON.stringify((await built.memoryRegistry.current()).record);
  const before = await record();
  const root = "/v1/admin/memory-registry";
  const one = `${root}/brains/acme-personal`;
  const bound = `${root}/bindings/alice`;
  const eight = async (actor: string) => [
    await call(actor, "GET", root),
    await call(actor, "GET", one),
    await call(actor, "PUT", one, { ...brain, label: "Taken over" }),
    await call(actor, "GET", bound),
    await call(actor, "PUT", bound, { brain: "acme-personal", scope: "personal:U2" }),
    await call(actor, "PUT", `${root}/member-brains`, { enabled: false }),
    await call(actor, "DELETE", bound),
    await call(actor, "DELETE", one),
  ];

  for (const refused of await eight(NOBODY)) {
    assert.equal(refused.status, 403, refused.text);
    assert.doesNotMatch(refused.text, /personal:U1|brain\.acme\.example|qm-personal/);
  }
  assert.equal(await record(), before);

  for (const allowed of await eight(ADMIN)) assert.notEqual(allowed.status, 403, allowed.text);
});

test("PRM-1158: while admin-alice holds org_admin, POST /v1/admin/slack-installation/create answers 403 to owner-pat, who holds the owner role", async () => {
  const create = (actor: string) =>
    call(actor, "POST", "/v1/admin/slack-installation/create", { name: "Other workspace" });
  assert.equal((await call(ADMIN, "GET", "/v1/admin/whoami")).json.role, "org_admin");
  assert.equal((await call(OWNER, "GET", "/v1/admin/whoami")).json.role, "owner");
  assert.equal((await create(OWNER)).status, 403);
  const allowed = await create(ADMIN);
  assert.notEqual(allowed.status, 403, allowed.text);
});

test("PRM-900: offboard of U1 with apply true answers 403 to user-uma and U1 stays internal; admin-alice offboarding admin-alice answers 400 and admin-alice stays internal", async () => {
  const offboard = (actor: string, person: string) =>
    call(actor, "POST", `/v1/admin/users/${person}/offboard`, { apply: true });

  assert.equal((await offboard(UMA, "U1")).status, 403);
  await built.identity.refresh(true);
  assert.equal(built.identity.classify("U1").type, "internal");

  const self = await offboard(ADMIN, "admin-alice");
  assert.equal(self.status, 400, self.text);
  await built.identity.refresh(true);
  assert.equal(built.identity.classify("admin-alice").type, "internal");

  const allowed = await offboard(ADMIN, "U1");
  assert.equal(allowed.status, 200, allowed.text);
});
