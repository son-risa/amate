import "./support/auto-fake-sprites.ts";

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import * as mockAgent from "./support/mock-agent.ts";
import { recordSteerIntake } from "../src/agent/turn-support.ts";
import type { AgentTurnInput, AgentTurnResult } from "../src/agent/agent.ts";
import { reconstructMessagesFromHistory } from "../src/agent/replay.ts";
import { unscreenedNotice } from "../src/security/security-posture.ts";
import { isUserItem, storedItem, type Item, type NewItem } from "../src/sessions/items.ts";
import { NonRetryableTurnError } from "../src/core/turn-error.ts";
import { installPrincipalLinks } from "../src/directory/person.ts";
import { personalScope } from "../src/types.ts";
import { testTenant } from "./support/test-tenant.ts";
import { testConfig } from "./support/test-config.ts";
import { settle } from "./support/settle.ts";

let exercise: ((turn: AgentTurnInput) => Promise<AgentTurnResult | void>) | undefined;
mock.module("./support/mock-agent.ts", {
  namedExports: {
    ...mockAgent,
    createMockAgent: () => {
      const agent = mockAgent.createMockAgent();
      const run = agent.runTurn;
      agent.runTurn = async (turn) => {
        if (!exercise) return run(turn);
        return (await exercise(turn)) ?? { reply: "Done" };
      };
      return agent;
    },
  },
});
const { buildApp } = await import("./support/build-app.ts");

const MESSAGE_ID = /QM message id/;
function withoutMessageId(prompt: string): string;
function withoutMessageId(prompt: string | undefined): string | undefined;
function withoutMessageId(prompt: string | undefined) {
  if (prompt !== undefined) assert.doesNotMatch(prompt, MESSAGE_ID);
  return prompt;
}

async function sharedChat(label: string) {
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), `group-chat-speakers-${label}-`)) }));
  await built.app.upsertDirectory(testTenant, [
    { principalId: "owner", displayName: "Owner", type: "internal" },
    { principalId: "member", displayName: "Name member", type: "internal" },
  ]);
  const chat = (await built.app.spawnSession("owner", { scopeId: personalScope("owner") }))!.session;
  assert.equal(
    (await built.app.addSessionParticipants(testTenant, chat.id, "owner", ["member"], ["member"])).status,
    "ok",
  );
  const threadRef = chat.threadRef;
  const conversation = { kind: "group" as const, channelRef: threadRef, threadRef, audience: [] };
  const request = (externalId: string, text: string) => ({
    surface: "web",
    actor: { externalId },
    conversation,
    text,
    origin: { kind: "human" as const },
  });
  const users = async () => {
    const session = await built.sessions.getByThread(threadRef);
    assert.ok(session);
    return (await built.sessions.getItems(session.id)).filter(isUserItem).map((item) => ({
      steered: item.kind === "SteeringMessage",
      name: item.body.name as string | undefined,
      author: item.author,
      text: item.text,
      prompt: withoutMessageId(item.body.prompt as string | undefined),
    }));
  };
  return { built, request, users };
}

async function heldTurn(
  built: Awaited<ReturnType<typeof sharedChat>>["built"],
  start: () => Promise<unknown>,
  consume = true,
) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let started!: () => void;
  const running = new Promise<void>((resolve) => (started = resolve));
  let runId: string | undefined;
  const prompts: string[] = [];
  exercise = async (turn) => {
    runId = turn.runId;
    await turn.emit({ kind: "UserMessage", text: turn.input });
    started();
    await held;
    if (!consume) return;
    for (const [index, { id, signal }] of (await built.signals.pending(turn.runId!)).entries()) {
      await built.signals.acknowledge(turn.runId!, id);
      const prepared = await turn.prepareSteer!(signal.text!, signal.request);
      prompts.push(withoutMessageId(prepared.text));
      await recordSteerIntake(turn, { ...prepared, text: signal.text!, prompt: prepared.text, ts: `steer-${index}` });
    }
  };
  const turn = start();
  await running;
  return {
    runId: runId!,
    prompts,
    finish: async () => {
      release();
      return turn;
    },
  };
}

test("a message another member puts into a running turn records that member, not the one who started it", async () => {
  const { built, request, users } = await sharedChat("steer");
  installPrincipalLinks({
    canonical: (key) => (key === "member-alias" ? "member" : undefined),
    aliases: () => [],
    userId: () => undefined,
    claim: () => {},
  });
  try {
    const live = await heldTurn(built, () => built.app.turn(request("owner", "@QM まとめて")));
    const steer = (text: string, actor: { externalId: string; displayName?: string }, viewer?: string) =>
      built.app.signalRun(
        testTenant,
        live.runId,
        { kind: "steer", text, request: { ...request(actor.externalId, text), actor } },
        viewer,
      );
    assert.equal((await steer("割り込みます", { externalId: "member" }, "member")).accepted, true);
    assert.equal(
      (await steer("名乗って割り込みます", { externalId: "member", displayName: "Member Signin" }, "member")).accepted,
      true,
    );
    assert.equal((await steer("別名から割り込みます", { externalId: "member-alias" }, "member")).accepted, true);
    assert.equal((await steer("名簿に無い人です", { externalId: "ghost" })).accepted, true);
    assert.equal(((await live.finish()) as { status: string }).status, "ok");
    assert.deepEqual(
      (await users()).map((p) => [p.steered, p.name, p.author, p.prompt, p.text]),
      [
        [false, "Owner", "owner", undefined, "@QM まとめて"],
        [true, "Name member", "member", "This message is from @Name member.\n割り込みます", "割り込みます"],
        [
          true,
          "Member Signin",
          "member",
          "This message is from @Member Signin.\n名乗って割り込みます",
          "名乗って割り込みます",
        ],
        [
          true,
          "Name member",
          "member",
          "This message is from @Name member.\n別名から割り込みます",
          "別名から割り込みます",
        ],
        [true, "ghost", "ghost", "This message is from @ghost.\n名簿に無い人です", "名簿に無い人です"],
      ],
    );
    assert.deepEqual(live.prompts, [
      "This message is from @Name member.\n割り込みます",
      "This message is from @Member Signin.\n名乗って割り込みます",
      "This message is from @Name member.\n別名から割り込みます",
      "This message is from @ghost.\n名簿に無い人です",
    ]);
  } finally {
    installPrincipalLinks(null);
    exercise = undefined;
  }
});

test("a message another member puts into a running turn without a request still records that member", async () => {
  const { built, request, users } = await sharedChat("steer-signal");
  try {
    const live = await heldTurn(built, () => built.app.turn(request("owner", "@QM まとめて")));
    assert.equal(
      (await built.app.signalRun(testTenant, live.runId, { kind: "steer", text: "割り込みます" }, "member")).accepted,
      true,
    );
    assert.equal(((await live.finish()) as { status: string }).status, "ok");
    assert.deepEqual(
      (await users()).map((p) => [p.steered, p.name, p.author, p.prompt, p.text]),
      [
        [false, "Owner", "owner", undefined, "@QM まとめて"],
        [true, "Name member", "member", "This message is from @Name member.\n割り込みます", "割り込みます"],
      ],
    );
    assert.deepEqual(live.prompts, ["This message is from @Name member.\n割り込みます"]);
  } finally {
    exercise = undefined;
  }
});

test("a reader of a public channel who puts a message into its running turn is recorded under their directory name", async () => {
  const { built } = await sharedChat("channel-steer");
  await built.directory.replaceChannels(
    testTenant,
    [{ channelId: "C-open", name: "open", isPrivate: false }],
    [{ channelId: "C-open", principalId: "owner" }],
  );
  const conversation = {
    kind: "channel" as const,
    channelRef: "C-open",
    threadRef: "ch:C-open:1.0",
    audience: [{ externalId: "owner" }],
  };
  try {
    const live = await heldTurn(built, () =>
      built.app.turn({
        surface: "slack",
        actor: { externalId: "owner" },
        conversation,
        text: "@QM まとめて",
        origin: { kind: "human" as const },
      }),
    );
    const sent = await built.app.signalRun(
      testTenant,
      live.runId,
      { kind: "steer", text: "横から失礼します" },
      "member",
    );
    assert.equal(sent.accepted, true);
    assert.equal(((await live.finish()) as { status: string }).status, "ok");
    const session = await built.sessions.getByThread(conversation.threadRef);
    assert.ok(session);
    const steered = (await built.sessions.getItems(session.id)).filter((item) => item.kind === "SteeringMessage");
    assert.deepEqual(
      steered.map((item) => [item.author, item.body.name, withoutMessageId(item.body.prompt as string), item.text]),
      [["member", "Name member", "This message is from @Name member.\n横から失礼します", "横から失礼します"]],
    );
  } finally {
    exercise = undefined;
  }
});

test("an ambient wake beside a live ambient run someone asked for is not recorded as that person's", async () => {
  const { built } = await sharedChat("ambient-steer");
  const container = "C-asked";
  const activeRun = async (ts: string) => {
    const thread = `slack:${container}:ambient:${ts}`;
    await settle(async () => (await built.runs.activeForThread(thread)) !== null);
    return built.runs.activeForThread(thread);
  };
  await built.directory.replace(testTenant, [
    { principalId: "alice@acme.com", displayName: "Alice", type: "internal", slackId: "U1" },
    { principalId: "bob@acme.com", displayName: "Bob", type: "internal", slackId: "U2" },
  ]);
  await built.directory.replaceChannels(
    testTenant,
    [{ channelId: container, name: "asked", isPrivate: false }],
    [
      { channelId: container, principalId: "alice@acme.com" },
      { channelId: container, principalId: "bob@acme.com" },
    ],
  );
  await built.app.setChannelPolicy(container, "!engage-asked", "U-admin");
  await built.app.ingestSurfaceEvents([
    { container, ts: "300.1", authorId: "U1", authorName: "Alice", text: "can you check the site?", createdAt: 1 },
  ]);
  await built.app.judgeAmbientContainer("slack", container);
  const live = await activeRun("300.1");
  assert.equal(live?.request.actor.id, "alice@acme.com");

  await built.app.setChannelPolicy(container, "!engage keep an eye on outages", "U-admin");
  await built.app.ingestSurfaceEvents([
    { container, ts: "300.2", authorId: "U2", authorName: "Bob", text: "the meetup page is down too", createdAt: 2 },
  ]);
  await built.app.judgeAmbientContainer("slack", container);
  const next = await activeRun("300.2");
  assert.deepEqual(await built.signals.pending(live!.id), [], "Alice's run is left alone");
  assert.ok(next, "Bob's post runs as its own worker");
  assert.match(next.request.text, /the meetup page is down too/);
  assert.notEqual(next.request.actor.id, "alice@acme.com");
  assert.match(next.request.actor.id, /^system:ambient:/);
});

test("a message another member put in without a request is replayed under their name once the turn has ended", async () => {
  const { built, request } = await sharedChat("steer-replay");
  try {
    const live = await heldTurn(built, () => built.app.turn(request("owner", "@QM まとめて")), false);
    assert.equal(
      (await built.app.signalRun(testTenant, live.runId, { kind: "steer", text: "割り込みます" }, "member")).accepted,
      true,
    );
    exercise = async () => {};
    assert.equal(((await live.finish()) as { status: string }).status, "ok");
    await built.app.replayOrphanedRunSignals(live.runId);
    const others = async () => (await built.runs.list()).filter((run) => run.id !== live.runId);
    await settle(async () => (await others()).length > 0);
    const replayed = await others();
    assert.deepEqual(
      replayed.map((run) => [run.request.actor.id, run.request.actor.displayName, run.request.text]),
      [["member", "Name member", "割り込みます"]],
    );
  } finally {
    exercise = undefined;
  }
});

test("a cold start replays another member's message put into a running turn as theirs, with its screening notice", async () => {
  const items: Item[] = [];
  const turn = {
    emit: async (item: NewItem) => {
      const saved = storedItem(item, { sessionId: "s", seq: items.length, createdAt: items.length });
      items.push(saved);
      return saved;
    },
  } as unknown as AgentTurnInput;
  const notice = unscreenedNotice("mid-turn message");
  await recordSteerIntake(turn, {
    text: "割り込みます",
    author: "member",
    authorName: "Name member",
    prompt: "Name member: 割り込みます",
  });
  await recordSteerIntake(turn, {
    text: "様子を見ます",
    author: "member",
    prompt: `${notice}\nmember: 様子を見ます`,
  });
  const replayed = JSON.stringify(reconstructMessagesFromHistory(items));
  assert.match(replayed, /Name member: 割り込みます/);
  assert.ok(replayed.includes(JSON.stringify(notice).slice(1, -1)));
  assert.deepEqual(
    items.map((item) => item.text),
    ["割り込みます", "様子を見ます"],
  );
});

test("a message whose turn fails before the model records it still records who wrote it", async () => {
  const { built, request, users } = await sharedChat("failure");
  exercise = async () => {
    throw new NonRetryableTurnError("the model refused");
  };
  try {
    assert.partialDeepStrictEqual(await built.app.turn(request("member", "まとめて")), {
      status: "failed",
      reason: "the model refused",
    });
    assert.deepEqual(
      (await users()).map((p) => [p.name, p.author, p.text]),
      [["Name member", "member", "まとめて"]],
    );
  } finally {
    exercise = undefined;
  }
});
