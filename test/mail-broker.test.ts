import "./support/auto-fake-sprites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { brokerMailCall } from "../src/api/mail-broker.ts";
import { createServer } from "../src/api/server.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { mintCapabilityToken, type CapabilityClaims } from "../src/auth/capability-token.ts";
import type { BrokerFetch } from "../src/api/credential-broker.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

const HOST = "graph.microsoft.com";
const ME = "info@example.co.jp";

const owner = (over: Partial<CapabilityClaims> = {}): CapabilityClaims => ({
  actorId: ME,
  scopeId: personalScope(ME),
  aud: "mail-broker",
  mail: { host: HOST },
  exp: Date.now() + 60_000,
  ...over,
});

function harness(isDraft = true, token: string | null = "graph-token", kind?: string) {
  const sent: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const audits: Array<{ status: string; detail: string }> = [];
  const fetchImpl: BrokerFetch = async (url, init) => {
    sent.push({ url, method: init.method, headers: init.headers, ...(init.body ? { body: init.body } : {}) });
    const text = url.includes("$select=isDraft")
      ? JSON.stringify({ isDraft, ...(kind ? { "@odata.type": kind } : {}) })
      : JSON.stringify({ id: "d1" });
    return { status: 200, contentType: "application/json", text: async () => text };
  };
  const call = (body: Record<string, unknown>, claims: CapabilityClaims = owner()) =>
    brokerMailCall({
      claims,
      body,
      tokens: { connectorAccessToken: async () => token },
      fetchImpl,
      audit: (e) => audits.push({ status: e.status, detail: e.detail }),
    });
  return { call, sent, audits };
}

const graph = (path: string) => `https://${HOST}/v1.0/me${path}`;

test("the mail broker reads mail and writes drafts with the owner's token, which never leaves it", async () => {
  for (const [method, path] of [
    ["GET", ""],
    ["GET", "/mailFolders/inbox/messages?$top=5"],
    ["GET", "/messages?$filter=x"],
    ["GET", "/messages/AAMk%2Fx%3D"],
    ["POST", "/messages"],
    ["POST", "/messages/m1/createReply"],
    ["POST", "/messages/m1/createReplyAll"],
  ] as const) {
    const h = harness();
    const result = await h.call({ method, url: graph(path), ...(method === "POST" ? { body: "{}" } : {}) });
    assert.equal(result.status, 200, `${method} ${path}`);
    assert.equal(h.sent.length, 1, `${method} ${path}`);
    assert.equal(h.sent[0]!.headers.authorization, "Bearer graph-token");
    assert.ok(!JSON.stringify(result.json).includes("graph-token"), "the token is never handed back");
    assert.equal(h.audits[0]!.status, "ok");
  }
});

test("the mail broker refuses to send anything but a draft, forward, move or delete, and records each refusal", async () => {
  for (const [method, path] of [
    ["DELETE", "/messages/m1"],
    ["POST", "/messages/m1/permanentDelete"],
    ["POST", "/messages/m1/move"],
    ["POST", "/messages/m1/copy"],
    ["POST", "/sendMail"],
    ["POST", "/messages/d1/send/x"],
    ["POST", "/mailFolders/drafts/messages/d1/send"],
    ["POST", "/messages/m1/forward"],
    ["POST", "/messages/m1/reply"],
    ["POST", "/messages/m1/createForward"],
    ["GET", "/mailFolders/sentitems/messages"],
    ["GET", "/mailFolders/inbox/messageRules"],
    ["PATCH", "/mailboxSettings"],
    ["GET", "/messages/m1/attachments"],
    ["GET", "/messages/%2e%2e/%2e%2e/users"],
  ] as const) {
    const h = harness();
    const result = await h.call({ method, url: graph(path) });
    assert.equal(result.status, 403, `${method} ${path}`);
    assert.equal(h.sent.length, 0, `${method} ${path} reached Graph`);
    assert.equal(h.audits[0]!.status, "denied", `${method} ${path} left no record`);
  }
});

test("the mail broker lets a draft carry only its subject, text and recipients, so no received-looking mail can be made", async () => {
  const draft = { subject: "Hi", body: { contentType: "Text", content: "x" } };
  for (const [what, method, path, body] of [
    [
      "a MAPI flag that drops the draft mark",
      "POST",
      "/messages",
      { ...draft, singleValueExtendedProperties: [{ id: "Integer 0x0E07", value: "1" }] },
    ],
    ["a forged sender", "POST", "/messages", { ...draft, from: { emailAddress: { address: "it@example.co.jp" } } }],
    ["a message object on a reply", "POST", "/messages/m1/createReply", { comment: "ok", message: { from: {} } }],
    ["an extra key inside the text", "PATCH", "/messages/d1", { body: { contentType: "Text", content: "x", id: "y" } }],
    [
      "an extra key on a recipient",
      "POST",
      "/messages",
      { ...draft, toRecipients: [{ emailAddress: { address: "a@example.com" }, isRead: false }] },
    ],
    ["a body on a read", "GET", "/messages/m1", {}],
  ] as const) {
    const h = harness();
    const result = await h.call({ method, url: graph(path), body: JSON.stringify(body) });
    assert.equal(result.status, 403, what);
    assert.equal(h.sent.length, 0, `${what} reached Graph`);
    assert.equal(h.audits[0]!.status, "denied", what);
  }
  const ok = harness();
  const sent = await ok.call({
    method: "POST",
    url: graph("/messages"),
    body: JSON.stringify({ ...draft, toRecipients: [{ emailAddress: { address: "a@example.com", name: "A" } }] }),
  });
  assert.equal(sent.status, 200, "a plain draft still goes through");
});

test("the mail broker sends the body it checked and drops the query on a write", async () => {
  const h = harness();
  await h.call({ method: "POST", url: graph("/messages?$select=id"), body: '{"subject":"a","subject":"b"}' });
  assert.equal(h.sent[0]!.url, graph("/messages"), "a write goes to the bare path");
  assert.equal(h.sent[0]!.body, '{"subject":"b"}', "the body Graph receives is the one the broker checked");
  const patched = harness(true);
  await patched.call({ method: "PATCH", url: graph("/messages/d1?$filter=x"), body: '{"subject":"c"}' });
  assert.deepEqual(
    patched.sent.map((s) => s.url),
    [`${graph("/messages/d1")}?$select=isDraft`, graph("/messages/d1")],
    "the draft it checked is the message it patches",
  );
});

test("the mail broker changes a draft only after Graph says it is a draft", async () => {
  const draft = harness(true);
  assert.equal((await draft.call({ method: "PATCH", url: graph("/messages/d1"), body: "{}" })).status, 200);
  assert.deepEqual(
    draft.sent.map((s) => s.method),
    ["GET", "PATCH"],
  );
  const received = harness(false);
  const refused = await received.call({
    method: "PATCH",
    url: graph("/messages/m1"),
    body: JSON.stringify({ subject: "changed" }),
  });
  assert.equal(refused.status, 403);
  assert.deepEqual(
    received.sent.map((s) => s.method),
    ["GET"],
    "a received message is never patched",
  );
});

test("the mail broker sends a message only after Graph says it is a draft, and sends it as it stands", async () => {
  const live = owner({ personAuthority: true, origin: "conversation" });
  const draft = harness(true);
  assert.equal(
    (
      await draft.call(
        { method: "POST", url: graph("/messages/d1/send?$x=1"), prefer: 'outlook.body-content-type="text"' },
        live,
      )
    ).status,
    200,
  );
  assert.deepEqual(
    draft.sent.map((s) => `${s.method} ${s.url}`),
    [`GET ${graph("/messages/d1")}?$select=isDraft`, `POST ${graph("/messages/d1/send")}`],
    "the draft it checked is the message it sends",
  );
  assert.equal(draft.sent[1]!.body, undefined);
  assert.equal(draft.sent[1]!.headers.prefer, undefined, "a send carries no body-format preference");
  assert.equal(draft.audits.at(-1)!.status, "ok");

  const received = harness(false);
  assert.equal((await received.call({ method: "POST", url: graph("/messages/m1/send") }, live)).status, 403);
  assert.deepEqual(
    received.sent.map((s) => s.method),
    ["GET"],
    "a received message is never sent on",
  );
  assert.equal(received.audits.at(-1)!.status, "denied");

  for (const kind of ["#microsoft.graph.eventMessageResponse", "#microsoft.graph.eventMessageRequest"]) {
    const meeting = harness(true, "graph-token", kind);
    assert.equal((await meeting.call({ method: "POST", url: graph("/messages/d1/send") }, live)).status, 403, kind);
    assert.deepEqual(
      meeting.sent.map((s) => s.method),
      ["GET"],
      "a saved meeting answer or cancellation is not sent, since sending it changes the calendar",
    );
  }

  const withBody = harness(true);
  const refused = await withBody.call(
    {
      method: "POST",
      url: graph("/messages/d1/send"),
      body: JSON.stringify({ toRecipients: [{ emailAddress: { address: "x@example.com" } }] }),
    },
    live,
  );
  assert.equal(refused.status, 403);
  assert.equal(withBody.sent.length, 0, "a send cannot change the draft on the way out");
});

test("the mail broker sends only on a turn a person is in, so a scheduled run cannot send mail", async () => {
  const unattended = harness(true);
  const result = await unattended.call({ method: "POST", url: graph("/messages/d1/send") });
  assert.equal(result.status, 403);
  assert.equal((result.json as { error: string }).error, "not_live");
  assert.equal(unattended.sent.length, 0);
  assert.equal(unattended.audits.at(-1)!.status, "denied");
  const borrowed = harness(true);
  const fromTalk = await borrowed.call(
    { method: "POST", url: graph("/messages/d1/send") },
    owner({ personAuthority: false, origin: "conversation" }),
  );
  assert.equal(fromTalk.status, 403);
  assert.equal(borrowed.sent.length, 0);
  const drafting = harness(true);
  assert.equal((await drafting.call({ method: "POST", url: graph("/messages"), body: "{}" })).status, 200);
});

test("the mail broker sends only from a conversation turn, so a person's own cron fire cannot send mail", async () => {
  const send = { method: "POST", url: graph("/messages/d1/send") };
  for (const origin of ["cron", "webhook", "monitor", "loop", "swarm", undefined] as const) {
    const fired = harness(true);
    const result = await fired.call(send, owner({ personAuthority: true, ...(origin ? { origin } : {}) }));
    assert.equal(result.status, 403, String(origin));
    assert.equal((result.json as { error: string }).error, "not_live");
    assert.equal(fired.sent.length, 0, `nothing is sent from origin ${String(origin)}`);
  }
  const talking = harness(true);
  assert.equal((await talking.call(send, owner({ personAuthority: true, origin: "conversation" }))).status, 200);
  assert.equal(talking.sent.at(-1)!.url, graph("/messages/d1/send"));
});

test("the mail broker only serves the owner's own mail session, on its own host, over https", async () => {
  const cases: Array<[string, Record<string, unknown>, CapabilityClaims]> = [
    ["no mail in the session", { url: graph("") }, owner({ mail: undefined })],
    ["a shared scope", { url: graph("") }, owner({ scopeId: scopeId("org", "acme") })],
    [
      "a host the broker does not serve",
      { url: "https://gmail.googleapis.com/gmail/v1/users/me" },
      owner({ mail: { host: "gmail.googleapis.com" } }),
    ],
    ["another host", { url: "https://evil.example/v1.0/me" }, owner()],
    ["plain http", { url: `http://${HOST}/v1.0/me` }, owner()],
    ["another port", { url: `https://${HOST}:8443/v1.0/me` }, owner()],
  ];
  for (const [what, body, claims] of cases) {
    const h = harness();
    const result = await h.call(body, claims);
    assert.notEqual(result.status, 200, what);
    assert.equal(h.sent.length, 0, what);
    assert.equal(h.audits[0]!.status, "denied", what);
  }
});

test("the mail broker says the account is not connected instead of calling Graph without a token", async () => {
  const h = harness(true, null);
  const result = await h.call({ method: "GET", url: graph("") });
  assert.equal(result.status, 409);
  assert.equal(h.sent.length, 0);
});

test("the mail broker passes only the body-format and time-zone preferences from the caller", async () => {
  for (const prefer of ['outlook.body-content-type="text"', 'outlook.timezone="Tokyo Standard Time"']) {
    const kept = harness();
    await kept.call({ method: "GET", url: graph("/calendarView"), prefer });
    assert.equal(kept.sent[0]!.headers.prefer, prefer);
  }
  const mail = harness();
  await mail.call({ method: "GET", url: graph("/messages/m1"), prefer: 'outlook.body-content-type="text"' });
  assert.equal(mail.sent[0]!.headers.prefer, 'outlook.body-content-type="text"');
  const split = harness();
  await split.call({ method: "GET", url: graph("/calendarView"), prefer: 'outlook.timezone="UTC"\r\nx-evil: 1' });
  assert.equal(split.sent[0]!.headers.prefer, undefined);
  const dropped = harness();
  await dropped.call({ method: "GET", url: graph("/messages/m1"), prefer: "return=minimal" });
  assert.equal(dropped.sent[0]!.headers.prefer, undefined);
});

test("the mail broker serves a session only while its run holds it, so a session kept past the run reaches nothing", async (t) => {
  const SECRET = "mail-broker-route-test-signing-secret-32";
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "mail-route-")), signingSecret: SECRET }));
  const reached: string[] = [];
  const audits: Array<{ status: string; detail: string }> = [];
  const server = createServer(built.app, {
    ...testCore(),
    signingSecret: SECRET,
    connectorTokens: built.connectorTokens,
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    runs: built.runs,
    auditLog: { record: (_tenant: unknown, e: { status: string; detail: string }) => void audits.push(e) } as never,
    brokerFetch: async (url) => {
      reached.push(url);
      return { status: 200, contentType: "application/json", text: async () => "{}" };
    },
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  await built.keychain!.setConnectorToken(HOST, ME, { accessToken: "graph-token", expiresAt: Date.now() + 3_600_000 });
  const THREAD = `dm:${ME}`;
  const { run: queued } = await built.runs.enqueue({
    sessionId: THREAD,
    request: {
      surface: "test",
      actor: { id: ME, type: "internal" },
      conversation: { kind: "dm", threadRef: THREAD, audience: [] },
      origin: { kind: "human" },
      text: "read my mail",
    } as never,
  });
  const run = (await built.runs.claimById(queued.id, "worker-1", 60_000))!;
  const session = (over: Partial<CapabilityClaims> = {}) =>
    mintCapabilityToken(
      {
        ...owner({ personAuthority: true }),
        runId: run.id,
        runAttempt: run.attempts,
        runLeaseToken: run.leaseToken!,
        threadRef: THREAD,
        ...over,
      },
      SECRET,
    );
  const read = async (cap: string) =>
    fetch(`${base}/v1/mail/broker`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": cap },
      body: JSON.stringify({ method: "GET", url: graph("") }),
    });

  assert.equal((await read(await session())).status, 200);
  assert.equal(reached.length, 1);
  const otherLease = await read(await session({ runLeaseToken: "not-this-run" }));
  assert.equal(otherLease.status, 403);
  await built.runs.complete(run.id, run.leaseToken!, { status: "ok", reply: "done" } as never);
  const afterRun = await read(await session());
  assert.equal(afterRun.status, 403);
  assert.equal(((await afterRun.json()) as { error: string }).error, "inactive_run");
  assert.equal(reached.length, 1, "nothing reaches Graph once the run is over");
  assert.deepEqual(
    audits.filter((e) => e.detail === "inactive_run").map((e) => e.status),
    ["denied", "denied"],
  );
});

test("the mail broker records an upstream refusal or failure as such, and a draft check Graph refuses is not called a non-draft", async () => {
  const audits: Array<{ status: string; detail: string }> = [];
  const refused = await brokerMailCall({
    claims: owner(),
    body: { method: "GET", url: graph("/messages/m1") },
    tokens: { connectorAccessToken: async () => "graph-token" },
    fetchImpl: async () => ({ status: 401, text: async () => "expired" }),
    audit: (e) => audits.push({ status: e.status, detail: e.detail }),
  });
  assert.equal(refused.status, 200);
  assert.equal((refused.json as { status: number }).status, 401);
  assert.deepEqual(audits.at(-1), { status: "error", detail: "GET /v1.0/me/messages/m1 401" });

  const sent: string[] = [];
  const throttled = await brokerMailCall({
    claims: owner({ personAuthority: true, origin: "conversation" }),
    body: { method: "POST", url: graph("/messages/d1/send") },
    tokens: { connectorAccessToken: async () => "graph-token" },
    fetchImpl: async (url, init) => {
      sent.push(`${init.method} ${url}`);
      return { status: 429, retryAfter: "20", text: async () => "throttled" };
    },
    audit: (e) => audits.push({ status: e.status, detail: e.detail }),
  });
  assert.deepEqual(throttled.json, { status: 429, retryAfter: "20", body: "throttled" });
  assert.deepEqual(
    sent,
    [`GET ${graph("/messages/d1")}?$select=isDraft`],
    "nothing is sent when the draft check fails",
  );
  assert.deepEqual(audits.at(-1), { status: "error", detail: "GET /v1.0/me/messages/d1 429" });

  sent.length = 0;
  const cut = await brokerMailCall({
    claims: owner({ personAuthority: true, origin: "conversation" }),
    body: { method: "POST", url: graph("/messages/d1/send") },
    tokens: { connectorAccessToken: async () => "graph-token" },
    fetchImpl: async (url, init) => {
      sent.push(`${init.method} ${url}`);
      return {
        status: 200,
        text: async () => {
          throw new Error("socket hang up");
        },
      };
    },
    audit: (e) => audits.push({ status: e.status, detail: e.detail }),
  });
  assert.equal(cut.status, 502);
  assert.equal(sent.length, 1, "nothing is sent when the draft check is cut off");
  assert.deepEqual(audits.at(-1), { status: "error", detail: "GET /v1.0/me/messages/d1" });
});

test("the mail broker logs an unreachable Graph without the token the failed request carried", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const token = "TOPSECRET-graph\ntoken";
  const result = await brokerMailCall({
    claims: owner(),
    body: { method: "GET", url: graph("/messages/m1") },
    tokens: { connectorAccessToken: async () => token },
    fetchImpl: async () => {
      throw new TypeError(`Headers.append: "Bearer ${token}" is an invalid header value.`);
    },
    audit: () => {},
  });
  assert.equal(result.status, 502);
  const lines = logged.mock.calls.map((c) => c.arguments.map(String).join(" "));
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /invalid header value/);
  assert.ok(!lines[0]!.includes("TOPSECRET"), lines[0]);
});
