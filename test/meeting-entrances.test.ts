import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createServer } from "../src/api/server.ts";
import { NonRetryableTurnError, ProviderTurnError, RefusedTurnError } from "../src/core/turn-error.ts";
import { isOverheard } from "../src/sessions/items.ts";
import { personalScope } from "../src/types.ts";
import { portalSigner, browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";
import { listen, close } from "./support/http-server.ts";

type Json = Record<string, any>;

const SECRET = "meeting-entrance-source".repeat(3);
const CAPABILITY_SECRET = "meeting-entrance-agent".repeat(3);
const IDENTITY_SECRET = "meeting-entrance-person".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const STARTED_AT = Date.UTC(2026, 10, 23, 18, 2);
const ENDED_AT = Date.UTC(2026, 10, 23, 18, 47);
const TIMEZONE = "America/Los_Angeles";
const BRIEF = "Weekly sync with Dana";
const FOLLOW_UP = { id: "send-deck", title: "Send Dana the deck", prompt: "Let's send the deck.", icon: "📊" };
const READABLE = `Summary\n\n\`\`\`followups\n${JSON.stringify([FOLLOW_UP])}\n\`\`\``;
const UNREADABLE = "Summary\n```followups\nnot json\n```";
let writeUp: string | Error = READABLE;
let spoken = "";

const mock = createMockAgent();
const config = testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET });
const built = buildApp(config, {
  agent: {
    ...mock,
    runTurn: async (input) => {
      const result = await mock.runTurn(input);
      if (input.input.includes("The recording stopped") && writeUp instanceof Error) throw writeUp;
      if (input.input.includes("The recording started")) return { ...result, reply: BRIEF };
      if (input.input.includes("The recording stopped")) return { ...result, reply: String(writeUp) };
      return result;
    },
  },
});

const serve = (openaiApiKey?: string) =>
  createServer(built.app, {
    ...testCore(built),
    ...browserSessionDeps,
    ...(openaiApiKey ? { openaiApiKey } : {}),
    signingSecret: SECRET,
    capabilitySecret: CAPABILITY_SECRET,
    portalIdentitySecret: IDENTITY_SECRET,
    requireSignedPortalIdentity: true,
  });
const keyed = serve("meeting-entrance-openai");
const keyless = serve();
let base = "";
let keylessBase = "";

const realFetch = globalThis.fetch;
const outsideServices: typeof fetch = async (url, init) => {
  if (String(url).startsWith("https://api.openai.com/")) return Response.json({ text: spoken });
  if (!String(url).startsWith("https://www.googleapis.com/")) return realFetch(url, init);
  const at = (minutes: number) => new Date(STARTED_AT + minutes * 60_000).toISOString();
  return Response.json({
    items: [
      {
        summary: "Earlier review",
        start: { dateTime: at(-1) },
        end: { dateTime: at(-0.5) },
        attendees: [{ email: "dana@example.com" }],
      },
      {
        summary: "Weekly sync",
        start: { dateTime: at(-2) },
        end: { dateTime: at(28) },
        attendees: [{ email: "alice@example.com", self: true }, { email: "dana@example.com" }],
      },
    ],
  });
};

before(async () => {
  globalThis.fetch = outsideServices;
  await seedMembers(
    built.app,
    ["alice", "bob", "carol", "dana", "erin", "frank"].map((person) => testMember(person)),
  );
  for (const person of ["alice", "bob", "carol", "dana"]) await enableRecorder(person);
  await built.connectorTokens.setConnectorToken(
    "www.googleapis.com",
    "alice",
    { accessToken: "meeting-entrance-google" },
    "personal",
  );
  built.runtime.start();
  base = await listen(keyed);
  keylessBase = await listen(keyless);
});

after(async () => {
  globalThis.fetch = realFetch;
  for (const server of [keyed, keyless]) await close(server);
});

const enableRecorder = (person: string) =>
  built.featureFlags.setEnabled("meeting_recorder", personalScope(person), true, "alice");

interface Sent {
  body?: unknown;
  audio?: boolean;
  imp?: string;
  server?: string;
  browser?: boolean;
}

async function call(person: string, method: string, path: string, sent: Sent = {}) {
  let raw: string | undefined;
  if (sent.body !== undefined) raw = JSON.stringify(sent.body);
  if (sent.audio) raw = "audio";
  const { target, headers: caller } = sent.browser
    ? {
        target: path.replace("/v1/web/", "/api/"),
        headers: { cookie: browserSessionCookie(person), origin: browserSessionDeps.portalUrl },
      }
    : sign(person, method, path, raw, sent.imp ? { imp: sent.imp } : {});
  const res = await fetch(`${sent.server ?? base}${target}`, {
    method,
    headers: {
      ...caller,
      ...(raw === undefined ? {} : { "content-type": sent.audio ? "audio/webm" : "application/json" }),
    },
    ...(raw === undefined ? {} : { body: raw }),
  });
  return { status: res.status, json: (await res.json()) as Json };
}

const threadOf = (person: string, id: string) => `web:${person}:meeting:${id}`;
const stored = async (id: string) => (await built.sessions.getMeeting(testTenant, id))!;
const open = (person: string, id: string, extra: Json = {}) =>
  call(person, "POST", "/v1/web/meetings", { body: { id, startedAt: STARTED_AT, timezone: TIMEZONE, ...extra } });
const note = (person: string, id: string) => call(person, "GET", `/v1/web/meetings/${id}`);
const stop = (person: string, id: string, extra: Json = {}) =>
  call(person, "POST", `/v1/web/meetings/${id}/stop`, { body: { endedAt: ENDED_AT, ...extra } });
const save = (person: string, id: string, notes: unknown) =>
  call(person, "PUT", `/v1/web/meetings/${id}/notes`, { body: { notes } });
const speech = (id: string, at: number, sent: Sent) =>
  call("alice", "POST", `/v1/web/meetings/${id}/speech?speaker=others&at=${at}`, { ...sent, browser: true });
const heard = async (id: string) =>
  (await built.sessions.getItems((await stored(id)).sessionId, { messagesOnly: true })).filter(isOverheard);
const stopTurns = async (person: string, id: string) =>
  (await built.runs.list({ threadRef: threadOf(person, id) })).filter((run) =>
    run.request.text.includes("The recording stopped"),
  );

async function newMeeting(person = "alice") {
  const id = randomUUID();
  const opened = await open(person, id);
  assert.equal(opened.status, 201, JSON.stringify(opened.json));
  return id;
}

async function shareWith(attendee: string, id: string) {
  const shared = await call("alice", "POST", `/v1/shares/meeting/${id}`, {
    body: { scope: personalScope(attendee), access: "view" },
  });
  assert.equal(shared.status, 200, JSON.stringify(shared.json));
}

async function writtenUp(id: string, reply: string) {
  writeUp = reply;
  assert.equal((await stop("alice", id)).status, 202);
  const run = await built.runs.waitFor((await stored(id)).stopRunId!, 20_000);
  assert.equal(run?.result?.reply, reply);
}

test("PRM-1121: GET /v1/web/meetings answers enabled false until the person's meeting_recorder flag is on, and once it is on answers enabled true when nobody is impersonating the person, with openaiTranscription true on a server that holds an OpenAI key", async () => {
  const status = async (imp?: string) => {
    const answer = await call("erin", "GET", "/v1/web/meetings", imp ? { imp } : {});
    return [answer.status, answer.json];
  };
  assert.deepEqual(await status(), [200, { enabled: false }]);
  await enableRecorder("erin");
  assert.deepEqual(await status(), [200, { enabled: true, openaiTranscription: true }]);
  assert.deepEqual(await status("alice"), [200, { enabled: false }]);
});

test("PRM-1122: While the person's meeting_recorder flag is off, POST /v1/web/meetings answers 404", async () => {
  const id = randomUUID();
  assert.equal((await open("frank", id)).status, 404);
  assert.equal(await built.sessions.getMeeting(testTenant, id), null);
  assert.equal(await built.sessions.getByThread(threadOf("frank", id)), null);
  await enableRecorder("frank");
  assert.equal((await open("frank", id)).status, 201);
});

test("PRM-1123: POST /v1/web/meetings with a new meeting id answers 201 with the path /s/<conversation id> of the conversation it opens, titled with the Google Calendar event under way at startedAt; with no Google Calendar connection and no app given, the conversation is titled Meeting · <month day, time> in the timezone given", async () => {
  const opens = async (person: string, extra: Json, title: string) => {
    const id = randomUUID();
    const answer = await open(person, id, extra);
    const conversation = (await built.sessions.getByThread(threadOf(person, id)))!;
    assert.deepEqual([answer.status, answer.json.path], [201, `/s/${conversation.id}`]);
    assert.equal(conversation.title?.replaceAll("\u202f", " "), title);
  };
  await opens("alice", { app: "Zoom" }, "Weekly sync");
  await opens("carol", {}, "Meeting · Nov 23, 10:02 AM");
});

test("PRM-1124: A segment that POST /v1/web/meetings/:id/speech transcribes to text is stored as an overheard line, named Others for the speaker others, and the answer carries that text and the prompt for the next segment; a segment that transcribes to empty text is answered with empty text and nothing is stored", async () => {
  const id = await newMeeting();
  const next = `${BRIEF}\nDana said revenue tripled.`;
  spoken = "Dana said revenue tripled.";
  const first = await speech(id, 1_795_000_000_000, { audio: true });
  assert.deepEqual([first.status, first.json], [200, { text: spoken, prompt: next }]);
  const lines = await heard(id);
  assert.deepEqual(
    lines.map((line) => [line.text, line.body]),
    [["Dana said revenue tripled.", { overheard: true, speakerId: "others", name: "Others" }]],
  );
  spoken = "";
  const silence = await speech(id, 1_795_000_005_000, { audio: true });
  assert.deepEqual([silence.status, silence.json], [200, { text: "", prompt: next }]);
  assert.deepEqual(await heard(id), lines);
});

test("PRM-1125: On a server with no OpenAI key, POST /v1/web/meetings/:id/speech with a JSON body stores the text the Mac transcribed, trimmed, answers 400 to a JSON body with no text, and answers 403 with transcription_unavailable to audio", async () => {
  const id = await newMeeting();
  const at = 1_795_000_030_000;
  const local = await speech(id, at, { body: { text: " Margins are flat. " }, server: keylessBase });
  assert.deepEqual([local.status, local.json.text], [200, "Margins are flat."]);
  const texts = async () => (await heard(id)).map((line) => line.text);
  assert.deepEqual(await texts(), ["Margins are flat."]);
  assert.equal((await speech(id, at + 1000, { body: {}, server: keylessBase })).status, 400);
  const refused = await speech(id, at + 2000, { audio: true, server: keylessBase });
  assert.deepEqual([refused.status, refused.json.error], [403, "transcription_unavailable"]);
  assert.deepEqual(await texts(), ["Margins are flat."]);
  spoken = "Costs are up.";
  assert.equal((await speech(id, at + 2000, { audio: true })).status, 200);
});

test("PRM-1126: An attendee the meeting was shared with gets 404 from POST /v1/web/meetings/:id/stop", async () => {
  const id = await newMeeting();
  await shareWith("dana", id);
  assert.equal((await note("dana", id)).status, 200);
  assert.equal((await stop("dana", id)).status, 404);
  assert.equal((await stored(id)).endedAt, undefined);
  assert.deepEqual(await stopTurns("alice", id), []);
  assert.equal((await stop("alice", id)).status, 202);
});

test("PRM-1127: POST /v1/web/meetings/:id/stop with discard true answers 202, archives the meeting's conversation and starts no write-up turn", async () => {
  const id = await newMeeting();
  const archived = async () =>
    (await built.sessions.getForParticipant((await stored(id)).sessionId, "alice"))!.archived;
  assert.ok(!(await archived()));
  assert.equal((await stop("alice", id, { discard: true })).status, 202);
  assert.equal(await archived(), true);
  assert.equal((await stored(id)).stopRunId, undefined);
  assert.deepEqual(await stopTurns("alice", id), []);
  const kept = await newMeeting();
  assert.equal((await stop("alice", kept)).status, 202);
  assert.equal((await stopTurns("alice", kept)).length, 1);
});

test("PRM-1128: POST /v1/web/meetings/:id/alive on a meeting that has not ended answers 200, after which the meeting note reads live again; once the meeting is stopped it answers 409 with meeting_ended", async () => {
  const id = await newMeeting();
  const database = new pg.Client({ connectionString: config.databaseUrl });
  await database.connect();
  const aged = await database.query("UPDATE meetings SET last_seen_at = $1 WHERE id = $2", [STARTED_AT - 1, id]);
  await database.end();
  assert.equal(aged.rowCount, 1);
  const live = async () => (await note("alice", id)).json.live;
  const alive = () => call("alice", "POST", `/v1/web/meetings/${id}/alive`, { body: {} });
  assert.equal(await live(), false);
  assert.equal((await alive()).status, 200);
  assert.equal(await live(), true);
  assert.equal((await stop("alice", id)).status, 202);
  const ended = await alive();
  assert.deepEqual([ended.status, ended.json.error], [409, "meeting_ended"]);
});

test("PRM-1129: GET /v1/web/meetings/:id answers 404 to a person who neither recorded the meeting nor was shared into it; an attendee shared into it gets the note with calendar null and notes that do not hold the recorder's notes", async () => {
  const id = await newMeeting();
  assert.equal((await save("alice", id, "Ask about churn")).status, 200);
  await shareWith("dana", id);
  assert.equal((await note("bob", id)).status, 404);
  const own = await note("alice", id);
  assert.deepEqual([own.status, own.json.calendar, own.json.notes], [200, "found", "Ask about churn"]);
  const theirs = await note("dana", id);
  assert.deepEqual(
    [theirs.status, theirs.json.calendar, theirs.json.notes, theirs.json.event.title],
    [200, null, "", "Weekly sync"],
  );
});

test("PRM-1130: In GET /v1/web/meetings/:id, a followups block in the write-up is taken out of writeup and listed in followUps for the person who recorded the meeting, an attendee shared into it gets the same writeup with followUps empty, and a followups block that cannot be read stays in writeup with followUps empty", async () => {
  const written = async (person: string, id: string) => {
    const { status, json } = await note(person, id);
    return [status, json.writeup, json.followUps];
  };
  const id = await newMeeting();
  await shareWith("dana", id);
  await writtenUp(id, READABLE);
  assert.deepEqual(await written("alice", id), [200, "Summary", [FOLLOW_UP]]);
  assert.deepEqual(await written("dana", id), [200, "Summary", []]);
  const broken = await newMeeting();
  await writtenUp(broken, UNREADABLE);
  assert.deepEqual(await written("alice", broken), [200, UNREADABLE, []]);
});

test("PRM-1131: PUT /v1/web/meetings/:id/notes answers 400 when notes is not text, saves text notes trimmed for the person who sent them, and lets an attendee shared into the meeting save their own notes beside the recorder's", async () => {
  const id = await newMeeting();
  await shareWith("dana", id);
  assert.equal((await save("alice", id, 7)).status, 400);
  assert.deepEqual((await stored(id)).notes, {});
  const own = await save("alice", id, " Ask about churn ");
  assert.deepEqual([own.status, own.json], [200, { notes: "Ask about churn" }]);
  assert.deepEqual((await stored(id)).notes, { alice: "Ask about churn" });
  assert.equal((await save("dana", id, "Dana's own")).status, 200);
  assert.deepEqual((await stored(id)).notes, { alice: "Ask about churn", dana: "Dana's own" });
});

test("PRM-2160: When the turn that writes the meeting up is refused or fails, GET /v1/web/meetings/:id says so to everyone who can read the meeting and gives the reason only to the person who recorded it", async () => {
  const spent = "This workspace has used up its included model budget. Connect your own Claude or ChatGPT account";
  for (const [thrown, status, reason, more] of [
    [new RefusedTurnError("made-up refusal"), "refused", "made-up refusal", {}],
    [new NonRetryableTurnError("made-up failure"), "failed", "made-up failure", {}],
    [
      new ProviderTurnError("made-up words", { code: "model_budget", retryable: false, raw: "made-up words" }),
      "refused",
      spent,
      { refusalKind: "model_budget", setupCard: "model_connect" },
    ],
  ] as const) {
    writeUp = thrown;
    const id = await newMeeting();
    await shareWith("dana", id);
    assert.equal((await note("alice", id)).json.writeUpFailure, null);
    assert.equal((await stop("alice", id)).status, 202);
    await built.runs.waitFor((await stored(id)).stopRunId!, 20_000);
    const told = (await note("alice", id)).json;
    assert.deepEqual([told.writing, told.writeup], [false, null]);
    const { reason: said, ...rest } = told.writeUpFailure;
    assert.ok(said.startsWith(reason), said);
    assert.deepEqual(rest, { status, ...more });
    assert.deepEqual((await note("dana", id)).json.writeUpFailure, { status });
  }
  const written = await newMeeting();
  await writtenUp(written, READABLE);
  assert.equal((await note("alice", written)).json.writeUpFailure, null);
});
