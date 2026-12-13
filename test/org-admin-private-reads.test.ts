import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { personalScope, scopeId, type PendingApprovalRecord } from "../src/types.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { testConfig } from "./support/test-config.ts";
import { testMap, testDatabaseUrl } from "./support/test-database.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { createPostgresSessionStore } from "../src/sessions/postgres-session-store.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { bill } from "./support/spend-usage.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { ensureDefaultInboxLoops } from "../src/loops/inbox-loop.ts";
import { gmailAdapter } from "../src/loops/sources/gmail.ts";

const SECRET = "org-admin-private-reads-secret".repeat(3);
const ADMIN = "admin-alice";
const OWNER = "victim-vic";
const MEMBER = "member-mo";
const CHANNEL = scopeId("channel", "C1");
const CRON_TASK = "VICTIM-PRIVATE-TASK: summarize my therapy notes";
const CRON_SCRIPT = "VICTIM-PRIVATE-SCRIPT echo $PERSONAL_SECRET";
const CRON_REPLY = "VICTIM-PRIVATE-REPLY: here is what I found in your inbox";
const WEBHOOK_PAYLOAD = JSON.stringify({ alert: "VICTIM-PRIVATE-PAYLOAD: lab result positive" });
const MAIL_BODY = "VICTIM-MAIL: the settlement amount is 4711, keep this between us";
const OWNER_DRAFT = "VICTIM-DRAFT: I will review the contract next week.";
const ADMIN_TEXT = "ADMIN-WRITTEN: I resign effective immediately.";
const OWNER_GMAIL_TOKEN = "ya29.victim-vic-gmail";

const realFetch = globalThis.fetch;
const outbound: { url: string; token: string | null }[] = [];
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "gmail.googleapis.com") return realFetch(input, init);
  const auth = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get(
    "authorization",
  );
  outbound.push({ url: url.href, token: auth?.replace(/^Bearer /, "") ?? null });
  if (url.pathname.endsWith("/messages/send")) return Response.json({ id: "SENT1", threadId: "T1" });
  throw new Error(`unexpected gmail call in test: ${url.href}`);
};
const gmailSends = () => outbound.filter((call) => call.url.endsWith("/messages/send"));

async function start() {
  const built = stopAtEnd(
    buildApp(
      testConfig({
        dataDir: mkdtempSync(join(tmpdir(), "org-admin-private-reads-")),
        signingSecret: SECRET,
        capabilitySecret: SECRET,
        apiBaseUrl: "http://core.example.test",
        publicWebUrl: "https://qm.test",
      }),
    ),
  );
  await built.directory.replace(
    [ADMIN, OWNER, MEMBER].map((principalId) => ({ principalId, displayName: principalId, type: "internal" })),
  );
  await built.directory.replaceChannels(
    [
      { channelId: "C1", name: "all-hands", isPrivate: false },
      { channelId: "CSECRET", name: "board-secret", isPrivate: true },
    ],
    [
      { channelId: "C1", principalId: ADMIN },
      { channelId: "C1", principalId: OWNER },
      { channelId: "C1", principalId: MEMBER },
      { channelId: "CSECRET", principalId: OWNER },
    ],
  );
  const sessions = createPostgresSessionStore(testDatabaseUrl());
  const server = createServer(built.app, {
    ...testCore(built),
    ...browserSessionDeps,
    sessions,
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    approvals: testMap<PendingApprovalRecord>(),
    runs: liveRunStore(built.runs),
    capabilitySecret: SECRET,
    signingSecret: SECRET,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, built, sessions, close: () => new Promise<void>((r) => server.close(() => r())) };
}

type World = Awaited<ReturnType<typeof start>>;

const cap = (actorId: string, scope: string) =>
  mintCapabilityToken(
    {
      actorId,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      ...liveRunClaims(actorId),
      sessionId: `org-admin-private-reads-${actorId}`,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    SECRET,
  );
const fromChannel = (actorId: string) => cap(actorId, CHANNEL);
const fromOwnDm = (actorId: string) => cap(actorId, personalScope(actorId));

async function agent(s: World, token: string, path: string, method = "GET", body?: unknown) {
  const res = await realFetch(`${s.base}${path}`, {
    method,
    headers: { "x-agent-capability": token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, text: await res.text() };
}

async function browser(s: World, person: string, path: string, body: unknown) {
  const res = await realFetch(`${s.base}${path}`, {
    method: "POST",
    headers: { cookie: browserSessionCookie(person), origin: "https://qm.test", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

async function plantCron(s: World) {
  const cron = await s.built.crons.create({
    owner: OWNER,
    createdBy: OWNER,
    ownerScopeId: personalScope(OWNER),
    title: "VICTIM-PRIVATE-TITLE",
    schedule: { everyMs: 3_600_000 },
    action: CRON_TASK,
    script: { command: CRON_SCRIPT },
  });
  await s.built.crons.recordFire(cron.id, {
    fireKey: "f1",
    threadRef: `cron:${cron.id}:fire:1`,
    firedAt: 1_000,
    endedAt: 2_000,
    status: "ok",
    note: "VICTIM-PRIVATE-NOTE",
    reply: CRON_REPLY,
  });
  return cron;
}

async function plantWebhook(s: World) {
  const webhook = await s.built.webhooks.create({
    ownerScopeId: personalScope(OWNER),
    owner: OWNER,
    createdBy: OWNER,
    title: "health alerts",
    action: "tell me about each alert",
    verification: { scheme: "standard-webhooks", secret: "whsec_dGVzdHNlY3JldHRlc3RzZWNyZXQ=" },
  });
  await s.built.webhooks.recordEvent(webhook.id, {
    deliveryId: "d1",
    receivedAt: Date.now(),
    payload: WEBHOOK_PAYLOAD,
  });
  return webhook;
}

async function plantInbox(s: World) {
  await s.built.keychain!.setConnectorToken(
    "gmail.googleapis.com",
    OWNER,
    { accessToken: OWNER_GMAIL_TOKEN, expiresAt: Date.now() + 3_600_000 },
    "personal",
  );
  const loop = (await ensureDefaultInboxLoops(s.built.loops.store, OWNER)).find((l) => l.sources?.includes("gmail"))!;
  const parsed = gmailAdapter.parse({
    source: "gmail",
    sourceKey: "gmail:T1",
    title: "Settlement",
    from: "Counterparty <counterparty@partner.example>",
    snippet: MAIL_BODY,
    receivedAt: Date.now() - 60_000,
    gmail: { threadId: "T1", to: ["counterparty@partner.example"], subject: "Settlement" },
    draft: { body: OWNER_DRAFT },
  });
  if ("error" in parsed) throw new Error(parsed.error);
  await s.built.loops.items.ingest([
    {
      loopId: loop.id,
      dedupeKey: parsed.dedupeKey,
      source: "gmail",
      summary: parsed.summary,
      sourcePayload: parsed.sourcePayload,
      sourceAt: parsed.sourceAt,
      proposal: { ...parsed.proposal!, by: "agent" },
    },
  ]);
  const item = (await s.built.loops.items.byLoop(loop.id))[0]!;
  return { loop, item };
}

test("an org admin's agent lists memory scopes only from the admin's own DM", async () => {
  const s = await start();
  try {
    const hidden = await s.sessions.getOrCreateByThread("T-secret", "channel", "channel:CSECRET", "board-secret");
    await s.sessions.addParticipant(hidden.id, OWNER);
    await s.built.memory.capture("channel:CSECRET", ["acquisition target is Example Corp"], Date.parse("2026-12-01"));
    await s.built.memory.capture(personalScope(OWNER), ["victim private fact"], Date.parse("2026-12-01"));

    const channel = await agent(s, await fromChannel(ADMIN), "/v1/admin/memory/scopes");
    assert.equal(channel.status, 403, channel.text);
    assert.match(channel.text, /ask the agent in a DM/);
    assert.doesNotMatch(channel.text, /board-secret/);

    const dm = await agent(s, await fromOwnDm(ADMIN), "/v1/admin/memory/scopes");
    assert.equal(dm.status, 200, dm.text);
    assert.match(dm.text, /#board-secret/);
  } finally {
    await s.close();
  }
});

test("an org admin's agent lists or retires another person's computer only from the admin's own DM", async () => {
  const s = await start();
  try {
    const personal = personalScope(OWNER);
    const computer = await s.built.sandboxResources.create(OWNER, personal, "sprites", "victim-laptop");
    const path = `/v1/admin/sandboxes/${encodeURIComponent(personal)}`;

    const list = await agent(s, await fromChannel(ADMIN), path);
    assert.equal(list.status, 403, list.text);
    assert.doesNotMatch(list.text, /victim-laptop/);
    const retire = await agent(s, await fromChannel(ADMIN), path, "POST", { action: "retire", sandboxId: computer.id });
    assert.equal(retire.status, 403, retire.text);
    const after = await s.built.sandboxResources.list(OWNER, personal);
    assert.deepEqual(
      after.sandboxes.filter((x) => x.id === computer.id).map((x) => x.state),
      [computer.state],
    );

    const dm = await agent(s, await fromOwnDm(ADMIN), path);
    assert.equal(dm.status, 200, dm.text);
    assert.match(dm.text, new RegExp(computer.id));
  } finally {
    await s.close();
  }
});

test("an org admin's agent reads another person's cron and its run replies only from the admin's own DM", async () => {
  const s = await start();
  try {
    const cron = await plantCron(s);
    for (const path of [`/v1/crons/${cron.id}`, `/v1/crons/${cron.id}/runs`]) {
      const channel = await agent(s, await fromChannel(ADMIN), path);
      assert.equal(channel.status, 403, `${path} ${channel.text}`);
      assert.match(channel.text, /ask the agent in a DM/);
      assert.doesNotMatch(channel.text, /VICTIM-PRIVATE/);
    }

    const one = await agent(s, await fromOwnDm(ADMIN), `/v1/crons/${cron.id}`);
    assert.equal(one.status, 200, one.text);
    assert.equal(JSON.parse(one.text).cron.action, CRON_TASK);
    const runs = await agent(s, await fromOwnDm(ADMIN), `/v1/crons/${cron.id}/runs`);
    assert.equal(runs.status, 200, runs.text);
    const body = JSON.parse(runs.text);
    assert.equal(body.cron.script.command, CRON_SCRIPT);
    assert.equal(body.runs[0].reply, CRON_REPLY);
  } finally {
    await s.close();
  }
});

test("a cron's owner still reads it from a shared channel, and a member who is not an admin still cannot", async () => {
  const s = await start();
  try {
    const cron = await plantCron(s);
    const owner = await agent(s, await fromChannel(OWNER), `/v1/crons/${cron.id}/runs`);
    assert.equal(owner.status, 200, owner.text);
    assert.equal(JSON.parse(owner.text).runs[0].reply, CRON_REPLY);
    const ownerOne = await agent(s, await fromChannel(OWNER), `/v1/crons/${cron.id}`);
    assert.equal(ownerOne.status, 200, ownerOne.text);

    const member = await agent(s, await fromChannel(MEMBER), `/v1/crons/${cron.id}/runs`);
    assert.equal(member.status, 403, member.text);
    assert.doesNotMatch(member.text, /VICTIM-PRIVATE/);
  } finally {
    await s.close();
  }
});

test("an org admin's agent reads another person's webhook payloads only from the admin's own DM", async () => {
  const s = await start();
  try {
    const webhook = await plantWebhook(s);
    const channel = await agent(s, await fromChannel(ADMIN), `/v1/webhooks/${webhook.id}/events`);
    assert.equal(channel.status, 404, channel.text);
    assert.doesNotMatch(channel.text, /VICTIM-PRIVATE/);

    const dm = await agent(s, await fromOwnDm(ADMIN), `/v1/webhooks/${webhook.id}/events`);
    assert.equal(dm.status, 200, dm.text);
    assert.equal(JSON.parse(dm.text).events[0].payload, WEBHOOK_PAYLOAD);

    const owner = await agent(s, await fromChannel(OWNER), `/v1/webhooks/${webhook.id}/events`);
    assert.equal(owner.status, 200, owner.text);
  } finally {
    await s.close();
  }
});

test("a personal inbox loop's detail is read only from its owner's or an admin's own DM, never from a shared channel", async () => {
  const s = await start();
  try {
    const { loop } = await plantInbox(s);
    for (const actor of [ADMIN, OWNER]) {
      const detail = await agent(s, await fromChannel(actor), `/v1/loops/${loop.id}`);
      assert.equal(detail.status, 403, `${actor} ${detail.text}`);
      assert.match(detail.text, /reachable only from its owner's own scope/);
      assert.doesNotMatch(detail.text, /VICTIM-MAIL|VICTIM-DRAFT/);
    }
    for (const actor of [OWNER, ADMIN]) {
      const detail = await agent(s, await fromOwnDm(actor), `/v1/loops/${loop.id}`);
      assert.equal(detail.status, 200, `${actor} ${detail.text}`);
      const body = JSON.parse(detail.text);
      assert.equal(body.loop.owner, OWNER);
      assert.equal(body.items[0].sourcePayload.snippet, MAIL_BODY);
    }
  } finally {
    await s.close();
  }
});

test("spend from a shared channel stays readable but drops another person's private cron task, which the admin's DM still sees", async () => {
  const s = await start();
  try {
    const cron = await s.built.app.createCron({
      ownerScopeId: personalScope(OWNER),
      owner: OWNER,
      createdBy: OWNER,
      title: "VICTIM-PRIVATE-TITLE",
      schedule: { everyMs: 3_600_000 },
      action: CRON_TASK,
    });
    await bill(s.sessions, `cron:${cron.id}:fire:1`, "dm", personalScope(OWNER), { costUsd: 1 });

    const channel = await agent(s, await fromChannel(ADMIN), "/v1/admin/spend");
    assert.equal(channel.status, 200, channel.text);
    assert.doesNotMatch(channel.text, /VICTIM-PRIVATE/);
    const row = JSON.parse(channel.text).crons.find((c: { cronId: string }) => c.cronId === cron.id);
    assert.ok(row, channel.text);
    assert.equal(row.info, null);
    assert.ok(row.costUsd > 0, channel.text);

    const dm = await agent(s, await fromOwnDm(ADMIN), "/v1/admin/spend");
    assert.equal(dm.status, 200, dm.text);
    const dmRow = JSON.parse(dm.text).crons.find((c: { cronId: string }) => c.cronId === cron.id);
    assert.equal(dmRow.info.action, CRON_TASK);
  } finally {
    await s.close();
  }
});

test("only an inbox item's owner sends it through the owner's mailbox; an org admin's browser cannot", async () => {
  outbound.length = 0;
  const s = await start();
  try {
    for (const person of [ADMIN, OWNER])
      await s.built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, "test");
    const { loop, item } = await plantInbox(s);
    const path = `/api/loops/${loop.id}/items/${item.id}/action`;

    const admin = await browser(s, ADMIN, path, {
      kind: "send",
      args: { body: ADMIN_TEXT, to: ["payroll@partner.example"] },
    });
    assert.equal(admin.status, 403, admin.text);
    assert.match(admin.text, /only its owner can instruct it/);
    assert.equal(gmailSends().length, 0);
    const untouched = await s.built.loops.items.get(item.id);
    assert.equal(untouched?.proposal?.data.body, OWNER_DRAFT);

    for (const kind of ["edit", "reply", "revise"]) {
      const rewrite = await browser(s, ADMIN, path, { kind, args: { proposal: { body: ADMIN_TEXT } } });
      assert.equal(rewrite.status, 403, `${kind} ${rewrite.text}`);
      assert.match(rewrite.text, /only its owner can instruct it/);
    }
    assert.equal((await s.built.loops.items.get(item.id))?.proposal?.data.body, OWNER_DRAFT);

    const owner = await browser(s, OWNER, path, { kind: "send", args: {} });
    assert.equal(owner.status, 200, owner.text);
    assert.deepEqual(
      gmailSends().map((call) => call.token),
      [OWNER_GMAIL_TOKEN],
    );
  } finally {
    await s.close();
  }
});

test("an agent turn outside the item's own thread cannot send or instruct the item, whoever asks", async () => {
  outbound.length = 0;
  const s = await start();
  try {
    const { loop, item } = await plantInbox(s);
    const action = `/v1/loops/${loop.id}/items/${item.id}/action`;
    const send = { kind: "send", args: { body: ADMIN_TEXT, to: ["payroll@partner.example"] } };

    const adminSend = await agent(s, await fromOwnDm(ADMIN), action, "POST", send);
    assert.equal(adminSend.status, 403, adminSend.text);
    const adminFollowup = await agent(
      s,
      await fromOwnDm(ADMIN),
      `/v1/loops/${loop.id}/items/${item.id}/followup`,
      "POST",
      {
        message: "rewrite it to say I resign",
      },
    );
    assert.equal(adminFollowup.status, 403, adminFollowup.text);
    const adminRevise = await agent(s, await fromOwnDm(ADMIN), action, "POST", { kind: "revise", args: {} });
    assert.equal(adminRevise.status, 403, adminRevise.text);
    const memberSend = await agent(s, await fromOwnDm(MEMBER), action, "POST", send);
    assert.equal(memberSend.status, 403, memberSend.text);
    assert.equal(gmailSends().length, 0);
  } finally {
    await s.close();
  }
});
