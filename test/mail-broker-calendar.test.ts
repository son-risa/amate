import { test } from "node:test";
import assert from "node:assert/strict";
import { brokerMailCall } from "../src/api/mail-broker.ts";
import { personalScope } from "../src/types.ts";
import type { CapabilityClaims } from "../src/auth/capability-token.ts";
import type { BrokerFetch } from "../src/api/credential-broker.ts";
import { oauthProvider } from "../src/connectors/oauth.ts";

const HOST = "graph.microsoft.com";
const ME = "info@example.co.jp";
const graph = (path: string) => `https://${HOST}/v1.0/me${path}`;

const solo = { "@odata.etag": 'W/"v1"', isOrganizer: true, attendees: [], type: "singleInstance" };

function harness(event: Record<string, unknown> | string = solo, checkStatus = 200) {
  const sent: Array<{ url: string; method: string; ifMatch?: string; body?: string }> = [];
  const audits: Array<{ status: string; detail: string }> = [];
  const fetchImpl: BrokerFetch = async (url, init) => {
    sent.push({
      url,
      method: init.method,
      ...(init.headers["if-match"] ? { ifMatch: init.headers["if-match"] } : {}),
      ...(init.body ? { body: init.body } : {}),
    });
    const checking = url.includes("$select=isOrganizer");
    const answer = typeof event === "string" ? event : JSON.stringify(event);
    const text = checking ? answer : JSON.stringify({ id: "e1" });
    return { status: checking ? checkStatus : 200, contentType: "application/json", text: async () => text };
  };
  const call = (body: Record<string, unknown>) =>
    brokerMailCall({
      claims: {
        actorId: ME,
        scopeId: personalScope(ME),
        aud: "mail-broker",
        mail: { host: HOST },
        exp: Date.now() + 60_000,
      } satisfies CapabilityClaims,
      body,
      tokens: { connectorAccessToken: async () => "graph-token" },
      fetchImpl,
      audit: (e) => audits.push({ status: e.status, detail: e.detail }),
    });
  return { call, sent, audits };
}

const event = {
  subject: "Dentist",
  body: { contentType: "text", content: "bring the card" },
  start: { dateTime: "2026-10-20T10:00:00", timeZone: "Tokyo Standard Time" },
  end: { dateTime: "2026-10-20T11:00:00", timeZone: "Tokyo Standard Time" },
  isAllDay: false,
  location: { displayName: "Gifu" },
  showAs: "busy",
  isReminderOn: true,
  reminderMinutesBeforeStart: 30,
  sensitivity: "private",
};

test("the mail broker reads the person's calendars, including ones shared with them", async () => {
  for (const path of [
    "/calendars",
    "/calendarView?startDateTime=2026-10-13T00:00:00Z&endDateTime=2026-10-20T00:00:00Z",
    "/calendars/AAMk%2Fcal%3D/calendarView?startDateTime=2026-10-13T00:00:00Z&endDateTime=2026-10-20T00:00:00Z",
    "/events/AAMk%2Fev%3D",
  ]) {
    const h = harness();
    const result = await h.call({ method: "GET", url: graph(path) });
    assert.equal(result.status, 200, path);
    assert.equal(h.sent.length, 1, path);
    assert.equal(h.sent[0]!.url, graph(path));
    assert.equal(h.audits[0]!.status, "ok", path);
  }
});

test("the mail broker adds an event to the person's own calendar only without attendees, so no invitation goes out", async () => {
  const added = harness();
  assert.equal((await added.call({ method: "POST", url: graph("/events"), body: JSON.stringify(event) })).status, 200);
  assert.deepEqual(JSON.parse(added.sent[0]!.body!), event);
  for (const extra of [
    { attendees: [{ emailAddress: { address: "someone@example.com" }, type: "required" }] },
    { isOnlineMeeting: true },
    { recurrence: { pattern: { type: "daily", interval: 1 } } },
    { location: { displayName: "Room 1", locationEmailAddress: "room1@example.co.jp" } },
    { start: { dateTime: "2026-10-20T10:00:00", timeZone: "UTC", extra: "x" } },
    { showAs: "anything" },
    { reminderMinutesBeforeStart: -1 },
  ]) {
    const h = harness();
    const result = await h.call({
      method: "POST",
      url: graph("/events"),
      body: JSON.stringify({ ...event, ...extra }),
    });
    assert.equal(result.status, 403, JSON.stringify(extra));
    assert.deepEqual(h.sent, [], JSON.stringify(extra));
    assert.match(h.audits[0]!.detail, /^field_not_allowed POST/);
  }
});

test("the mail broker changes an event only after Graph says it is a one-off the person organises with no attendees", async () => {
  const changed = harness();
  const ok = await changed.call({
    method: "PATCH",
    url: graph("/events/e1?x=1"),
    body: JSON.stringify({ subject: "Moved" }),
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(
    changed.sent.map((s) => `${s.method} ${s.url}`),
    [`GET ${graph("/calendar/events/e1")}?$select=isOrganizer,attendees,type`, `PATCH ${graph("/events/e1")}`],
  );
  assert.equal(changed.sent[1]!.ifMatch, 'W/"v1"', "the change applies only to the version Graph was asked about");
  for (const other of [
    { ...solo, attendees: [{ emailAddress: { address: "a@example.com" } }] },
    { ...solo, isOrganizer: false },
    { ...solo, type: "seriesMaster" },
    { ...solo, type: "occurrence" },
    { "@odata.etag": 'W/"v1"', isOrganizer: true, type: "singleInstance" },
    { ...solo, "@odata.etag": "*" },
    { ...solo, "@odata.etag": "" },
    { isOrganizer: true, attendees: [], type: "singleInstance" },
  ]) {
    const h = harness(other);
    const result = await h.call({ method: "PATCH", url: graph("/events/e1"), body: JSON.stringify({ subject: "x" }) });
    assert.equal(result.status, 403, JSON.stringify(other));
    assert.equal(h.sent.length, 1, "only the check reaches Graph");
    assert.equal(h.audits.at(-1)!.detail, "not_a_solo_event PATCH /v1.0/me/events/e1");
  }
});

test("the mail broker treats an event check it cannot read as a failure, not as a refusal", async () => {
  const garbled = harness("<html>");
  const result = await garbled.call({
    method: "PATCH",
    url: graph("/events/e1"),
    body: JSON.stringify({ subject: "x" }),
  });
  assert.equal(result.status, 502);
  assert.equal(garbled.sent.length, 1, "nothing is changed");
  assert.deepEqual(garbled.audits.at(-1), { status: "error", detail: "GET /v1.0/me/calendar/events/e1 unreadable" });
});

test("the mail broker refuses deleting, cancelling, answering or forwarding an event and writing anyone else's calendar", async () => {
  for (const [method, path] of [
    ["DELETE", "/events/e1"],
    ["POST", "/events/e1/cancel"],
    ["POST", "/events/e1/accept"],
    ["POST", "/events/e1/decline"],
    ["POST", "/events/e1/forward"],
    ["POST", "/calendars/c1/events"],
    ["PATCH", "/calendars/c1/events/e1"],
    ["POST", "/calendars"],
    ["GET", "/calendar/calendarPermissions"],
    ["POST", "/calendar/getSchedule"],
  ] as const) {
    const h = harness();
    const result = await h.call({ method, url: graph(path), body: JSON.stringify({ subject: "x" }) });
    assert.equal(result.status, 403, `${method} ${path}`);
    assert.deepEqual(h.sent, [], `${method} ${path}`);
  }
  const other = harness();
  assert.equal(
    (await other.call({ method: "GET", url: `https://${HOST}/v1.0/users/boss@example.co.jp/calendarView` })).status,
    403,
  );
  assert.deepEqual(other.sent, []);
});

test("Microsoft is asked to read shared calendars, never to write them", () => {
  const scopes = oauthProvider("microsoft")!.scopes;
  assert.ok(scopes.includes("https://graph.microsoft.com/Calendars.ReadWrite"));
  assert.ok(scopes.includes("https://graph.microsoft.com/Calendars.Read.Shared"));
  assert.ok(!scopes.some((s) => s.endsWith("Calendars.ReadWrite.Shared")));
});

test("the mail broker changes only an event on the person's own default calendar, never one on a calendar shared with them", async () => {
  const shared = harness(solo, 404);
  const result = await shared.call({
    method: "PATCH",
    url: graph("/events/s1"),
    body: JSON.stringify({ subject: "x" }),
  });
  assert.equal(result.status, 403);
  assert.deepEqual(
    shared.sent.map((s) => `${s.method} ${s.url}`),
    [`GET ${graph("/calendar/events/s1")}?$select=isOrganizer,attendees,type`],
  );
  assert.equal(
    shared.audits.at(-1)!.detail,
    "not_a_solo_event PATCH /v1.0/me/events/s1 upstream 404",
    "the refusal keeps what Graph answered",
  );
});
