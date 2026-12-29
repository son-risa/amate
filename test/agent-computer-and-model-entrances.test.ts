import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { fakeSprites } from "./support/auto-fake-sprites.ts";
import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import type { ToolContext } from "../src/tools/primitives.ts";
import type { SandboxResource } from "../src/sandbox/sandbox-resources.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { fireSettled, settle, unrefused } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";

const SECRET = "computer-entrance-source".repeat(3);
const IDENTITY_SECRET = "computer-entrance-person".repeat(3);
const CAPABILITY_SECRET = "computer-entrance-agent".repeat(3);
const ADA = "U-ada";
const GRACE = "U-grace";
const NO_JOB = /no such background job/;

const config = testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET, workers: 8 });
const model = createMockAgent();
const built = stopAtEnd(
  buildApp(config, {
    agent: {
      ...model,
      runTurn: (turn) =>
        model.runTurn({
          ...turn,
          input: turn.input.split("\n").find((line) => line.startsWith("!hold ")) ?? turn.input,
        }),
    },
  }),
);
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
const held = new Set<string>();
let base = "";

before(async () => {
  built.runtime.start();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await seedMembers(built.app, [testMember(ADA), testMember(GRACE)]);
  await roster(ADA, GRACE);
});

afterEach(() => {
  for (const name of held) mockHeldTurns.release(name);
  held.clear();
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function heldTurn(name: string) {
  held.add(name);
  await settle(async () => !!mockHeldTurns.get(name));
  return mockHeldTurns.get(name)!.tools;
}

async function browser(person: string, path: string, payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const target = withSourceAuthNonce(path, SECRET);
  const identity = mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET);
  return fetch(`${base}${target}`, {
    method: "POST",
    headers: {
      ...signedHeaders(SECRET, "POST", target, body),
      "content-type": "application/json",
      [PORTAL_IDENTITY_HEADER]: identity,
    },
    body,
  });
}

async function ask(person: string, extra: Record<string, unknown> = {}) {
  const name = randomUUID();
  const response = await browser(person, "/v1/turns", {
    surface: "web",
    actor: { externalId: person },
    conversation: {
      kind: "dm",
      threadRef: `web:${person}:${name}`,
      audience: [{ externalId: person, type: "internal" }],
    },
    text: `!hold ${name}`,
    origin: { kind: "human" },
    async: true,
    ...extra,
  });
  assert.equal(response.status, 202, await response.text());
  return heldTurn(name);
}

const signedIn = async (person: string) => {
  await selectDefaultSandbox(built, person, personalScope(person));
  return ask(person);
};

const computer = (person: string, scope: ScopeId = personalScope(person)) => {
  const resources = built.sandboxResources.forTurn({ actorId: person, scopeId: scope, isCurrent: async () => true });
  return resources.create(person, scope, "sprites");
};

const ROOM = scopeId("channel", "C9");
const roster = (...ids: string[]) =>
  seedChannels(
    built.app,
    [privateRoom("C9", "eng")],
    ids.map((id) => channelPair("C9", id)),
  );
async function inRoom(person: string) {
  const members = [ADA, GRACE].map((externalId) => ({ externalId, type: "internal" }));
  return ask(person, {
    conversation: {
      kind: "channel",
      channelRef: "C9",
      threadRef: `web:${person}:${randomUUID()}`,
      audience: members,
      publishMembers: members,
    },
  });
}

const listed = async (tools: ToolContext) =>
  (await unrefused(() => tools.sandboxResources!("list"))) as {
    sandboxes: SandboxResource[];
    defaultSandboxId: string | null;
  };

const received = (text: string) => fakeSprites.calls.filter((entry) => entry.script?.includes(text));
const machinesOf = (calls: typeof fakeSprites.calls) => [...new Set(calls.map((entry) => entry.path.split("/")[3]))];
async function reached(work: () => Promise<unknown>) {
  const from = fakeSprites.calls.length;
  await work();
  return fakeSprites.calls.slice(from);
}

test("PRM-639: backgroundPoll asks the broker which computer runs the job and never polls a job the broker refuses", async () => {
  const ada = await signedIn(ADA);
  const grace = await signedIn(GRACE);
  const elsewhere = await computer(ADA);
  const job = await ada.backgroundStart("sleep 120", { purpose: "Run the slow job", sandboxId: elsewhere.id });
  const theirs = await grace.backgroundStart("sleep 120", { purpose: "Run the other job" });
  const ran = machinesOf(received(job.processId));
  assert.equal(ran.length, 1);

  assert.deepEqual(await reached(() => assert.rejects(ada.backgroundPoll(theirs.processId), NO_JOB)), []);

  const polled = await reached(async () => {
    assert.equal((await ada.backgroundPoll(job.processId, { waitSeconds: 2 })).status.state, "running");
  });
  assert.ok(polled.some((entry) => entry.script!.includes("[ $i -lt 20 ]")));
  assert.deepEqual(machinesOf(polled), ran);

  assert.equal((await grace.backgroundPoll(theirs.processId)).status.state, "running");
  await ada.backgroundStop(job.processId);
  await grace.backgroundStop(theirs.processId);
});

test("PRM-640: backgroundStop asks the broker which computer runs the job and never stops a job the broker refuses", async () => {
  const ada = await signedIn(ADA);
  const grace = await signedIn(GRACE);
  const elsewhere = await computer(ADA);
  const job = await ada.backgroundStart("sleep 120", { purpose: "Run the slow job", sandboxId: elsewhere.id });
  const theirs = await grace.backgroundStart("sleep 120", { purpose: "Run the other job" });
  const ran = machinesOf(received(job.processId));

  assert.deepEqual(await reached(() => assert.rejects(ada.backgroundStop(theirs.processId), NO_JOB)), []);
  assert.equal((await grace.backgroundPoll(theirs.processId)).status.state, "running");

  const stopped = await reached(async () => {
    assert.equal((await ada.backgroundStop(job.processId, "INT")).processId, job.processId);
  });
  assert.ok(stopped.some((entry) => entry.script!.includes("kill -INT ")));
  assert.deepEqual(machinesOf(stopped), ran);
  assert.equal((await grace.backgroundStop(theirs.processId)).stopped, true);
});

test("PRM-642: the sandbox list in a room asks for the asker and leaves out a computer the room may not use", async () => {
  const shared = await computer(ADA, ROOM);
  const own = await computer(ADA);
  const theirs = await computer(GRACE);
  await built.sandboxResources.setDefault(ADA, ROOM, shared.id);
  const room = await listed(await inRoom(ADA));
  assert.deepEqual(
    room.sandboxes.map((entry) => entry.id),
    [shared.id],
  );
  assert.equal(room.defaultSandboxId, shared.id);

  const direct = (await listed(await signedIn(ADA))).sandboxes.map((entry) => entry.id);
  assert.ok(direct.includes(own.id));
  assert.ok(!direct.includes(theirs.id));
});

test("PRM-643: the sandbox retire in a room refuses a computer the room may not use and retires the room's own", async () => {
  const shared = await computer(ADA, ROOM);
  const own = await computer(ADA);
  const room = await inRoom(ADA);
  const state = async (id: string) => (await built.sandboxResources.get(id))?.state;

  await assert.rejects(room.sandboxResources!("retire", { sandboxId: own.id }), /no longer authorized in this/);
  assert.notEqual(await state(own.id), "retired");
  assert.deepEqual(await unrefused(() => room.sandboxResources!("retire", { sandboxId: shared.id })), {
    retired: shared.id,
  });
  assert.equal(await state(shared.id), "retired");

  const direct = await signedIn(ADA);
  assert.deepEqual(await direct.sandboxResources!("retire", { sandboxId: own.id }), { retired: own.id });
});

test("PRM-644: the sandbox create needs a backend, creates in the asker's own scope and provisions what it created", async () => {
  const ada = await signedIn(ADA);
  const machines = () => fakeSprites.names();
  const boxes = async () => {
    const { sandboxes } = (await ada.sandboxResources!("list")) as { sandboxes: SandboxResource[] };
    return sandboxes.filter((entry) => entry.name === "box").length;
  };
  const before = machines();

  await assert.rejects(ada.sandboxResources!("create", { name: "box" }), /create requires an available backend/);
  assert.equal(await boxes(), 0);
  assert.deepEqual(machines(), before);

  const ask = () => ada.sandboxResources!("create", { backend: "sprites", name: "box" });
  const created = (await unrefused(ask)) as SandboxResource;
  assert.equal(created.backend, "sprites");
  assert.equal(created.ownerScopeId, personalScope(ADA));
  assert.equal(await boxes(), 1);
  const added = machines().filter((name) => !before.includes(name));
  assert.equal(added.length, 1, JSON.stringify(added));
  const run = () => reached(() => ada.execute("true", { sandboxId: created.id }));
  assert.equal((await run()).length, (await run()).length);
});

test("PRM-587: the runtime tool's get answers forbidden once the asker has left the room", async () => {
  const member = await inRoom(ADA);
  await roster(GRACE);
  assert.deepEqual(await member.runtime!({ action: "get" }), { ok: false, error: "forbidden" });
  await roster(ADA, GRACE);
  assert.equal((await member.runtime!({ action: "get" })).ok, true);
});

test("PRM-588: a scheduled task saves a model choice only with its owner's authority", async () => {
  const scope = personalScope(ADA);
  const saved = () => built.config.getRuntimeSelectionDurable(scope);
  const fire = async (botActor: boolean) => {
    const name = randomUUID();
    const { id } = await built.app.createCron({
      ownerScopeId: scope,
      owner: ADA,
      createdBy: ADA,
      schedule: { everyMs: 3_600_000 },
      action: `!hold ${name}`,
      ...(botActor ? { botActor } : {}),
    });
    const fired = fireSettled(built, id, () => browser(ADA, `/v1/crons/${id}/run?principalId=${ADA}`, {}));
    const tools = await heldTurn(name);
    const result = await tools.runtime!({ action: "set", effort: "low", lifetime: "scope" });
    mockHeldTurns.release(name);
    await fired;
    await built.crons.delete(id);
    return result;
  };

  assert.deepEqual(await fire(true), { ok: false, error: "authority_required" });
  assert.equal(await saved(), null);
  const own = await fire(false);
  assert.ok(own.ok, JSON.stringify(own));
  assert.equal((await saved())?.effortLevel, "low");
});
