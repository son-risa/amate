import "./support/auto-fake-sprites.ts";
import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { createServer } from "../src/api/server.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../src/auth/portal-identity.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { orgId } from "../src/config.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { bindBootTenant } from "../src/tenants/boot.ts";
import { withTenant } from "../src/tenants/context.ts";
import { scopeId } from "../src/types.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { testMigratedDatabaseUrl } from "./support/test-database.ts";
import { appUrl, ownerUrl } from "./support/test-tenant.ts";

const SECRET = "sign-in-entrance-source-secret".repeat(2);
const IDENTITY_SECRET = "sign-in-entrance-identity-secret".repeat(2);
const PORTAL = "https://portal.example.com";
const alpha = randomUUID();
const beta = randomUUID();
const handle = `ws${alpha.replace(/-/g, "").slice(0, 12)}`;
const databaseUrl = testMigratedDatabaseUrl();
const owner = createPgPool(ownerUrl(databaseUrl).toString());
const built = buildApp(testConfig({ databaseUrl: appUrl(databaseUrl), signingSecret: SECRET }));
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  portalUrl: PORTAL,
  emailAuthDomain: "domain.test",
  deployAppsDomain: "apps.example.test",
  runs: liveRunStore(),
});
let base = "";

before(async () => {
  await bindBootTenant(async () => undefined);
  await owner.q(`INSERT INTO tenants(id, settings) VALUES ($1, $2), ($3, $4)`, [
    alpha,
    JSON.stringify({ allowedEmails: ["@listed.test"], handle }),
    beta,
    JSON.stringify({ serving: true }),
  ]);
  for (const [tenant, email] of [
    [alpha, "both@shared.test"],
    [beta, "both@shared.test"],
    [alpha, "ann@alpha.test"],
    [beta, "bob@beta.test"],
  ])
    await owner.q(
      `INSERT INTO directory_members(tenant_id, org_id, principal_id, display_name, display_name_lc, type)
       VALUES ($1, $2, $3, $3, $3, 'internal')`,
      [tenant, orgId(), email],
    );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
  await owner.q(`DELETE FROM directory_members WHERE tenant_id IN ($1, $2)`, [alpha, beta]);
  await owner.close();
});

async function call(path: string, { body, tenant, signed = true }: CallOptions = {}) {
  const method = body === undefined ? "GET" : "POST";
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const target = withSourceAuthNonce(path, SECRET);
  const headers: Record<string, string> = signed
    ? signedHeaders(SECRET, method, target, raw)
    : { "content-type": "application/json" };
  if (tenant)
    headers[PORTAL_IDENTITY_HEADER] = await mintPortalIdentity(
      { p: "reader@example.com", t: tenant, exp: Date.now() + 60_000 },
      IDENTITY_SECRET,
    );
  const res = await fetch(`${base}${target}`, { method, headers, ...(raw === undefined ? {} : { body: raw }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
type CallOptions = { body?: unknown; tenant?: string; signed?: boolean };

const ok = (body: unknown) => ({ status: 200, body });
const refused = (status: number, error: string, message: string) => ({ status, body: { error, message } });
const broker = (route: string, query: Record<string, string>) =>
  `/v1/auth/broker/${route}?${new URLSearchParams(query)}`;

async function row(t: TestContext, table: "deployments" | "consent_links", id: string, json: object) {
  await owner.q(`INSERT INTO ${table}(tenant_id, id, json) VALUES ($1, $2, $3)`, [alpha, id, JSON.stringify(json)]);
  t.after(() => owner.q(`DELETE FROM ${table} WHERE tenant_id = $1 AND id = $2`, [alpha, id]));
}

test("PRM-1134: a bad invitation token answers 400 and a revoked invitation's token answers 403", async (t) => {
  const email = "guest@example.com";
  const now = Date.now();
  const member = {
    email,
    role: "member" as const,
    expiresAt: now + 60_000,
    inviteId: randomUUID(),
    invitedBy: "admin@example.com",
    createdAt: now,
    updatedAt: now,
  };
  await withTenant(alpha, () => built.identity.putExternalMember(member));
  t.after(() => withTenant(alpha, () => built.identity.removeExternalMember(email)));
  const claims = {
    purpose: "invite",
    org: scopeId("org", orgId()),
    t: alpha,
    aud: PORTAL,
    email,
    inviteId: member.inviteId,
    iat: now - 1000,
    exp: now + 60_000,
  };
  const redeem = async (changes: object = {}) =>
    call("/v1/auth/invitations/redeem", {
      body: { token: await mintSignedPayload({ ...claims, jti: randomUUID(), ...changes }, IDENTITY_SECRET) },
    });
  for (const bad of [
    { exp: now - 1 },
    { org: "org:other" },
    { aud: "https://other.example.com" },
    { t: undefined },
    { t: "not-a-tenant" },
  ])
    assert.deepEqual(
      await redeem(bad),
      refused(400, "invalid_invitation", "This invitation is invalid. Ask for a new invitation."),
      JSON.stringify(bad),
    );
  assert.deepEqual(await redeem(), ok({ email, tenant: alpha }));
  await withTenant(alpha, () => built.identity.putExternalMember({ ...member, expiresAt: Date.now() }));
  assert.deepEqual(
    await redeem(),
    refused(403, "invitation_revoked", "This invitation was revoked. Ask for a new invitation."),
  );
});

test("PRM-1139: email-allowed tries each listed tenant when none is named, and judges only in a named one", async (t) => {
  const allowed = (email: string, tenant?: string) => call(broker("email-allowed", { email }), { tenant });
  const yes = ok({ allowed: true });
  const no = ok({ allowed: false });
  const deactivate = (tenant: string) => withTenant(tenant, () => built.identity.deactivate("both@shared.test"));
  const reactivate = (tenant: string) => withTenant(tenant, () => built.identity.reactivate("both@shared.test"));
  t.after(() => Promise.all([reactivate(alpha), reactivate(beta)]));
  await deactivate(alpha);
  assert.deepEqual(await allowed("both@shared.test"), yes);
  assert.deepEqual(await allowed("both@shared.test", alpha), no);
  assert.deepEqual(await allowed("both@shared.test", beta), yes);
  await reactivate(alpha);
  await deactivate(beta);
  assert.deepEqual(await allowed("both@shared.test"), yes);
  await deactivate(alpha);
  assert.deepEqual(await allowed("both@shared.test"), no);
  assert.deepEqual(await allowed("ann@alpha.test", alpha), yes);
  assert.deepEqual(await allowed("visitor@listed.test", alpha), yes);
  assert.deepEqual(await allowed("bob@beta.test", alpha), no);
  assert.deepEqual(await allowed("outsider@domain.test", alpha), no);
});

test("PRM-1141: email-tenants lists the tenants the directory returns for the email, with shared true", async () => {
  for (const email of ["both@shared.test", "bob@beta.test", "nobody@example.com"]) {
    const tenants = await built.directory.tenantsForEmail!(email);
    assert.deepEqual(await call(broker("email-tenants", { email })), ok({ tenants, shared: true }), email);
  }
  const ids = (await built.directory.tenantsForEmail!("both@shared.test")).map(({ id }) => id);
  assert.deepEqual(ids.sort(), [alpha, beta].sort());
});

test("PRM-1142: principal-tenants lists the tenants where the principal has a sign-in link, with shared true", async (t) => {
  const principal = "oidc:issuer:linked";
  t.after(() => owner.q(`DELETE FROM users WHERE primary_alias = 'linked@example.com'`));
  const link = { principalId: principal, canonicalId: "linked@example.com", evidence: "sso" as const };
  const signIn = (tenant: string) =>
    withTenant(tenant, () => built.users.link({ ...link, linkedBy: "", createdAt: 0 }));
  const listed = () => call(broker("principal-tenants", { principal }));
  await signIn(beta);
  assert.deepEqual(await listed(), ok({ tenants: [{ id: beta }], shared: true }));
  await signIn(alpha);
  const both = await listed();
  const tenants = (both.body.tenants as Array<{ id: string }>).toSorted((a, b) => a.id.localeCompare(b.id));
  const expected = [{ id: alpha, handle }, { id: beta }].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual({ ...both, body: { ...both.body, tenants } }, ok({ tenants: expected, shared: true }));
  assert.deepEqual(
    await call(broker("principal-tenants", { principal: "oidc:issuer:nobody" })),
    ok({ tenants: [], shared: true }),
  );
});

test("PRM-1144: host-tenant names the tenant of an app host, and none for a host one label further down", async (t) => {
  await row(t, "deployments", "entrance-app", { name: "sales-dash" });
  const host = `${handle}-sales-dash.apps.example.test`;
  assert.deepEqual(await call(broker("host-tenant", { host })), ok({ tenant: alpha, app: true }));
  assert.deepEqual(await call(broker("host-tenant", { host: `x.${host}` })), ok({ tenant: null }));
});

test("PRM-1145: link-tenant names the tenant of a consent link, by its kind only", async (t) => {
  await row(t, "consent_links", "entrance-link", {});
  const lookup = (kind: string) => call(broker("link-tenant", { kind, id: "entrance-link" }));
  assert.deepEqual(await lookup("consent_link"), ok({ tenant: alpha }));
  assert.deepEqual(await lookup("secret_drop"), ok({ tenant: null }));
  assert.deepEqual(await lookup("share"), refused(400, "bad_request", "kind and id required"));
});

test("an unsigned request to any of the six routes answers 401", async () => {
  const unsigned = async (path: string, body?: unknown) => (await call(path, { body, signed: false })).status;
  assert.equal(await unsigned("/v1/auth/invitations/redeem", { token: "plain" }), 401);
  for (const path of [
    broker("email-allowed", { email: "bob@beta.test" }),
    broker("email-tenants", { email: "bob@beta.test" }),
    broker("principal-tenants", { principal: "oidc:issuer:linked" }),
    broker("host-tenant", { host: "a.apps.example.test" }),
    broker("link-tenant", { kind: "consent_link", id: "entrance-link" }),
  ])
    assert.equal(await unsigned(path), 401, path);
});
