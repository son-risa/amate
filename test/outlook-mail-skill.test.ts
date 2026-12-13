import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(process.cwd(), "skills-seed", "outlook-mail", "scripts", "outlook.py");
const havePython = spawnSync("python3", ["--version"]).status === 0;

const BROKER = "http://api.test/v1/mail/broker";

type Call = { args: string[]; method: string; url: string; body?: Record<string, unknown>; prefer?: string };

function run(args: string[], replies: Record<string, unknown>, session = "broker-session") {
  const dir = mkdtempSync(join(tmpdir(), "outlook-skill-"));
  const log = join(dir, "calls.jsonl");
  writeFileSync(join(dir, "replies.json"), JSON.stringify(replies));
  writeFileSync(
    join(dir, "curl"),
    `#!/usr/bin/env python3
import json, sys
args = sys.argv[1:]
req = json.loads(args[args.index("--data") + 1])
open(${JSON.stringify(log)}, "a").write(json.dumps({"args": args, "req": req}) + "\\n")
replies = json.load(open(${JSON.stringify(join(dir, "replies.json"))}))
for prefix, body in replies.items():
    if req["url"].startswith(prefix):
        sys.stdout.write(json.dumps({"status": 200, "body": json.dumps(body)}) + "\\n200"); sys.exit(0)
sys.stdout.write(json.dumps({"status": 404, "body": "{}"}) + "\\n200")
`,
    { mode: 0o755 },
  );
  const res = spawnSync("python3", [SCRIPT, ...args], {
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      AGENT_API_URL: "http://api.test",
      ...(session ? { MAIL_BROKER_TOKEN_GRAPH_MICROSOFT_COM: session } : {}),
    },
    encoding: "utf8",
  });
  const calls = readFileSync(log, { flag: "a+", encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const { args, req } = JSON.parse(line) as {
        args: string[];
        req: { method: string; url: string; body?: string; prefer?: string };
      };
      return {
        args,
        method: req.method,
        url: req.url,
        ...(req.body ? { body: JSON.parse(req.body) as Record<string, unknown> } : {}),
        ...(req.prefer ? { prefer: req.prefer } : {}),
      } satisfies Call;
    });
  return { ...res, calls };
}

const message = (id: string, from: string, at: string) => ({
  id,
  conversationId: "conv-1",
  subject: "Quote",
  from: { emailAddress: { name: from, address: `${from}@example.com` } },
  toRecipients: [{ emailAddress: { address: "info@example.co.jp" } }],
  receivedDateTime: at,
  bodyPreview: "preview",
  webLink: `https://outlook.office.com/${id}`,
  body: { contentType: "text", content: `body of ${id}` },
});

test(
  "outlook-mail lists unread inbox mail through the mail broker and only reads",
  { skip: !havePython && "python3 is required" },
  () => {
    const out = run(["unread", "--days", "3", "--limit", "5"], {
      "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages": {
        value: [message("m1", "alice", "2026-10-02T01:00:00Z")],
      },
    });
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(JSON.parse(out.stdout)[0], {
      id: "m1",
      conversationId: "conv-1",
      subject: "Quote",
      from: { name: "alice", address: "alice@example.com" },
      to: ["info@example.co.jp"],
      cc: [],
      receivedAt: "2026-10-02T01:00:00Z",
      preview: "preview",
      webLink: "https://outlook.office.com/m1",
    });
    assert.equal(out.calls.length, 1);
    const call = out.calls[0]!;
    assert.ok(call.args.includes("x-agent-capability: broker-session"), "the broker session, not a mail token");
    assert.equal(call.args.at(-1), BROKER, "the helper talks to the broker, never to Graph");
    assert.equal(call.method, "GET", "reading never writes");
    const url = new URL(call.url);
    assert.match(url.searchParams.get("$filter") ?? "", /^receivedDateTime ge \S+Z and isRead eq false$/);
    assert.equal(url.searchParams.get("$top"), "5");
  },
);

test(
  "outlook-mail's thread is oldest-first and says whether the user wrote last",
  { skip: !havePython && "python3 is required" },
  () => {
    const out = run(["thread", "conv-1"], {
      "https://graph.microsoft.com/v1.0/me/messages": {
        value: [message("m2", "info", "2026-10-02T02:00:00Z"), message("m1", "alice", "2026-10-02T01:00:00Z")],
      },
      "https://graph.microsoft.com/v1.0/me?": { mail: "INFO@example.com" },
    });
    assert.equal(out.status, 0, out.stderr);
    const thread = JSON.parse(out.stdout) as { messages: Array<{ id: string; body: string }>; lastFromMe: boolean };
    assert.deepEqual(
      thread.messages.map((m) => m.id),
      ["m1", "m2"],
    );
    assert.equal(thread.messages[0]!.body, "body of m1");
    assert.equal(thread.lastFromMe, true);
  },
);

test(
  "outlook-mail's thread leaves drafts out, so a reply the user only started is not their answer",
  { skip: !havePython && "python3 is required" },
  () => {
    const out = run(["thread", "conv-1"], {
      "https://graph.microsoft.com/v1.0/me/messages": {
        value: [
          message("m1", "alice", "2026-10-02T01:00:00Z"),
          { ...message("d1", "info", "2026-10-02T03:00:00Z"), isDraft: true },
        ],
      },
      "https://graph.microsoft.com/v1.0/me?": { mail: "info@example.com" },
    });
    assert.equal(out.status, 0, out.stderr);
    const thread = JSON.parse(out.stdout) as { messages: Array<{ id: string }>; lastFromMe: boolean };
    assert.deepEqual(
      thread.messages.map((m) => m.id),
      ["m1"],
    );
    assert.equal(thread.lastFromMe, false);
    assert.match(new URL(out.calls[0]!.url).searchParams.get("$select") ?? "", /(^|,)isDraft(,|$)/);
  },
);

test("outlook-mail's inbox lists read and unread mail alike", { skip: !havePython && "python3 is required" }, () => {
  const out = run(["inbox", "--days", "3", "--limit", "5"], {
    "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages": {
      value: [message("m1", "alice", "2026-10-02T01:00:00Z")],
    },
  });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout)[0].id, "m1");
  assert.equal(out.calls.length, 1);
  const url = new URL(out.calls[0]!.url);
  assert.equal(out.calls[0]!.method, "GET");
  assert.match(url.searchParams.get("$filter") ?? "", /^receivedDateTime ge \S+Z$/);
  assert.equal(url.searchParams.get("$top"), "5");
});

test(
  "outlook-mail without a broker session stops and names the fix",
  { skip: !havePython && "python3 is required" },
  () => {
    const out = run(["unread"], {}, "");
    assert.notEqual(out.status, 0);
    assert.match(out.stderr, /connect Microsoft/);
    assert.equal(out.calls.length, 0);
  },
);

function bodyFile(text: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "outlook-body-")), "body.txt");
  writeFileSync(path, text);
  return path;
}

const sentAs = ({ method, url, body }: Call) => ({ method, url, body });

const draftReply = {
  id: "d1",
  subject: "Re: Quote",
  toRecipients: [{ emailAddress: { address: "alice@example.com" } }],
  ccRecipients: [],
  webLink: "https://outlook.office.com/d1",
};

test(
  "outlook-mail writes a new draft as plain text and hands back its link, never sending it",
  { skip: !havePython && "python3 is required" },
  () => {
    const out = run(
      [
        "draft",
        "--to",
        "alice@example.com",
        "--cc",
        "bob@example.com",
        "--subject",
        "Quote",
        "--body-file",
        bodyFile("Hello"),
      ],
      { "https://graph.microsoft.com/v1.0/me/messages": { ...draftReply, subject: "Quote" } },
    );
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(JSON.parse(out.stdout), {
      draftId: "d1",
      subject: "Quote",
      to: ["alice@example.com"],
      cc: [],
      webLink: "https://outlook.office.com/d1",
    });
    assert.equal(out.calls.length, 1);
    assert.deepEqual(sentAs(out.calls[0]!), {
      method: "POST",
      url: "https://graph.microsoft.com/v1.0/me/messages",
      body: {
        subject: "Quote",
        body: { contentType: "Text", content: "Hello" },
        toRecipients: [{ emailAddress: { address: "alice@example.com" } }],
        ccRecipients: [{ emailAddress: { address: "bob@example.com" } }],
      },
    });
  },
);

test(
  "outlook-mail writes a reply draft through createReply, or createReplyAll with --all",
  { skip: !havePython && "python3 is required" },
  () => {
    for (const [extra, action] of [
      [[], "createReply"],
      [["--all"], "createReplyAll"],
    ] as const) {
      const out = run(["reply", "m1", ...extra, "--body-file", bodyFile("Thanks")], {
        [`https://graph.microsoft.com/v1.0/me/messages/m1/${action}`]: draftReply,
      });
      assert.equal(out.status, 0, out.stderr);
      assert.equal((JSON.parse(out.stdout) as { draftId: string }).draftId, "d1");
      assert.deepEqual(sentAs(out.calls[0]!), {
        method: "POST",
        url: `https://graph.microsoft.com/v1.0/me/messages/m1/${action}`,
        body: { comment: "Thanks" },
      });
    }
  },
);

test(
  "outlook-mail rewrites a draft, and refuses a message that is not a draft",
  { skip: !havePython && "python3 is required" },
  () => {
    const edited = run(["update-draft", "d1", "--body-file", bodyFile("New text"), "--subject", "Re: Quote v2"], {
      "https://graph.microsoft.com/v1.0/me/messages/d1": { ...draftReply, isDraft: true },
    });
    assert.equal(edited.status, 0, edited.stderr);
    assert.equal(edited.calls.length, 2);
    assert.deepEqual(sentAs(edited.calls[1]!), {
      method: "PATCH",
      url: "https://graph.microsoft.com/v1.0/me/messages/d1",
      body: { body: { contentType: "Text", content: "New text" }, subject: "Re: Quote v2" },
    });

    const refused = run(["update-draft", "m1", "--body-file", bodyFile("New text")], {
      "https://graph.microsoft.com/v1.0/me/messages/m1": { id: "m1", isDraft: false },
    });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /not a draft/);
    assert.equal(refused.calls.length, 1, "nothing is written to a message that is not a draft");
  },
);

test(
  "outlook-mail sends only a draft, as it stands, and refuses a message that is not a draft",
  { skip: !havePython && "python3 is required" },
  () => {
    const sent = run(["send", "d1"], {
      "https://graph.microsoft.com/v1.0/me/messages/d1/send": {},
      "https://graph.microsoft.com/v1.0/me/messages/d1": { ...draftReply, isDraft: true },
    });
    assert.equal(sent.status, 0, sent.stderr);
    assert.deepEqual(JSON.parse(sent.stdout), {
      draftId: "d1",
      subject: "Re: Quote",
      to: ["alice@example.com"],
      cc: [],
      webLink: "https://outlook.office.com/d1",
      sent: true,
    });
    assert.deepEqual(
      sent.calls.map((c) => `${c.method} ${c.url.split("?")[0]}`),
      [
        "GET https://graph.microsoft.com/v1.0/me/messages/d1",
        "POST https://graph.microsoft.com/v1.0/me/messages/d1/send",
      ],
    );
    assert.equal(sent.calls[1]!.body, undefined, "the send carries nothing that could change the draft");

    const refused = run(["send", "m1"], {
      "https://graph.microsoft.com/v1.0/me/messages/m1": { id: "m1", isDraft: false },
    });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /not a draft/);
    assert.equal(refused.calls.length, 1, "a message that is not a draft is never sent on");
  },
);

test("outlook-mail sends nothing but its own drafts: the helper names no other send endpoint", () => {
  const source = readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(source, /sendMail|forward/i);
  assert.match(source, /createReply/, "the scan reads the helper that writes drafts");
});

test(
  "outlook-mail lists events in the person's own time zone, from the start of their day",
  { skip: !havePython && "python3 is required" },
  () => {
    const out = run(["events", "--tz", "Asia/Tokyo", "--from", "2026-10-20", "--days", "2", "--calendar", "cal/1"], {
      "https://graph.microsoft.com/v1.0/me/calendars/cal%2F1/calendarView": {
        value: [
          {
            id: "e1",
            subject: "Dentist",
            start: { dateTime: "2026-10-20T10:00:00" },
            end: { dateTime: "2026-10-20T11:00:00" },
            isOrganizer: true,
            attendees: [],
            type: "singleInstance",
          },
        ],
      },
    });
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.calls.length, 1);
    const url = new URL(out.calls[0]!.url);
    assert.equal(url.searchParams.get("startDateTime"), "2026-10-20T00:00:00+09:00");
    assert.equal(url.searchParams.get("endDateTime"), "2026-10-22T00:00:00+09:00");
    assert.equal(out.calls[0]!.prefer, 'outlook.timezone="Asia/Tokyo"');
    const [listed] = JSON.parse(out.stdout) as Array<{ id: string; attendees: number }>;
    assert.deepEqual([listed!.id, listed!.attendees], ["e1", 0]);
  },
);

test(
  "outlook-mail adds an event with no attendees, and changes only the fields it was given",
  { skip: !havePython && "python3 is required" },
  () => {
    const added = run(
      [
        "add-event",
        "--tz",
        "Asia/Tokyo",
        "--subject",
        "Dentist",
        "--start",
        "2026-10-20T10:00",
        "--end",
        "2026-10-20T11:00",
      ],
      { "https://graph.microsoft.com/v1.0/me/events": { id: "e1" } },
    );
    assert.equal(added.status, 0, added.stderr);
    assert.deepEqual(added.calls[0]!.body, {
      subject: "Dentist",
      start: { dateTime: "2026-10-20T10:00", timeZone: "Asia/Tokyo" },
      end: { dateTime: "2026-10-20T11:00", timeZone: "Asia/Tokyo" },
      isAllDay: false,
      showAs: "busy",
    });
    const moved = run(["update-event", "e2", "--tz", "Asia/Tokyo", "--subject", "Moved", "--location", "Gifu"], {
      "https://graph.microsoft.com/v1.0/me/events/e2": { id: "e2" },
    });
    assert.equal(moved.status, 0, moved.stderr);
    assert.deepEqual(
      moved.calls.map((c) => [c.method, c.body]),
      [["PATCH", { subject: "Moved", location: { displayName: "Gifu" } }]],
      "the helper changes only the fields it was given, and leaves the attendee check to the broker",
    );
  },
);

test(
  "outlook-mail's events leave declined events out unless asked, carry the response, and page up to a cap",
  { skip: !havePython && "python3 is required" },
  () => {
    const events = (more: boolean) => ({
      value: ["accepted", "declined"].map((response) => ({
        id: response,
        subject: response,
        start: { dateTime: "2026-10-20T10:00:00" },
        end: { dateTime: "2026-10-20T11:00:00" },
        responseStatus: { response },
      })),
      ...(more ? { "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView?next" } : {}),
    });
    const view = "https://graph.microsoft.com/v1.0/me/calendarView";
    const args = ["events", "--tz", "Asia/Tokyo", "--from", "2026-10-20", "--days", "7"];
    const plain = run(args, { [view]: events(false) });
    assert.equal(plain.status, 0, plain.stderr);
    assert.deepEqual(
      (JSON.parse(plain.stdout) as { id: string; response: string }[]).map((e) => [e.id, e.response]),
      [["accepted", "accepted"]],
    );
    assert.match(plain.calls[0]!.url, /%24skip=0/);
    const all = run([...args, "--declined"], { [view]: events(false) });
    assert.deepEqual(
      (JSON.parse(all.stdout) as { id: string }[]).map((e) => e.id),
      ["accepted", "declined"],
    );
    const endless = run(args, { [view]: events(true) });
    assert.notEqual(endless.status, 0);
    assert.match(endless.stderr, /more than 1000 events/);
    assert.deepEqual(
      endless.calls.map((call) => new URL(call.url).searchParams.get("$skip")),
      ["0", "100", "200", "300", "400", "500", "600", "700", "800", "900"],
    );
  },
);

test(
  "outlook-mail's invitations list only unanswered one-off requests the person does not organise",
  { skip: !havePython && "python3 is required" },
  () => {
    const event = (over: Record<string, unknown>) => ({
      id: "e1",
      subject: "Planning",
      isOrganizer: false,
      isCancelled: false,
      type: "singleInstance",
      responseStatus: { response: "notResponded" },
      ...over,
    });
    const message = (id: string, ev: Record<string, unknown>, meetingMessageType = "meetingRequest") => ({
      id,
      conversationId: `c-${id}`,
      subject: "Planning",
      meetingMessageType,
      event: ev,
    });
    const out = run(["invitations", "--tz", "Asia/Tokyo"], {
      "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages": {
        value: ["ok", "mine", "series", "answered", "cancelled", "update", "plain"].map((id) => ({
          id,
          "@odata.type": id === "plain" ? "#microsoft.graph.message" : "#microsoft.graph.eventMessageRequest",
        })),
      },
      "https://graph.microsoft.com/v1.0/me/messages/ok": message("ok", event({})),
      "https://graph.microsoft.com/v1.0/me/messages/mine": message("mine", event({ isOrganizer: true })),
      "https://graph.microsoft.com/v1.0/me/messages/series": message("series", event({ type: "seriesMaster" })),
      "https://graph.microsoft.com/v1.0/me/messages/answered": message(
        "answered",
        event({ responseStatus: { response: "accepted" } }),
      ),
      "https://graph.microsoft.com/v1.0/me/messages/cancelled": message("cancelled", event({ isCancelled: true })),
      "https://graph.microsoft.com/v1.0/me/messages/update": message("update", event({}), "meetingCancelled"),
    });
    assert.equal(out.status, 0, out.stderr);
    const listed = JSON.parse(out.stdout) as { id: string; eventId: string; conversationId: string }[];
    assert.deepEqual(
      listed.map((m) => [m.id, m.eventId, m.conversationId]),
      [["ok", "e1", "c-ok"]],
    );
    assert.equal(
      out.calls.filter((call) => call.url.includes("/me/messages/plain")).length,
      0,
      "a message that is not an invitation is not opened",
    );
    assert.ok(out.calls.every((call) => call.method === "GET"));
    assert.ok(
      out.calls
        .filter((call) => call.url.includes("/me/messages/"))
        .every((call) => new URL(call.url).searchParams.get("$expand") === "microsoft.graph.eventMessage/event"),
    );
  },
);

test(
  "outlook-mail's invitations read every page of the Inbox up to a cap that they name, and leave out invitations that ask for no answer",
  { skip: !havePython && "python3 is required" },
  () => {
    const endless = run(["invitations", "--tz", "Asia/Tokyo", "--limit", "2"], {
      "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages": {
        value: [],
        "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?next",
      },
    });
    assert.notEqual(endless.status, 0);
    assert.match(endless.stderr, /more than 20 inbox messages/);
    assert.deepEqual(
      endless.calls.map((call) => new URL(call.url).searchParams.get("$skip")),
      ["0", "2", "4", "6", "8", "10", "12", "14", "16", "18"],
    );
    const unasked = run(["invitations", "--tz", "Asia/Tokyo"], {
      "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages": {
        value: [{ id: "fyi", "@odata.type": "#microsoft.graph.eventMessageRequest" }],
      },
      "https://graph.microsoft.com/v1.0/me/messages/fyi": {
        id: "fyi",
        conversationId: "c-fyi",
        meetingMessageType: "meetingRequest",
        event: {
          id: "e1",
          isOrganizer: false,
          isCancelled: false,
          type: "singleInstance",
          responseRequested: false,
          responseStatus: { response: "notResponded" },
        },
      },
    });
    assert.equal(unasked.status, 0, unasked.stderr);
    assert.deepEqual(JSON.parse(unasked.stdout), []);
  },
);
