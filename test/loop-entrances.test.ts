import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import type { Loop } from "../src/loops/types.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { sendApproved, signOffs, type ApiAction } from "./support/signed-off-action.ts";
import { testConfig } from "./support/test-config.ts";

type Json = Record<string, any>;

const SECRET = "loop-entrance-source".repeat(3);
const CAPABILITY_SECRET = "loop-entrance-agent".repeat(3);
const IDENTITY_SECRET = "loop-entrance-person".repeat(3);
const SHIP_ACTIONS = ["open_pr", "send_email"];

const built = buildApp(testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET }));
const loops = built.loops;
const signOff = signOffs(built.sessions);
const inProcessApi = {};
const server = createServer(built.app, {
  ...testCore(built),
  runs: liveRunStore(built.runs),
  sessions: signOff.sessions,
  inProcessApi,
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["josh", "mallory"].map((person) => testMember(person)),
  );
  for (const person of ["josh", "mallory"])
    await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, "josh");
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

const tokenFor = (person: string, personAuthority = true) =>
  mintCapabilityToken(
    {
      actorId: person,
      scopeId: personalScope(person),
      audienceScopeId: personalScope(person),
      aud: CONTROL_PLANE_AUD,
      ...liveRunClaims(person),
      personAuthority,
      sessionId: `loops:${person}`,
      destinations: [{ key: "alerts", label: "Alerts", type: "slack", target: "C-alerts" }],
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );

async function send(path: string, method: string, headers: Record<string, string>, raw?: string) {
  const res = await fetch(`${base}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

async function agent(person: string, method: string, path: string, body?: Json, personAuthority = true) {
  const headers = { "x-agent-capability": await tokenFor(person, personAuthority), "content-type": "application/json" };
  return send(path, method, headers, body && JSON.stringify(body));
}

function source(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const target = withSourceAuthNonce(`${path}?principalId=${person}`, SECRET);
  const headers = {
    ...signedHeaders(SECRET, method, target, raw),
    [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET),
  };
  return send(target, method, headers, raw);
}

async function approved(person: string, action: ApiAction) {
  const id = signOff.approve({ actorId: person, sessionId: `loops:${person}`, runId: `live:${person}` }, action);
  const res = await sendApproved(inProcessApi, await tokenFor(person), action, id);
  return { status: res.status, json: (await res.json()) as Json };
}

async function joshLoop(gate: "auto" | "hold" = "hold") {
  const { loop } = await loops.store.create({
    owner: "josh",
    createdBy: "josh",
    ownerScopeId: personalScope("josh"),
    name: `triage ${randomUUID()}`,
    playbook: "triage the issues",
    successCondition: "a fix is linked",
    shipActions: SHIP_ACTIONS.map((action) => ({ action, gate })),
  });
  return { loop, path: `/v1/loops/${loop.id}` };
}

const stored = (loop: Loop) => loops.store.get(loop.id);
const gatesOf = async (loop: Loop) => (await stored(loop))!.shipActions.map((policy) => policy.gate);
const grantsOf = async (loop: Loop) =>
  (await loops.grants.byLoop(loop.id)).filter((grant) => !grant.revokedAt).map((grant) => grant.shipAction);
const assertForbidden = (answer: { status: number; json: Json }) =>
  assert.deepEqual([answer.status, answer.json.error], [403, "forbidden"], JSON.stringify(answer.json));
const assertCard = (answer: { status: number; json: Json }) =>
  assert.deepEqual([answer.status, answer.json.error], [202, "approval_required"], JSON.stringify(answer.json));

test("PRM-530: GET /v1/loops/:id for josh's personal loop answers 403 to mallory's capability token and to a source call signed as mallory, and 200 to josh", async () => {
  const { loop, path } = await joshLoop();
  assertForbidden(await agent("mallory", "GET", path));
  assertForbidden(await source("mallory", "GET", path));
  for (const answer of [await agent("josh", "GET", path), await source("josh", "GET", path)]) {
    assert.equal(answer.status, 200);
    assert.equal(answer.json.loop.id, loop.id);
  }
});

test("PRM-531: PATCH /v1/loops/:id on josh's personal loop answers 403 to mallory's capability token, whether it renames the loop or sets its icon", async () => {
  const { loop, path } = await joshLoop();
  for (const patch of [{ name: "stolen" }, { icon: "shield" }]) {
    assertForbidden(await agent("mallory", "PATCH", path, patch));
    assert.deepEqual(await stored(loop), loop);
  }
  assert.equal((await agent("josh", "PATCH", path, { name: "renamed" })).status, 200);
  assert.equal((await agent("josh", "PATCH", path, { icon: "shield" })).status, 200);
  const after = await stored(loop);
  assert.deepEqual([after!.name, after!.icon], ["renamed", "shield"]);
});

test("PRM-532: DELETE /v1/loops/:id on josh's personal loop answers 403 to mallory's capability token", async () => {
  const { loop, path } = await joshLoop();
  assertForbidden(await agent("mallory", "DELETE", path));
  assert.deepEqual(await stored(loop), loop);
  assert.equal((await agent("josh", "DELETE", path)).status, 200);
  assert.equal(await stored(loop), null);
});

test("PRM-533: GET /v1/loops answers mallory's capability token with an empty list while josh owns a personal loop", async () => {
  const { loop } = await joshLoop();
  const mallorys = await agent("mallory", "GET", "/v1/loops");
  assert.deepEqual([mallorys.status, mallorys.json], [200, { loops: [] }]);
  const joshs = await agent("josh", "GET", "/v1/loops");
  assert.ok(joshs.json.loops.some((listed: Loop) => listed.id === loop.id));
});

test("PRM-534: POST /v1/loops/:id/autopilot with enabled false on josh's loop answers 403 to mallory's capability token", async () => {
  const { loop, path } = await joshLoop();
  const on = { method: "POST", path: `${path}/autopilot`, body: { enabled: true } };
  assert.equal((await approved("josh", on)).status, 200);
  assertForbidden(await agent("mallory", "POST", on.path, { enabled: false }));
  assert.deepEqual(await gatesOf(loop), ["auto", "auto"]);
  assert.deepEqual((await grantsOf(loop)).sort(), SHIP_ACTIONS);
  assert.equal((await agent("josh", "POST", on.path, { enabled: false })).status, 200);
  assert.deepEqual(await gatesOf(loop), ["hold", "hold"]);
});

test("PRM-535: POST /v1/loops/:id/autopilot with enabled true from josh's capability token without his person authority answers 202 approval_required and leaves every ship gate on hold, and the same request with his authority turns every gate to auto and grants every ship action", async () => {
  const { loop, path } = await joshLoop();
  const on = { method: "POST", path: `${path}/autopilot`, body: { enabled: true } };
  assertCard(await agent("josh", on.method, on.path, on.body, false));
  assert.deepEqual(await gatesOf(loop), ["hold", "hold"]);
  assert.deepEqual(await grantsOf(loop), []);
  const answer = await source("josh", on.method, on.path, on.body);
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  assert.deepEqual(await gatesOf(loop), ["auto", "auto"]);
  assert.deepEqual((await grantsOf(loop)).sort(), SHIP_ACTIONS);
});

test("PRM-536: POST /v1/loops/:id/outputs/:outputId/decide with ship from josh's capability token without his person authority answers 202 approval_required and ships nothing", async () => {
  const { loop, path } = await joshLoop();
  const { item } = await loops.items.enqueue({ loopId: loop.id, sourceKey: "held" });
  const attemptId = (await loops.items.claim(item.id))!.claimToken!;
  const { id } = await loops.outputs.capture({
    loopId: loop.id,
    itemId: item.id,
    attemptId,
    shipAction: "open_pr",
    title: "held",
    capturedBy: "ledger",
  });
  await loops.outputs.promoteAttempt(item.id, attemptId);
  await loops.items.markReady(item.id, [id], attemptId);
  const output = (await loops.outputs.get(id))!;
  assert.equal(output.state, "ready");
  const ship = { method: "POST", path: `${path}/outputs/${output.id}/decide`, body: { decision: "ship" } };
  const calls = built.modelCalls.length;
  assertCard(await agent("josh", ship.method, ship.path, ship.body, false));
  assert.equal(built.modelCalls.length, calls);
  assert.deepEqual(await loops.outputs.get(output.id), output);
  const answer = await approved("josh", ship);
  assert.deepEqual([answer.status, answer.json.error], [502, "ship_failed"], JSON.stringify(answer.json));
  assert.ok(built.modelCalls.length > calls);
  assert.equal((await loops.outputs.get(id))!.state, "unconfirmed");
});

test("PRM-537: POST /v1/loops/:id/grants for open_pr from josh's capability token without his person authority answers 202 approval_required and adds no grant", async () => {
  const { loop, path } = await joshLoop();
  const grant = { method: "POST", path: `${path}/grants`, body: { shipAction: "open_pr" } };
  assertCard(await agent("josh", grant.method, grant.path, grant.body, false));
  assert.deepEqual(await loops.grants.byLoop(loop.id), []);
  assert.equal((await approved("josh", grant)).status, 200);
  assert.deepEqual(await grantsOf(loop), ["open_pr"]);
});

test("PRM-743: POST /v1/loops with the destinationKey alerts answers 202 approval_required to josh's capability token without his person authority, and stores no loop", async () => {
  const body = {
    name: `posting ${randomUUID()}`,
    playbook: "triage the issues",
    successCondition: "a fix is linked",
    destinationKey: "alerts",
  };
  const named = async () => (await loops.store.list()).filter((loop) => loop.name === body.name);
  assertCard(await agent("josh", "POST", "/v1/loops", body, false));
  assert.deepEqual(await named(), []);
  assert.equal((await agent("josh", "POST", "/v1/loops", body)).status, 200);
  assert.equal((await named())[0]?.destination?.target, "C-alerts");
});
