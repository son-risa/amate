import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";
import { withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { deployRef, encodeRef } from "../src/acl/resource-ref.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import type { ToolContext } from "../src/tools/primitives.ts";
import { personalScope, scopeId, type Conversation, type ScopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import {
  channelPair,
  groupPair,
  privateRoom,
  seedChannels,
  seedGroups,
  seedMembers,
  testMember,
} from "./support/directory-fixtures.ts";
import { mockHeldTurns } from "./support/mock-agent.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";
import { listen, close } from "./support/http-server.ts";
import { putDockerOnPath } from "./support/docker-command.ts";
import { settle } from "./support/settle.ts";
import { portalSigner, portalIdentityHeader } from "./support/browser-session.ts";

type Json = Record<string, any>;

const SECRET = "app-access-source".repeat(3);
const CAPABILITY_SECRET = "app-access-agent".repeat(3);
const IDENTITY_SECRET = "app-access-person".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const ADMIN = "admin-alice";
const ORG = scopeId("org", "default-org");
const WEB = "https://web.example.test";
const REGISTER = "https://idp.example.test/register?t=plain";

const docker = await putDockerOnPath(
  (port) => (_req, res) => res.writeHead(200, { "content-type": "text/plain" }).end(`data ${port}`),
);

const invited: Array<{ email: string | null; returnTo: string | null }> = [];
const idp = createHttpServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const form = new URLSearchParams(raw);
    invited.push({ email: form.get("email"), returnTo: form.get("return_to") });
    res.writeHead(201, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "invited", url: REGISTER }));
  });
});
const idpUrl = await listen(idp);

const mailed: Array<{ to: string[]; text: string }> = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (!String(input).startsWith("https://api.resend.com/")) return realFetch(input, init);
  mailed.push(JSON.parse(String(init!.body)));
  return Response.json({ id: "message" });
};

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  adminGrants: `${ADMIN}:org_admin`,
  deployProvider: "docker",
  publicWebUrl: WEB,
  resendApiKey: "plain",
  emailFrom: "qm@example.com",
  idpInvite: { url: `${idpUrl}/invite`, clientId: "plain", clientSecret: "plain" },
  workers: 8,
});
config.awsDeploy = { ...config.awsDeploy, appsDomain: "apps.example.com", gateSecret: SECRET };
config.deployAppsSessionSecret = "app-access-session".repeat(3);
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
  deployAppsDomain: "apps.example.com",
  deployGateSecret: SECRET,
  deployAppsSessionSecret: config.deployAppsSessionSecret,
  deployAppsLoginUrl: WEB,
});
let base = "";

before(async () => {
  base = await listen(server);
  built.runtime.start();
});

after(async () => {
  globalThis.fetch = realFetch;
  await Promise.all([server, idp].map(close));
  await docker.close();
});

async function send(method: string, path: string, headers: Record<string, string> = {}, raw?: string) {
  const res = await fetch(`${base}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
  const text = await res.text();
  const json = (res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {}) as Json;
  return { status: res.status, json, text };
}

function browser(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const { target, headers } = sign(person, method, body ? path : `${path}?principalId=${person}`, raw);
  return send(method, target, headers, raw);
}

function open(person: string, name: string) {
  const path = withSourceAuthNonce(`/d/${name}/`, SECRET);
  const headers = signedRequestHeaders(SECRET, "GET", path, person, { "x-as-principal": person });
  return send("GET", path, { ...headers, ...(person ? portalIdentityHeader(IDENTITY_SECRET, person) : {}) });
}

function anonymous(name: string) {
  const host = `${name}.apps.example.com`;
  return new Promise<{ status?: number; text: string }>((resolve, reject) => {
    httpRequest(`${base}/`, { headers: { host, "sec-fetch-dest": "empty" } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode, text }));
    })
      .on("error", reject)
      .end();
  });
}

async function agent(
  person: string,
  method: string,
  path: string,
  body?: Json,
  { scope = personalScope(person), authority = true }: { scope?: ScopeId; authority?: boolean } = {},
) {
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      internalAudience: true,
      ...(authority ? { personAuthority: true } : {}),
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  const headers = { "x-agent-capability": token, "content-type": "application/json" };
  return send(method, path, headers, body && JSON.stringify(body));
}

async function inTurn<R>(person: string, where: string, use: (tools: ToolContext) => Promise<R>): Promise<R> {
  const name = randomUUID();
  const actor = { externalId: person, type: "internal" as const, displayName: person };
  const [kind, ref] = where.split(":") as [Conversation["kind"], string?];
  const conversation = {
    kind,
    threadRef: `entrance:${name}`,
    audience: [actor],
    ...(ref ? { channelRef: ref, publishMembers: [actor] } : {}),
  };
  await built.app.turn({
    surface: "test",
    actor,
    conversation,
    origin: { kind: "human" },
    text: `!hold ${name}`,
    async: true,
  });
  await settle(() => !!mockHeldTurns.get(name));
  try {
    return await use(mockHeldTurns.get(name)!.tools);
  } finally {
    mockHeldTurns.release(name);
  }
}

const publish = (person: string, where: string, name: string, extra: Json = {}) =>
  inTurn(person, where, async (tools) => {
    await tools.write("app/server.js", "listen()");
    return tools.publish({ dir: "app", entrypoint: "node server.js", name, ...extra });
  });

const portOf = async (id: string) => (await built.app.getApp(id))!.endpoint!.port;
async function deployed(owner: string, name: string, ownerScopeId: ScopeId = personalScope(owner)) {
  const app = await built.app.deploy({ ownerScopeId, createdBy: owner, entrypoint: "x", files: [], name });
  return { id: app.id, name, data: `data ${await portOf(app.id)}` };
}

const shareApp = (owner: string, id: string, body: Json) => browser(owner, "POST", `/v1/shares/deploy/${id}`, body);

async function share(owner: string, id: string, scope: ScopeId, access: "view" | "manage" | "none") {
  const answer = await shareApp(owner, id, { scope, access });
  assert.equal(answer.status, 200, answer.text);
}

async function granteesOf(owner: string, type: string, id: string) {
  const view = await browser(owner, "GET", `/v1/shares/${type}/${id}`);
  assert.equal(view.status, 200, view.text);
  return (view.json.grantees as Json[]).map((grant) => [grant.scope, grant.permission]);
}

const people = (...ids: string[]) =>
  seedMembers(
    built.app,
    ids.map((id) => testMember(id)),
  );
const rooms = (rosters: Record<string, string[]>, make = privateRoom, complete?: string[]) =>
  seedChannels(
    built.app,
    Object.keys(rosters).map((room) => make(room, room.toLowerCase())),
    Object.entries(rosters).flatMap(([room, roster]) => roster.map((id) => channelPair(room, id))),
    undefined,
    complete,
  );

test("PRM-217: a personal app opens only for the owner, those shared with and the current channel or group roster; an organization app for anyone; an unknown source opens nothing", async () => {
  const [owner, friend, member, grouped, stranger] = ["o217", "f217", "m217", "g217", "s217"];
  await people(owner!, friend!, member!, grouped!, stranger!);
  await rooms({ C217: [owner!, member!] });
  await seedGroups(built.app, [groupPair("G217", owner!), groupPair("G217", grouped!)]);
  const app = await deployed(owner!, "mine-217");
  const sees = async (person: string, target = app) => {
    const answer = await open(person, target.name);
    assert.equal(answer.status, 200, `${person}: ${answer.text}`);
    assert.equal(answer.text, target.data);
  };
  const refused = async (person: string) => {
    const answer = await open(person, app.name);
    assert.equal(answer.status, 403, `${person}: ${answer.text}`);
    assert.notEqual(answer.text, app.data);
  };
  await sees(owner!);
  for (const person of [friend!, member!, grouped!, stranger!]) await refused(person);
  await share(owner!, app.id, personalScope(friend!), "view");
  await share(owner!, app.id, scopeId("channel", "C217"), "view");
  await share(owner!, app.id, scopeId("group", "G217"), "view");
  for (const person of [friend!, member!, grouped!]) await sees(person);
  await refused(stranger!);
  await share(owner!, app.id, personalScope(friend!), "none");
  await refused(friend!);
  await rooms({ C217: [owner!] });
  await refused(member!);
  await seedGroups(built.app, [groupPair("G217", owner!)]);
  await refused(grouped!);
  await share(owner!, app.id, ORG, "view");
  await sees(stranger!);
  const company = await deployed(ADMIN, "company-217", ORG);
  await sees(stranger!, company);
  for (const target of [company, app]) {
    const unsigned = await send("GET", `/d/${target.name}/`);
    assert.equal(unsigned.status, 401, unsigned.text);
    const nameless = await open("", target.name);
    assert.equal(nameless.status, 403, nameless.text);
    assert.ok(![unsigned.text, nameless.text].includes(target.data));
  }
});

test("PRM-218: the app list shows only own and shared apps; logs and the screen are answered only to those who can open, others as for no app, an unknown source not at all", async () => {
  const [owner, viewer] = ["o218", "v218"];
  await people(owner!, viewer!);
  const hidden = await deployed(owner!, "hidden-218");
  const shared = await deployed(owner!, "shared-218");
  const own = await deployed(viewer!, "own-218");
  await share(owner!, shared.id, personalScope(viewer!), "view");
  const listed = await browser(viewer!, "GET", "/v1/apps");
  assert.equal(listed.status, 200, listed.text);
  const names = (listed.json.apps as Json[]).map((app) => app.name).filter((name) => name.endsWith("-218"));
  assert.deepEqual(names.sort(), [own.name, shared.name]);
  for (const route of ["logs", "fetch"]) {
    const ask = (person: string, id: string) => agent(person, "GET", `/v1/apps/${id}/${route}`);
    const allowed = await ask(viewer!, shared.id);
    assert.equal(allowed.status, 200, allowed.text);
    if (route === "fetch") assert.equal(allowed.json.body, shared.data);
    const denied = await ask(viewer!, hidden.id);
    const missing = await ask(viewer!, randomUUID());
    assert.deepEqual([denied.status, denied.json], [404, missing.json]);
    assert.equal(missing.status, 404);
    assert.equal((await ask(owner!, hidden.id)).status, 200);
    assert.equal((await send("GET", `/v1/apps/${shared.id}/${route}`)).status, 401);
  }
  const unsigned = await send("GET", `/v1/apps?principalId=${viewer}`);
  assert.deepEqual([unsigned.status, unsigned.json.apps], [401, undefined]);
});

test("PRM-221: a channel publish belongs to the publisher and remembers the channel, is shared with nobody and not public, refuses an audience at publish, and keeps a later share", async () => {
  const [owner, other] = ["o221", "p221"];
  await people(owner!, other!);
  await rooms({ C221: [owner!, other!] });
  await built.featureFlags.setEnabled("external_app_sharing", personalScope(owner!), true, ADMIN);
  await seedGroups(built.app, [groupPair("G221", owner!), groupPair("G221", other!)]);
  const conversations = { "channel:C221": "channel-221", "group:G221": "group-221", dm: "dm-221" };
  for (const [where, name] of Object.entries(conversations)) {
    for (const audience of [{ public: true }, { share: [{ scope: ORG, permission: "read" }] }]) {
      await assert.rejects(publish(owner!, where, name, audience), /apps action share/);
      assert.equal(await built.app.getApp(name), null);
    }
    const { id } = await publish(owner!, where, name);
    const stored = (await built.app.getApp(id))!;
    assert.equal(stored.ownerScopeId, personalScope(owner!));
    const theirCopy = publish(other!, where, name, { expected: { id, version: stored.currentVersion } });
    await assert.rejects(theirCopy, /app name taken|not authorized/);
    assert.equal((await built.app.getApp(id))!.currentVersion, stored.currentVersion);
    const madeIn = where === "dm" ? personalScope(owner!) : where;
    assert.equal(stored.createdInScope, madeIn);
    const view = await browser(owner!, "GET", `/v1/shares/deploy/${id}`);
    assert.deepEqual([view.status, view.json.grantees, view.json.public], [200, [], false]);
    assert.equal((await open(other!, name)).status, 403);
    const signedOut = await anonymous(name);
    assert.notEqual(signedOut.status, 200, signedOut.text);
    assert.ok(!signedOut.text.includes(`data ${await portOf(id)}`));
    assert.equal((await open(owner!, name)).status, 200);
    const theirs = await browser(other!, "GET", "/v1/apps");
    assert.ok(!(theirs.json.apps as Json[]).some((each) => each.name === name), theirs.text);
    const scope = where === "dm" ? personalScope(other!) : (where as ScopeId);
    assert.equal((await agent(other!, "GET", `/v1/apps/${id}/git-url`, undefined, { scope })).status, 403);
    assert.equal((await agent(owner!, "GET", `/v1/apps/${id}/git-url`)).status, 200);
  }
  const app = (await built.app.getApp("channel-221"))!;
  await share(owner!, app.id, personalScope(other!), "view");
  const expected = { id: app.id, version: app.currentVersion };
  const again = await publish(owner!, "channel:C221", app.name!, { expected });
  assert.equal(again.version, app.currentVersion + 1);
  assert.deepEqual(await granteesOf(owner!, "deploy", app.id), [[personalScope(other!), "read"]]);
  assert.equal((await open(other!, app.name!)).status, 200);
  const published = await shareApp(owner!, app.id, { public: true });
  assert.equal(published.status, 200, published.text);
  assert.equal((await anonymous(app.name!)).text, `data ${await portOf(app.id)}`);
});

test("PRM-222: the owner edits from anywhere; others, channel members included, neither edit nor rename nor keep it running until the owner gives them edit", async () => {
  const [owner, maker, viewer, elsewhere, roster] = ["o222", "m222", "v222", "e222", "r222"];
  await people(owner!, maker!, viewer!, elsewhere!, roster!);
  const channels = {
    C9222: [owner!, maker!, roster!],
    C7222: [owner!, viewer!],
    C8222: [owner!, elsewhere!],
  };
  await rooms(channels);
  const { id } = await publish(owner!, "channel:C9222", "site-222");
  const stored = async () => (await built.app.getApp(id))!;
  const edit = async (person: string, where: string) => {
    const { name, currentVersion: version } = await stored();
    return publish(person, where, name!, { expected: { id, version } });
  };
  const edits = async (person: string, where: string) => {
    const { currentVersion } = await stored();
    assert.equal((await edit(person, where)).version, currentVersion + 1, `${person} in ${where}`);
  };
  const cannotEdit = async (person: string, where: string) => {
    const { currentVersion, name } = await stored();
    await assert.rejects(edit(person, where), /app name taken|not authorized/, `${person} in ${where}`);
    assert.deepEqual([(await stored()).currentVersion, (await stored()).name], [currentVersion, name]);
  };
  const rename = (person: string, name: string) => browser(person, "POST", `/v1/apps/${id}/name`, { name });
  const keepRunning = (person: string) => agent(person, "POST", `/v1/apps/${id}/always-on`, { alwaysOn: true });
  await share(owner!, id, scopeId("channel", "C7222"), "view");
  for (const where of ["dm", "channel:C9222", "channel:C7222", "channel:C8222"]) await edits(owner!, where);
  const blocked = [
    [maker!, "channel:C9222"],
    [maker!, "dm"],
    [viewer!, "channel:C7222"],
    [viewer!, "dm"],
    [elsewhere!, "channel:C8222"],
    [elsewhere!, "dm"],
  ] as const;
  for (const [person, where] of blocked) await cannotEdit(person, where);
  for (const person of [maker!, viewer!, elsewhere!]) {
    assert.equal((await rename(person, "taken-222")).status, 403);
    assert.equal((await keepRunning(person)).status, 403);
  }
  assert.deepEqual([(await stored()).name, (await stored()).alwaysOn ?? false], ["site-222", false]);
  assert.equal((await keepRunning(owner!)).status, 200);
  assert.equal((await stored()).alwaysOn, true);
  await share(owner!, id, personalScope(maker!), "manage");
  await edits(maker!, "channel:C9222");
  await edits(maker!, "dm");
  const renamed = await rename(maker!, "renamed-222");
  assert.equal(renamed.status, 200, renamed.text);
  assert.equal((await stored()).name, "renamed-222");
  await share(owner!, id, scopeId("channel", "C9222"), "manage");
  await edits(roster!, "dm");
  const { C9222: _lost, ...known } = channels;
  await rooms(channels, privateRoom, Object.keys(known));
  await cannotEdit(roster!, "dm");
});

async function skill(createdBy: string, home: ScopeId, name: string) {
  const manifest = { name, description: name, requiredCapabilities: [], body: name };
  const { id } = await built.skills.create({ scopeId: home, createdBy, manifest });
  await built.skills.review(id, createdBy, []);
  await built.skills.publish(id);
  return id;
}

async function team(id: string, ...members: string[]) {
  await built.featureFlags.setEnabled("team_scopes", ORG, true, ADMIN);
  const saved = await browser(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/teams`, { id, addMembers: members });
  assert.equal(saved.status, 200, saved.text);
  return scopeId("team", id);
}

test("PRM-578: a channel member outside the owning team cannot share the team's skill into the channel with write", async () => {
  const [author, teammate, outsider] = ["a578", "t578", "u578"];
  await people(ADMIN, author!, teammate!, outsider!);
  await rooms({ C7578: [teammate!, outsider!] });
  const id = await skill(author!, await team("alpha578", author!, teammate!), "ts-578");
  const channel = scopeId("channel", "C7578");
  const pass = (person: string, access: string) =>
    agent(person, "POST", `/v1/shares/skill/${id}`, { scope: channel, access }, { scope: channel });
  const viewing = await pass(teammate!, "view");
  assert.equal(viewing.status, 200, viewing.text);
  const refused = await pass(outsider!, "manage");
  assert.deepEqual([refused.status, refused.json.ok ?? false, refused.json.error], [403, false, "forbidden"]);
  assert.deepEqual(await granteesOf(teammate!, "skill", id), [[channel, "read"]]);
  const passed = await pass(teammate!, "manage");
  assert.equal(passed.status, 200, passed.text);
  assert.deepEqual(await granteesOf(teammate!, "skill", id), [[channel, "write"]]);
});

test("PRM-580: a call without the person's authority moves no skill: not out of a channel, not into one, not out of a team", async () => {
  const [author, teammate] = ["a580", "t580"];
  await people(ADMIN, author!, teammate!);
  await rooms({ C1580: [author!, teammate!] });
  await seedGroups(built.app, [groupPair("G9580", teammate!)]);
  const channel = scopeId("channel", "C1580");
  const alpha = await team("alpha580", author!, teammate!);
  const moves = [
    [teammate!, await skill(author!, channel, "cm-580"), channel, scopeId("group", "G9580")],
    [author!, await skill(author!, personalScope(author!), "s1-580"), personalScope(author!), channel],
    [teammate!, await skill(author!, alpha, "ts-580"), alpha, personalScope(teammate!)],
  ] as const;
  const home = async (id: string) => (await built.skills.get(id))!.scopeId;
  for (const [person, id, from, to] of moves) {
    const move = (authority: boolean) =>
      agent(person, "POST", "/v1/share", { type: "skill", id, toScope: to, move: true }, { authority });
    const refused = await move(false);
    if (from !== alpha) assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"], refused.text);
    assert.ok(refused.status >= 400, refused.text);
    assert.equal(await home(id), from);
    const moved = await move(true);
    assert.equal(moved.status, 200, moved.text);
    assert.equal(await home(id), to);
  }
});

async function outsideSharing(owner: string, name: string) {
  await people(owner);
  await built.featureFlags.setEnabled("external_app_sharing", personalScope(owner), true, ADMIN);
  const app = await deployed(owner, name);
  const invite = (email: string) => shareApp(owner, app.id, { email, access: "view" });
  return { ...app, invite };
}

const inviteRows = (principalId: string) =>
  built.auditLog.tail(testTenant, { principalId, action: "deployment.invite_guest", limit: 100 });

test("PRM-1326: sharing with an outsider hands the address and sign-in link to the identity provider, mails them its registration URL and leaves one audit row", async () => {
  const owner = "o1326";
  const app = await outsideSharing(owner, "guests-1326");
  const detail = await browser(owner, "GET", `/v1/apps/${app.id}`);
  const appUrl = detail.json.app.webUrl as string;
  assert.ok(appUrl.includes(app.name), appUrl);
  const [asked, sent] = [invited.length, mailed.length];
  const answer = await app.invite("guest@partner.test");
  assert.equal(answer.status, 200, answer.text);
  const returnTo = `${WEB}/auth/login?returnTo=${encodeURIComponent(appUrl)}`;
  assert.deepEqual(invited.slice(asked), [{ email: "guest@partner.test", returnTo }]);
  const mail = mailed.slice(sent);
  assert.deepEqual(
    mail.map((each) => each.to),
    [["guest@partner.test"]],
  );
  assert.ok(mail[0]!.text.includes(REGISTER), mail[0]!.text);
  assert.equal((await inviteRows(owner)).length, 1);
});

test("PRM-1327: after 20 outside invitations in a day, the next answers 400 too many invitations, adds nobody and sends no mail", async () => {
  const owner = "o1327";
  const app = await outsideSharing(owner, "guests-1327");
  for (let row = 0; row < 19; row++) {
    const at = Date.now() - row;
    const entry = { at, principalId: owner, action: "deployment.invite_guest", resource: app.id, scopeLabel: ORG };
    await built.auditLog.recordOnce!(testTenant, `seed-1327-${row}`, entry);
  }
  const twentieth = await app.invite("first@partner.test");
  assert.equal(twentieth.status, 200, twentieth.text);
  assert.equal((await inviteRows(owner)).length, 20);
  const before = await granteesOf(owner, "deploy", app.id);
  const [asked, sent] = [invited.length, mailed.length];
  const refused = await app.invite("second@partner.test");
  assert.equal(refused.status, 400, refused.text);
  assert.match(refused.json.message, /too many invitations/);
  assert.deepEqual(await granteesOf(owner, "deploy", app.id), before);
  assert.deepEqual([invited.length, mailed.length], [asked, sent]);
});

test("PRM-521: an app's sharing is told to its owner and to those who manage it, not to a viewer or a call that names no one", async () => {
  const [owner, manager, viewer] = ["o521", "m521", "v521"];
  await people(owner!, manager!, viewer!);
  const app = await deployed(owner!, "sharing-521");
  await share(owner!, app.id, personalScope(manager!), "manage");
  const path = `/v1/shares/deploy/${app.id}`;
  for (const call of [agent, browser]) {
    const told = await call(owner!, "GET", path);
    assert.deepEqual(
      [told.status, told.json.grantees],
      [200, [{ scope: personalScope(manager!), permission: "write" }]],
      told.text,
    );
    assert.equal((await call(manager!, "GET", path)).status, 200);
  }
  await share(owner!, app.id, personalScope(viewer!), "view");
  for (const call of [agent, browser]) {
    const answer = await call(viewer!, "GET", path);
    assert.deepEqual([answer.status, answer.json.grantees], [403, undefined], answer.text);
  }
  const target = withSourceAuthNonce(path, SECRET);
  const nameless = await send("GET", target, signedRequestHeaders(SECRET, "GET", target));
  assert.deepEqual([nameless.status, nameless.json.grantees], [401, undefined], nameless.text);
});

test("PRM-236: an archived skill reaches no one's AI, its author can restore it, a new skill can take its name, and a member's edit does not bring back what an admin archived", async () => {
  const [author, member] = ["a236", "m236"];
  await people(ADMIN, author!, member!);
  await rooms({ C236: [author!, member!] });
  const channel = scopeId("channel", "C236");
  const usable = async (name: string, scope: ScopeId) => (await built.skills.resolve(name, [scope])).skill?.id;
  const offered = async (scope: ScopeId) => (await built.skills.visibleFor([scope])).map((each) => each.skill?.id);
  const mine = personalScope(author!);
  const id = await skill(author!, mine, "mine-236");
  const archived = await browser(author!, "DELETE", `/v1/skills/${id}`, { principalId: author });
  assert.equal(archived.status, 200, archived.text);
  assert.deepEqual([await usable("mine-236", mine), (await offered(mine)).includes(id)], [undefined, false]);
  assert.equal((await built.skills.get(id))!.status, "archived");
  const restore = (person: string) => browser(person, "POST", `/v1/skills/${id}/restore`, { principalId: person });
  assert.notEqual((await restore(member!)).status, 200);
  assert.equal(await usable("mine-236", mine), undefined);
  assert.equal((await restore(author!)).status, 200);
  assert.deepEqual([await usable("mine-236", mine), (await offered(mine)).includes(id)], [id, true]);

  assert.equal((await browser(author!, "DELETE", `/v1/skills/${id}`, { principalId: author })).status, 200);
  const again = { principalId: author, name: "mine-236", description: "new", body: "new" };
  const replaced = await browser(author!, "POST", "/v1/skills", again);
  assert.equal(replaced.status, 201, replaced.text);
  assert.notEqual(replaced.json.skill.id, id);
  assert.equal(await usable("mine-236", mine), replaced.json.skill.id);

  const shared = await skill(author!, channel, "room-236");
  const removed = await browser(ADMIN, "DELETE", `/v1/admin/skills/${shared}?scope=${channel}`, {});
  assert.equal(removed.status, 200, removed.text);
  const edited = await agent(member!, "PUT", `/v1/skills/${shared}`, { description: "back" }, { scope: channel });
  assert.notEqual(edited.status, 200, edited.text);
  const kept = (await built.skills.get(shared))!;
  assert.deepEqual([kept.status, kept.manifest.description], ["archived", "room-236"]);
  assert.equal(await usable("room-236", channel), undefined);
});

test("PRM-302: who may add or remove a share follows whose item it is: a person, the organization, a team or a persona", async () => {
  const [owner, teammate, writer, reader, stranger, friend] = ["o302", "t302", "w302", "r302", "s302", "f302"];
  await people(ADMIN, owner!, teammate!, writer!, reader!, stranger!, friend!);
  const persona = (await built.app.personas!.create(owner!, { name: "Ada 302" })) as { value: { id: string } };
  await built.app.personas!.setAccess(owner!, persona.value.id, [
    { scopeId: personalScope(owner!), role: "owner" },
    { scopeId: personalScope(writer!), role: "write" },
    { scopeId: personalScope(reader!), role: "read" },
  ]);
  const cases = [
    { home: personalScope(owner!), adds: owner!, refused: [ADMIN, stranger!], removes: owner! },
    { home: ORG, adds: ADMIN, refused: [owner!, stranger!], removes: ADMIN },
    { home: await team("alpha302", owner!, teammate!), adds: teammate!, refused: [stranger!], removes: ADMIN },
    { home: scopeId("persona", persona.value.id), adds: writer!, refused: [reader!], removes: ADMIN },
  ];
  const guest = personalScope(friend!);
  for (const [row, { home, adds, refused, removes }] of cases.entries()) {
    const app = await deployed("maker302", `kept-302-${row}`, home);
    const grants = async () =>
      (await built.acl.grantsFor(testTenant, home, encodeRef(deployRef(app.id)))).map((grant) => [
        grant.granteeScopeId,
        grant.permission,
      ]);
    for (const person of refused) {
      const answer = await shareApp(person, app.id, { scope: guest, access: "view" });
      assert.equal(answer.status, 403, `${person} adds to ${home}: ${answer.text}`);
    }
    assert.deepEqual(await grants(), []);
    await share(adds, app.id, guest, "view");
    for (const person of refused)
      for (const access of ["none", "manage"]) {
        const answer = await shareApp(person, app.id, { scope: guest, access });
        assert.equal(answer.status, 403, `${person} sets ${access} on ${home}: ${answer.text}`);
      }
    const change = { ownerScopeId: home, ref: encodeRef(deployRef(app.id)), granteeScopeId: guest };
    for (const [path, extra] of [
      ["/v1/grants", { granteeScopeId: personalScope(stranger!), permission: "read", grantedBy: adds }],
      ["/v1/grants/revoke", { revokedBy: adds }],
    ] as const) {
      const raw = JSON.stringify({ ...change, ...extra });
      const { target, headers } = sign(null, "POST", path, raw);
      assert.equal((await send("POST", target, headers, raw)).status, 404);
    }
    assert.deepEqual(await grants(), [[guest, "read"]]);
    await share(removes, app.id, guest, "none");
    assert.deepEqual(await grants(), []);
  }
});
