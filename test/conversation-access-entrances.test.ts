import "./support/auto-fake-sprites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createGoalRecord } from "../src/agent/goal.ts";
import { CHAT_VOICE_PROFILE_PROMPT } from "../src/agent/next-prompt-prompt.ts";
import { sharedChatScope } from "../src/sessions/shared-chat.ts";
import { isUserItem, type Item } from "../src/sessions/items.ts";
import { personalScope } from "../src/types.ts";
import {
  channelPair,
  groupPair,
  privateRoom,
  publicRoom,
  seedChannels,
  seedGroups,
  seedMembers,
  testMember,
} from "./support/directory-fixtures.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { testTenant } from "./support/test-tenant.ts";

const handed: string[] = [];
const NOT_FOUND = { error: "not_found", message: "Not found, or you don't have access to it." };

const { built, signed: send } = signedServer("conversation-access", {
  app: {
    agent: {
      ...createMockAgent(),
      suggestNextPrompt: async (system: string, input: string) => {
        if (system === CHAT_VOICE_PROFILE_PROMPT) return undefined;
        handed.push(input);
        return "merge it";
      },
    },
  },
});

const get = (person: string, path: string) => send(person, "GET", path);
const post = (person: string, path: string, body: Json = {}) =>
  send(person, "POST", path, { principalId: person, ...body });
const remove = (person: string, path: string) => send(person, "DELETE", path, { principalId: person });

async function turn(surface: string, person: string, threadRef: string, text: string, channelRef?: string) {
  const conversation = { kind: channelRef ? "group" : "dm", threadRef, ...(channelRef ? { channelRef } : {}) };
  const request = { surface, actor: { externalId: person }, conversation, text, origin: { kind: "human" } };
  const res = await send(surface === "web" ? person : null, "POST", "/v1/turns", request);
  assert.deepEqual([res.status, res.json.status], [200, "ok"], JSON.stringify(res.json));
  return res.json.sessionId as string;
}

async function chatOf(person: string) {
  const threadRef = `web:${person}:${randomUUID()}`;
  const chat = await built.sessions.getOrCreateByThread(threadRef, "dm", personalScope(person), undefined, "web");
  await built.sessions.addParticipant(chat.id, person);
  return { id: chat.id, threadRef };
}

async function goalChat(status: "active" | "paused") {
  const chat = await chatOf("U1");
  const goal = createGoalRecord({ objective: "outreach goal", floor: { minTurns: 40 } });
  goal.status = status;
  await built.sessions.setGoal({ sessionId: chat.id }, goal);
  const stored = async () => (await built.sessions.goals([chat.id])).get(chat.id)?.status;
  return { ...chat, stored };
}

const stored = (items: Item[]) => items.map(({ sessionId: _session, createdAt: _at, ...item }) => item);

const people = (...ids: string[]) =>
  seedMembers(
    built.app,
    ids.map((id) => testMember(id)),
  );

test("PRM-121: a person who is not a participant is shown neither a conversation's contents nor its title", async () => {
  const id = await turn("web", "alice", `web:alice:${randomUUID()}`, "quokka private question");
  await built.sessions.updateTitle(id, "wombat private title");
  const seq = (await built.sessions.getItems(id)).find(isUserItem)!.seq;
  const reads = async (person: string) => [
    await get(person, `/v1/sessions/${id}?viewer=${person}`),
    await get(person, `/v1/sessions/${id}/items/${seq}?viewer=${person}`),
    await get(person, `/v1/sessions/tails?viewer=${person}&id=${id}`),
    await get(person, `/v1/sessions?principalId=${person}`),
    await get(person, `/v1/sessions/search?principalId=${person}&q=quokka`),
    await get(person, `/v1/sessions/search?principalId=${person}&q=wombat&titles=1`),
  ];

  const refused = await reads("carol");
  assert.deepEqual(
    refused.map((res) => res.status),
    [404, 404, 200, 200, 200, 200],
  );
  assert.deepEqual(refused[0]!.json, NOT_FOUND);
  for (const res of refused) assert.doesNotMatch(JSON.stringify(res.json), /quokka|wombat/);

  const [session, item, tails, list, byText, byTitle] = await reads("alice");
  assert.equal(session!.json.session.title, "wombat private title");
  assert.match(JSON.stringify(session!.json.items), /quokka/);
  assert.match(JSON.stringify(item!.json), /quokka/);
  assert.match(JSON.stringify(tails!.json), /quokka/);
  assert.match(JSON.stringify(list!.json), /wombat/);
  assert.equal(byText!.json.hits[0]?.sessionId, id);
  assert.equal(byTitle!.json.hits[0]?.sessionId, id);
});

test("PRM-520: GET /v1/contexts lists no private channel to a non-member and no group to a person the directory does not record in it", async () => {
  await seedChannels(built.app, [publicRoom("C1", "eng"), privateRoom("C2", "sekrit")], [channelPair("C2", "alice")]);
  await turn("slack", "alice", `grp:G1:${randomUUID()}`, "hello", "G1");
  const listed = async (person: string) => {
    const res = await get(person, `/v1/contexts?principalId=${person}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return (res.json.contexts as Json[]).map((context) => context.scopeId as string).sort();
  };

  assert.deepEqual(await listed("bob"), ["channel:C1", personalScope("bob")]);
  assert.equal((await listed("alice")).includes("group:G1"), false);

  await seedGroups(built.app, [groupPair("G1", "alice")]);
  assert.equal((await listed("alice")).includes("group:G1"), true);
  await seedChannels(built.app, [publicRoom("C1", "eng"), privateRoom("C2", "sekrit")], [channelPair("C2", "bob")]);
  assert.deepEqual(await listed("bob"), ["channel:C1", "channel:C2", personalScope("bob")]);
});

test("PRM-507: a participant who cannot write U1's personal scope cannot cancel U1's active or paused goal", async () => {
  for (const status of ["active", "paused"] as const) {
    const chat = await goalChat(status);
    await built.sessions.addParticipant(chat.id, "U2");
    assert.equal((await get("U2", `/v1/sessions/${chat.id}?viewer=U2`)).status, 200);

    const refused = await post("U2", `/v1/sessions/${chat.id}/goal/cancel`);
    assert.deepEqual([refused.status, refused.json], [404, NOT_FOUND]);
    assert.equal(await chat.stored(), status);

    const cancelled = await post("U1", `/v1/sessions/${chat.id}/goal/cancel`);
    assert.deepEqual([cancelled.status, cancelled.json], [200, { cancelled: true }]);
    assert.equal(await chat.stored(), "cancelled");
  }
});

test("PRM-509: U1, having left private channel C7, cannot detach its subagent session from the parent", async () => {
  await people("U1");
  const channels = [privateRoom("C7", "private")];
  const roster = (...ids: string[]) =>
    seedChannels(
      built.app,
      channels,
      ids.map((id) => channelPair("C7", id)),
      Date.now(),
      ["C7"],
    );
  await roster("U1");
  const create = async () => {
    const thread = `agent:main:subagent:${randomUUID()}`;
    const session = await built.sessions.getOrCreateByThread(thread, "channel", "channel:C7");
    await built.sessions.addParticipant(session.id, "U1");
    return session.id;
  };
  const parent = await create();
  const child = await create();
  await built.sessions.setParentSession(child, parent);
  const parentOf = async () => (await built.sessions.get(child))?.parentSessionId;

  await roster();
  const refused = await post("U1", `/v1/sessions/${child}/detach`);
  assert.deepEqual([refused.status, refused.json], [404, NOT_FOUND]);
  assert.equal(await parentOf(), parent);

  await roster("U1");
  const detached = await post("U1", `/v1/sessions/${child}/detach`);
  assert.deepEqual([detached.status, detached.json], [200, { detached: true }]);
  assert.ok(!(await parentOf()));
});

test("PRM-1186: forking starts a new web conversation with a copy of the source, cut at upToSeq, that leaves the source alone", async () => {
  const threadRef = `web:U1:${randomUUID()}`;
  const id = await turn("web", "U1", threadRef, "first question");
  await turn("web", "U1", threadRef, "second question");
  const source = await built.sessions.getItems(id);
  const second = source.filter(isUserItem)[1]!;

  const forked = await post("U1", `/v1/sessions/${id}/fork`);
  assert.equal(forked.status, 200, JSON.stringify(forked.json));
  const fork = forked.json.session;
  assert.notEqual(fork.id, id);
  assert.equal(fork.surface, "web");
  assert.ok(fork.threadRef.startsWith("web:U1:"), fork.threadRef);
  assert.notEqual(fork.threadRef, threadRef);
  assert.deepEqual(stored(await built.sessions.getItems(fork.id)), stored(source));

  const cut = await post("U1", `/v1/sessions/${id}/fork`, { upToSeq: second.seq - 1 });
  assert.equal(cut.status, 200, JSON.stringify(cut.json));
  const copied = JSON.stringify(await built.sessions.getItems(cut.json.session.id));
  assert.match(copied, /first question/);
  assert.doesNotMatch(copied, /second question/);

  await turn("web", "U1", fork.threadRef, "only in the fork");
  assert.ok((await built.sessions.getItems(fork.id)).length > source.length);
  assert.equal((await built.sessions.getItems(id)).length, source.length);
});

test("PRM-1188: a next-prompt suggestion goes only to a person who can read the conversation and is drawn without hidden messages", async () => {
  const id = await turn("web", "U1", `web:U1:${randomUUID()}`, "Open the PR for the sidebar fix");
  await built.sessions.append(
    { sessionId: id },
    { kind: "UserMessage", text: '<wake reason="monitor">job exited</wake>', hidden: true },
  );
  const audits = async () =>
    (await built.auditLog.events(testTenant)).filter(
      (event) => event.action === "session.next_prompt" && event.resource === id,
    );
  const before = handed.length;

  const refused = await post("stranger", `/v1/sessions/${id}/next-prompt`);
  assert.deepEqual([refused.status, refused.json], [404, NOT_FOUND]);
  assert.equal(handed.length, before);

  const suggested = await post("U1", `/v1/sessions/${id}/next-prompt`);
  assert.deepEqual([suggested.status, suggested.json], [200, { suggestion: "merge it" }]);
  assert.equal(handed.length, before + 1);
  assert.match(handed.at(-1)!, /User:\nOpen the PR for the sidebar fix\n\nAssistant:\n/);
  assert.doesNotMatch(handed.at(-1)!, /wake reason/);
  await settle(async () => (await audits()).length > 0);
  assert.deepEqual(
    (await audits()).map((event) => [event.principalId, event.scopeLabel]),
    [["U1", personalScope("U1")]],
  );
});

test("PRM-1190: only the owner resumes a paused goal, not while a run is running and not once it is cancelled", async () => {
  const chat = await goalChat("paused");
  const resume = async (person: string) => {
    const res = await post(person, `/v1/sessions/${chat.id}/goal/resume`);
    return [res.status, res.json.error ?? res.json.resumed ?? null];
  };

  assert.deepEqual(await resume("U2"), [404, "not_found"]);
  assert.equal(await chat.stored(), "paused");
  assert.deepEqual(await resume("U1"), [200, true]);
  assert.equal(await chat.stored(), "active");

  const actor = { id: "U1", type: "internal" as const };
  const conversation = { kind: "dm" as const, threadRef: chat.threadRef, audience: [actor] };
  const request = { actor, conversation, origin: { kind: "human" as const }, text: "keep going" };
  const { run } = await built.runs.enqueue({ sessionId: chat.threadRef, request });
  const claimed = await built.runs.claimById(run.id, "entrance-worker", 600_000);
  assert.deepEqual(await resume("U1"), [409, "busy"]);
  await built.runs.complete(run.id, claimed!.leaseToken!, { status: "ok", reply: "done" });
  assert.deepEqual(await resume("U1"), [200, true]);

  assert.equal((await post("U1", `/v1/sessions/${chat.id}/goal/cancel`)).status, 200);
  assert.deepEqual(await resume("U1"), [409, "no_open_goal"]);
  assert.equal(await chat.stored(), "cancelled");
});

test("PRM-1192: adding to a private chat answers not_found to an outsider to it and asks its owner to confirm who gains it", async () => {
  await people("owner", "member", "outsider");
  const chat = await chatOf("owner");
  const add = (person: string, memberId: string, audience?: string[]) =>
    post(person, `/v1/sessions/${chat.id}/participants`, { memberIds: [memberId], ...(audience && { audience }) });
  const roster = () => built.sessions.participantsOf(chat.id);

  const refused = await add("member", "outsider", ["outsider"]);
  assert.deepEqual([refused.status, refused.json], [404, NOT_FOUND]);
  assert.deepEqual(await roster(), ["owner"]);

  const unconfirmed = await add("owner", "member");
  assert.deepEqual(
    [unconfirmed.status, unconfirmed.json],
    [
      409,
      {
        error: "confirm_audience",
        gains: [{ principalId: "member", displayName: "member" }],
        message: "Check who will be able to read this chat before you add them.",
      },
    ],
  );
  assert.deepEqual(await roster(), ["owner"]);
  assert.equal((await built.sessions.get(chat.id))!.scopeId, personalScope("owner"));

  assert.equal((await add("owner", "member", ["member"])).status, 200);
  assert.equal((await add("owner", "outsider", ["outsider"])).status, 200);
  assert.deepEqual((await roster()).sort(), ["member", "outsider", "owner"]);
});

test("PRM-1269: in a shared chat a member cannot remove the owner, and a member the owner removes can no longer read it", async () => {
  await people("owner", "member");
  const chat = await chatOf("owner");
  const added = await post("owner", `/v1/sessions/${chat.id}/participants`, {
    memberIds: ["member"],
    audience: ["member"],
  });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.equal((await built.sessions.get(chat.id))!.scopeId, sharedChatScope(chat.threadRef));
  const read = async () => (await get("member", `/v1/sessions/${chat.id}?viewer=member`)).status;
  const roster = async () => (await built.sessions.participantsOf(chat.id)).sort();

  const refused = await remove("member", `/v1/sessions/${chat.id}/participants/owner`);
  assert.deepEqual(
    [refused.status, refused.json],
    [403, { error: "forbidden", message: "You can't change who is in this chat." }],
  );
  assert.deepEqual(await roster(), ["member", "owner"]);
  assert.equal(await read(), 200);

  const removed = await remove("owner", `/v1/sessions/${chat.id}/participants/member`);
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.deepEqual(await roster(), ["owner"]);
  assert.equal(await read(), 404);
});
