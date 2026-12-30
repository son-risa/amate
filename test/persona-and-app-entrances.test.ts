import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { createAclStore } from "../src/acl/acl-store.ts";
import { createPostgresGrantStore } from "../src/acl/postgres-grant-store.ts";
import { createServer } from "../src/api/server.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { asCompany, TEST_APP_HANDLE } from "./support/app-handle.ts";
import { browserSessionCookie, portalSigner } from "./support/browser-session.ts";
import { testCore } from "./support/build-app.ts";
import { putDockerOnPath } from "./support/docker-command.ts";
import { close, listen } from "./support/http-server.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

const APPS_DOMAIN = "apps.example.com";
const GATE = "r6-gate".repeat(5);
const PORTAL_SESSION = "test-browser-session-secret-0123456789abcdef";

const docker = await putDockerOnPath(() => (req, res) => {
  const spoof = req.url!.startsWith("/data");
  res.writeHead(req.url!.startsWith("/missing") ? 404 : 200, {
    "content-type": spoof ? "Text/HTML; charset=utf-8" : "application/json",
    "clear-site-data": '"cookies", "storage"',
    "set-cookie": "portal_session=; Max-Age=0; Path=/",
  });
  res.end("<p>app</p>");
});

const s = signedServer("persona-app", {
  config: {
    deployProvider: "docker",
    awsDeploy: { ...testConfig().awsDeploy, appsDomain: APPS_DOMAIN, gateSecret: GATE },
  },
});
const secrets = {
  signingSecret: s.signingSecret,
  capabilitySecret: "persona-app-agent".repeat(3),
  portalIdentitySecret: s.identitySecret,
};
const front: Server = createServer(s.built.app, {
  ...testCore(s.built),
  ...secrets,
  requireSignedPortalIdentity: true,
  deployAppsDomain: APPS_DOMAIN,
  deployGateSecret: GATE,
  deployAppsSessionSecret: "persona-app-session".repeat(3),
  deployAppsLoginUrl: "https://web.example.test",
});
const unrequired: Server = createServer(s.built.app, { ...testCore(s.built), ...secrets });
let portal: Server | undefined;
let portalUrl = "";
let unrequiredUrl = "";

before(async () => {
  unrequiredUrl = await listen(unrequired);
  process.env.CORE_API_URL = await listen(front);
  process.env.CORE_ORG_ID = "default-org";
  process.env.CORE_SIGNING_SECRET = s.signingSecret;
  process.env.PORTAL_IDENTITY_SECRET = s.identitySecret;
  process.env.PORTAL_SESSION_SECRET = PORTAL_SESSION;
  portal = (await import("../plugins/portal/src/index.ts")).server;
  portalUrl = await listen(portal);
});

after(async () => {
  await Promise.all([front, unrequired, portal!].map(close));
  await docker.close();
});

function as(person: string, method: string, path: string, body?: Json) {
  const sent = method === "GET" ? undefined : { principalId: person, ...body };
  return s.signed(person, method, `${path}?principalId=${person}`, sent);
}

async function ok(person: string, method: string, path: string, body?: Json, status = 200) {
  const res = await as(person, method, path, body);
  assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(res.json)}`);
  return res.json;
}

const answer = async (sent: Promise<{ status: number; json: Json }>) => {
  const { status, json } = await sent;
  return [status, json.error];
};

const rows = async (action: string, scope?: string) =>
  (await s.built.auditLog.events(testTenant))
    .filter((e) => e.action === action && (!scope || e.scopeLabel === scope))
    .map((e) => [e.principalId, e.resource]);

async function ada(tag: string, roles: Record<string, string> = {}) {
  const id = (name: string) => `U_${name}_${tag}`;
  const owner = id("ALICE");
  const persona = (await ok(owner, "POST", "/v1/personas", { name: `Ada ${tag}`, instructions: "one" }, 201)).persona;
  const path = `/v1/personas/${persona.id}`;
  const access = (held: Record<string, string>) =>
    ok(owner, "PUT", `${path}/access`, {
      access: Object.entries({ [personalScope(owner)]: "owner", ...held }).map(([scope, role]) => ({
        scopeId: scope,
        role,
      })),
    });
  const held = Object.fromEntries(Object.entries(roles).map(([name, role]) => [personalScope(id(name)), role]));
  if (Object.keys(held).length) await access(held);
  const detail = async () => (await ok(owner, "GET", path)).persona;
  const key = (person: string, service: string) =>
    s.built.keychain!.save({ ownerId: person, service, secret: "plain plain plain", envKey: `R6_${service}` });
  return { id, owner, persona, path, access, detail, key, label: scopeId("persona", persona.id) };
}

test("PRM-967: a writer's own key on another person's persona is refused without an audit row; the owner's is attached and audited", async () => {
  const p = await ada("967", { BOB: "write" });
  const bob = p.id("BOB");
  const own = await p.key(bob, "bobsvc");
  const acme = await p.key(p.owner, "acme");
  const before = await p.detail();
  for (const extra of [{}, { confirmPublicCredentialAccess: true }]) {
    const sent = as(bob, "POST", `${p.path}/credentials`, { credentialId: own.id, ...extra });
    assert.deepEqual(await answer(sent), [403, "forbidden"]);
    assert.deepEqual(await p.detail(), before);
    assert.deepEqual(await rows("persona.credential.attach", p.label), []);
  }
  const { grantId } = (await ok(p.owner, "POST", `${p.path}/credentials`, { credentialId: acme.id })).credential;
  assert.deepEqual(
    (await p.detail()).credentials.map((c: Json) => c.service),
    ["acme"],
  );
  assert.deepEqual(await rows("persona.credential.attach", p.label), [[p.owner, grantId]]);
});

test("PRM-968: a writer's removal of the owner's key is refused without an audit row; the owner's removal is audited", async () => {
  const p = await ada("968", { BOB: "write" });
  const acme = await p.key(p.owner, "acme");
  const { grantId } = (await ok(p.owner, "POST", `${p.path}/credentials`, { credentialId: acme.id })).credential;
  const before = await p.detail();
  assert.deepEqual(
    before.credentials.map((c: Json) => c.service),
    ["acme"],
  );
  const detach = (who: string) => as(who, "DELETE", `${p.path}/credentials/${grantId}`);
  assert.deepEqual(await answer(detach(p.id("BOB"))), [403, "forbidden"]);
  assert.deepEqual(await p.detail(), before);
  assert.deepEqual(await rows("persona.credential.detach", p.label), []);
  assert.equal((await detach(p.owner)).status, 200);
  assert.deepEqual((await p.detail()).credentials, []);
  assert.deepEqual(await rows("persona.credential.detach", p.label), [[p.owner, grantId]]);
});

test("PRM-920: someone with no role on a persona gets an empty persona list, and its skill is not among theirs", async () => {
  const p = await ada("920");
  const [bob, carol] = [p.id("BOB"), p.id("CAROL")];
  const skill = { scopeId: p.label, name: "review-920", description: "Use when reviewing.", body: "Check tests." };
  const made = await as(p.owner, "POST", "/v1/skills", skill);
  assert.ok(made.status < 300, JSON.stringify(made.json));
  const skills = async (who: string) => (await ok(who, "GET", "/v1/skills")).skills.map((row: Json) => row.name);
  const listed = async () => (await ok(bob, "GET", "/v1/personas")).personas.map((row: Json) => row.id);
  assert.deepEqual(await listed(), []);
  await p.access({ [scopeId("channel", "C_PERSONA")]: "read" });
  assert.deepEqual(await listed(), []);
  assert.ok((await skills(p.owner)).includes("review-920"));
  assert.ok(!(await skills(carol)).includes("review-920"));
  await p.access({ [personalScope(bob)]: "read", [personalScope(carol)]: "read" });
  assert.deepEqual(await listed(), [p.persona.id]);
  assert.ok((await skills(carol)).includes("review-920"));
});

test("PRM-922: a reader's restore is forbidden and a restore of a missing version is not found, and neither adds a version", async () => {
  const p = await ada("922", { BOB: "write", CAROL: "read" });
  const [bob, carol] = [p.id("BOB"), p.id("CAROL")];
  for (const instructions of ["two", "three"]) await ok(bob, "PATCH", p.path, { instructions });
  const versions = async () =>
    (await ok(p.owner, "GET", `${p.path}/versions`)).versions.map((v: Json) => v.version).sort();
  const restore = (who: string, version: number) => as(who, "POST", `${p.path}/versions/${version}/restore`, {});
  assert.deepEqual(await versions(), [1, 2, 3]);
  const before = await p.detail();
  assert.deepEqual(await answer(restore(carol, 1)), [403, "forbidden"]);
  assert.deepEqual(await p.detail(), before);
  assert.deepEqual(await answer(restore(bob, 9)), [404, "not_found"]);
  assert.deepEqual(await p.detail(), before);
  assert.deepEqual(await versions(), [1, 2, 3]);
  assert.equal((await restore(bob, 1)).status, 200);
  assert.deepEqual(await versions(), [1, 2, 3, 4]);
  assert.equal((await p.detail()).instructions, "one");
});

test("PRM-1023: a persona answers not found to people with no role and forbidden to people whose role is too low, changing nothing", async () => {
  const p = await ada("1023");
  const [bob, carol, dave] = [p.id("BOB"), p.id("CAROL"), p.id("DAVE")];
  assert.deepEqual(await answer(as(bob, "GET", p.path)), [404, "not_found"]);
  await p.access({ [personalScope(carol)]: "read" });
  const acme = await p.key(p.owner, "acme");
  const own = await p.key(bob, "bobsvc");
  const { grantId } = (await ok(p.owner, "POST", `${p.path}/credentials`, { credentialId: acme.id })).credential;
  const dm = async (who: string) => {
    const ref = `web:${who}:1023`;
    const chat = await s.built.sessions.getOrCreateByThread(ref, "dm", personalScope(who), undefined, "web");
    await s.built.sessions.addParticipant(chat.id, who);
    return chat.id;
  };
  const wear = (who: string, chat: string) =>
    as(who, "PUT", `/v1/sessions/${chat}/persona`, { personaId: p.persona.id });
  const worn = async (chat: string) => (await s.built.sessions.get(chat))!.personaId ?? null;
  const [bobDm, daveDm] = [await dm(bob), await dm(dave)];

  assert.deepEqual(await answer(wear(bob, bobDm)), [404, "not_found"]);
  assert.equal(await worn(bobDm), null);
  assert.deepEqual(await answer(wear(dave, daveDm)), [404, "not_found"]);
  assert.equal(await worn(daveDm), null);
  assert.deepEqual(await answer(as(dave, "GET", `${p.path}/versions`)), [404, "not_found"]);
  assert.deepEqual(
    (await ok(carol, "GET", `${p.path}/versions`)).versions.map((v: Json) => v.version),
    [1],
  );

  const access = (roles: Record<string, string>) =>
    Object.entries(roles).map(([who, role]) => ({ scopeId: personalScope(who), role }));
  const unchanged = async (before: Json, sent: Promise<{ status: number; json: Json }>) => {
    assert.deepEqual(await answer(sent), [403, "forbidden"]);
    assert.deepEqual(await p.detail(), before);
  };
  const attach = (extra: Json = {}) => as(bob, "POST", `${p.path}/credentials`, { credentialId: own.id, ...extra });
  const confirmed = { confirmPublicCredentialAccess: true };
  const services = async () => (await p.detail()).credentials.map((c: Json) => c.service);

  await p.access({ [personalScope(carol)]: "read", [personalScope(bob)]: "read" });
  for (const extra of [confirmed, {}]) {
    assert.deepEqual(await answer(attach(extra)), [403, "forbidden"]);
    assert.deepEqual(await services(), ["acme"]);
  }
  await p.access({ [personalScope(carol)]: "read", [personalScope(bob)]: "write" });
  const before = await p.detail();
  await unchanged(before, attach(confirmed));
  await unchanged(before, attach());
  await unchanged(before, as(carol, "PATCH", p.path, { instructions: "rewritten" }));
  await unchanged(before, as(bob, "PUT", `${p.path}/access`, { access: access({ [bob]: "owner" }) }));
  await unchanged(before, as(bob, "PUT", `${p.path}/access`, { access: [] }));
  await unchanged(before, as(bob, "DELETE", p.path));
  await unchanged(before, as(bob, "DELETE", `${p.path}/credentials/${grantId}`));

  await ok(bob, "PATCH", p.path, { instructions: "by a writer" });
  assert.equal((await wear(bob, bobDm)).status, 200);
  assert.equal(await worn(bobDm), p.persona.id);
  await p.access({ [personalScope(dave)]: "read", [personalScope(bob)]: "owner" });
  assert.equal((await wear(dave, daveDm)).status, 200);
  assert.equal((await attach()).status, 200);
  await ok(bob, "DELETE", `${p.path}/credentials/${grantId}`);
  await ok(bob, "DELETE", p.path);
});

async function josh(tag: string) {
  const person = `josh-${tag}`;
  await s.built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
  const loop = {
    name: `loop ${tag}`,
    playbook: "triage",
    successCondition: "done",
    shipActions: [{ action: "open_pr", gate: "hold" }],
  };
  const bySource = (method: string, path: string, body?: Json) => {
    const raw = body && JSON.stringify(body);
    const sign = portalSigner(s.signingSecret, s.identitySecret);
    const { target, headers } = sign(null, method, `${path}?principalId=${person}`, raw);
    return fetch(`${unrequiredUrl}${target}`, { method, headers, ...(raw ? { body: raw } : {}) }).then(async (res) => ({
      status: res.status,
      json: (await res.json()) as Json,
    }));
  };
  return { person, loop, bySource };
}

test("PRM-538: a source call signed as josh cannot revoke a ship grant", async () => {
  const { person, loop, bySource } = await josh("538");
  const made = await ok(person, "POST", "/v1/loops", loop);
  const path = `/v1/loops/${made.loop.id}`;
  const { grant } = await ok(person, "POST", `${path}/grants`, { shipAction: "open_pr" });
  const revokedAt = async () =>
    (await ok(person, "GET", path)).grants.find((g: Json) => g.id === grant.id)?.revokedAt ?? null;
  assert.deepEqual(await answer(bySource("DELETE", `${path}/grants/${grant.id}`)), [403, "approval_unavailable"]);
  assert.equal(await revokedAt(), null);
  await ok(person, "DELETE", `${path}/grants/${grant.id}`);
  assert.notEqual(await revokedAt(), null);
});

test("PRM-539: an auto ship gate asks for approval from josh's token without person authority and refuses a source call", async () => {
  const { person, loop, bySource } = await josh("539");
  const auto = { ...loop, shipActions: [{ action: "open_pr", gate: "auto" }] };
  const names = async () => (await ok(person, "GET", "/v1/loops")).loops.map((row: Json) => (row.loop ?? row).name);
  const turn = await s.agentTurn(person, personalScope(person), { personAuthority: false });
  const headers = { "x-agent-capability": turn.token, "content-type": "application/json" };
  const carded = s.send("POST", "/v1/loops", headers, JSON.stringify(auto));
  assert.deepEqual(await answer(carded), [202, "approval_required"]);
  assert.deepEqual(await names(), []);
  assert.equal((await bySource("POST", "/v1/loops", auto)).status, 403);
  assert.deepEqual(await names(), []);
  await ok(person, "POST", "/v1/loops", auto);
  assert.deepEqual(await names(), [auto.name]);
});

const deploy = (owner: string, name: string) =>
  s.built.app.deploy({ ownerScopeId: personalScope(owner), createdBy: owner, entrypoint: "x", files: [], name });

const grant = (app: { id: string }, owner: string, to: string, permission: "read" | "write") =>
  createAclStore(createPostgresGrantStore(s.config.databaseUrl!)).grant(testTenant, {
    ownerScopeId: personalScope(owner),
    ref: `deployment:${app.id}`,
    granteeScopeId: personalScope(to),
    permission,
    grantedBy: owner,
  });

test("PRM-1396: pins are personal, once each and at most four; unreadable and archived apps are refused; unpinning sticks", async () => {
  const [ana, bo] = ["ana-1396", "bo-1396"];
  const apps = [];
  for (const n of [1, 2, 3, 4, 5]) apps.push(await deploy(ana, `pin${n}-1396`));
  const theirs = await deploy(bo, "theirs-1396");
  const pin = (id: string, who = ana) => as(who, "PUT", `/v1/app-pins/${id}`, {});
  const ids = async (who = ana) => (await ok(who, "GET", "/v1/app-pins")).pins.map((p: Json) => p.id);

  assert.deepEqual(await answer(pin(theirs.id)), [404, "not_found"]);
  assert.deepEqual(await ids(), []);
  await grant(theirs, bo, ana, "read");
  assert.equal((await pin(theirs.id)).status, 200);
  assert.equal((await pin(theirs.id)).status, 200);
  assert.deepEqual(await ids(), [theirs.id]);
  assert.deepEqual(await ids(bo), []);

  await ok(ana, "POST", `/v1/apps/${apps[0]!.id}/archive`, {});
  assert.deepEqual(await answer(pin(apps[0]!.id)), [409, "archived"]);
  assert.deepEqual(await ids(), [theirs.id]);
  await ok(ana, "POST", `/v1/apps/${apps[0]!.id}/restore`, {});
  for (const app of apps.slice(0, 3)) assert.equal((await pin(app.id)).status, 200);
  const four = [theirs.id, ...apps.slice(0, 3).map((a) => a.id)];
  assert.deepEqual(await ids(), four);
  assert.deepEqual(await answer(pin(apps[3]!.id)), [409, "pin_limit"]);
  assert.deepEqual(await ids(), four);
  await ok(ana, "DELETE", `/v1/app-pins/${theirs.id}`);
  assert.deepEqual(await ids(), four.slice(1));
  assert.equal((await pin(apps[3]!.id)).status, 200);

  const cy = "cy-1396";
  await s.built.featureFlags.setEnabled("inbox_loops", personalScope(cy), true, cy);
  const defaults = await ids(cy);
  assert.ok(defaults.includes("seed:calendar"), JSON.stringify(defaults));
  await ok(cy, "DELETE", "/v1/app-pins/seed:calendar");
  const left = defaults.filter((id: string) => id !== "seed:calendar");
  assert.deepEqual(await ids(cy), left);
  assert.deepEqual(await ids(cy), left);
});

test("PRM-224: an app under /d/ is sandboxed on every answer, cannot sign the viewer out, and moves to its own host for a company with a handle", async () => {
  const viewer = "viewer-224";
  await deploy(viewer, "site224");
  const headers = { cookie: browserSessionCookie(viewer) };
  const open = (path: string, extra: Record<string, string> = {}) =>
    fetch(`${portalUrl}${path}`, { headers: { ...headers, ...extra }, redirect: "manual" });

  for (const [path, status] of [
    ["/d/site224/", 200],
    ["/d/site224/data", 200],
    ["/d/site224/missing", 404],
  ] as const) {
    const res = await open(path);
    assert.equal(res.status, status, path);
    assert.equal(await res.text(), "<p>app</p>");
    const policy = res.headers.get("content-security-policy") ?? "";
    assert.match(policy, /(^|, )sandbox allow-scripts/, path);
    assert.doesNotMatch(policy, /allow-same-origin/);
    assert.equal(res.headers.get("clear-site-data"), null);
    assert.doesNotMatch(res.headers.get("set-cookie") ?? "", /portal_session=/);
  }

  const visit = { "sec-fetch-dest": "document", accept: "text/html" };
  const stays = await open("/d/site224/page?a=1", visit);
  assert.equal(stays.status, 200);
  assert.equal(await stays.text(), "<p>app</p>");
  await asCompany(async () => {
    const moved = await open("/d/site224/page?a=1", visit);
    assert.equal(moved.status, 302);
    assert.equal(moved.headers.get("location"), `https://${TEST_APP_HANDLE}-site224.${APPS_DOMAIN}/page?a=1`);
  });
});

test("PRM-1082: an app's thumbnail is set by its owner and by someone given write, refused to others and for a non-string", async () => {
  const app = await deploy("U1", "board1082");
  const path = `/v1/apps/${app.id}/thumbnail`;
  const card = "<!doctype html><body>card</body>";
  const set = (who: string, thumbnail: unknown) => s.signed(who, "POST", path, { thumbnail });
  const stored = () => s.built.app.appThumbnail(app.id);

  assert.equal((await set("U2", card)).status, 403);
  assert.equal(await stored(), null);
  assert.equal((await set("U1", 7)).status, 400);
  assert.equal(await stored(), null);
  assert.equal((await set("U1", card)).status, 200);
  assert.equal(await stored(), card);
  await grant(app, "U1", "U3", "write");
  assert.equal((await set("U3", `${card}<p>edited</p>`)).status, 200);
  assert.equal(await stored(), `${card}<p>edited</p>`);
  assert.equal((await rows("deploy_thumbnail")).at(-1)![0], "U3");
});
