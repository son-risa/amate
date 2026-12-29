import "./support/auto-fake-sprites.ts";
import { after, before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { VOICE_PROMPTS } from "../plugins/chassis/src/voice-prompts.ts";
import { createServer } from "../src/api/server.ts";
import { LIVE_VOICES } from "../src/voice/voice.ts";
import { browserImpersonationCookie, browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";

const SECRET = "voice-entrance-source".repeat(3);
const CAPABILITY_SECRET = "voice-entrance-agent".repeat(3);
const IDENTITY_SECRET = "voice-entrance-person".repeat(3);
const OPENAI_KEY = "voice-entrance-openai".repeat(3);
const ORIGIN = browserSessionDeps.portalUrl;
const OFFER = JSON.stringify({ sdp: "v=0\r\no=offer" });
const ANSWER = { session: { id: "live_entrance" }, transport: { type: "webrtc", sdp: "v=0\r\no=answer" } };

const built = buildApp(
  testConfig({
    signingSecret: SECRET,
    capabilitySecret: CAPABILITY_SECRET,
    publicWebUrl: ORIGIN,
    adminGrants: "admin-alice:org_admin",
  }),
);
const deps = {
  ...testCore(built),
  ...browserSessionDeps,
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
};
const keyed = createServer(built.app, { ...deps, openaiApiKey: OPENAI_KEY });
const keyless = createServer(built.app, deps);
let keyedBase = "";
let keylessBase = "";

let transcriptionStatus = 200;
const asked: { url: string; authorization: string | null; body: string }[] = [];
const realFetch = globalThis.fetch;
mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const url = String(input);
  if (!url.startsWith("https://api.openai.com/")) return realFetch(input, init);
  const authorization = new Headers(init?.headers).get("authorization");
  asked.push({ url, authorization, body: await new Response(init?.body).text() });
  if (url.endsWith("/audio/transcriptions"))
    return Response.json({ text: "  Review this draft. \n", token: "must not leak" }, { status: transcriptionStatus });
  const extra = { api_key: "must not leak" };
  return Response.json({
    ...extra,
    session: { ...ANSWER.session, ...extra },
    transport: { ...ANSWER.transport, ...extra },
  });
});

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

before(async () => {
  await seedMembers(
    built.app,
    ["admin-alice", "alice", "bob", "carol", "dave"].map((person) => testMember(person)),
  );
  keyedBase = await listen(keyed);
  keylessBase = await listen(keyless);
});

beforeEach(() => {
  transcriptionStatus = 200;
  asked.length = 0;
});

after(async () => {
  for (const server of [keyed, keyless])
    await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
  mock.restoreAll();
});

type Caller = { person?: string; impersonating?: string; origin?: string | null; type?: string; keyless?: boolean };

async function call(method: string, path: string, caller: Caller, body?: string) {
  const headers: Record<string, string> = {};
  if (caller.person) headers.cookie = browserSessionCookie(caller.person);
  if (caller.impersonating) headers.cookie += `; ${browserImpersonationCookie(caller.person!, caller.impersonating)}`;
  const origin = caller.origin === undefined ? ORIGIN : caller.origin;
  if (origin !== null) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = caller.type ?? "application/json";
  const res = await fetch(`${caller.keyless ? keylessBase : keyedBase}/api${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  return { status: res.status, cache: res.headers.get("cache-control"), json: (await res.json()) as any };
}

async function signedOffer(person?: string) {
  const target = withSourceAuthNonce("/v1/web/voice/sessions", SECRET);
  const res = await fetch(`${keyedBase}${target}`, {
    method: "POST",
    headers: {
      ...signedHeaders(SECRET, "POST", target, OFFER),
      "content-type": "application/json",
      ...(person
        ? { [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET) }
        : {}),
    },
    body: OFFER,
  });
  return res.status;
}

const record = (caller: Caller) => call("POST", "/dictation", { type: "audio/mp4", ...caller }, "spoken-recording");
const offer = (caller: Caller, body = OFFER) => call("POST", "/voice/sessions", caller, body);
const choose = (caller: Caller, body: unknown) => call("PUT", "/voice", caller, JSON.stringify(body));
const voiceOf = async (person: string) => (await call("GET", "/voice", { person })).json.voice as string;
const impersonating = (target: string) => ({ person: "admin-alice", impersonating: target });

test("PRM-1209: On a deployment with no OpenAI key, to a signed-in person (alice in the test), GET /v1/web/dictation answers enabled false and provider null, and POST /v1/web/dictation answers 404 with dictation_disabled", async () => {
  const settings = await call("GET", "/dictation", { person: "alice", keyless: true });
  assert.deepEqual([settings.status, settings.json], [200, { enabled: false, provider: null }]);
  const refused = await record({ person: "alice", keyless: true });
  assert.deepEqual([refused.status, refused.json.error], [404, "dictation_disabled"]);
  assert.deepEqual(asked, []);
  assert.equal((await record({ person: "alice" })).status, 200);
});

test("PRM-1210: On a deployment with no OpenAI key, to a signed-in person (alice in the test), GET /v1/web/voice answers only enabled false and model gpt-live-1, and POST /v1/web/voice/sessions answers 404 with voice_disabled", async () => {
  const settings = await call("GET", "/voice", { person: "alice", keyless: true });
  assert.deepEqual([settings.status, settings.json], [200, { enabled: false, model: "gpt-live-1" }]);
  const refused = await offer({ person: "alice", keyless: true });
  assert.deepEqual([refused.status, refused.json.error], [404, "voice_disabled"]);
  assert.deepEqual(asked, []);
  assert.equal((await offer({ person: "alice" })).status, 201);
});

test("PRM-1211: On a deployment with an OpenAI key, GET /v1/web/dictation answers enabled true and provider OpenAI with cache-control no-store to the signed-in people tried (alice and bob), and enabled false to an admin impersonating someone", async () => {
  for (const person of ["alice", "bob", "admin-alice"]) {
    const settings = await call("GET", "/dictation", { person });
    assert.deepEqual(
      [settings.status, settings.cache, settings.json],
      [200, "no-store", { enabled: true, provider: "OpenAI" }],
    );
  }
  const asAlice = await call("GET", "/dictation", impersonating("alice"));
  assert.deepEqual([asAlice.status, asAlice.json.enabled], [200, false]);
});

test("PRM-1212: On a deployment with an OpenAI key, POST /v1/web/dictation from a signed-in browser answers 403 to a request from another origin (https://evil.test and null were tried) or with no origin, 404 to an admin impersonating someone, and 415 to a content type that is not audio (text/plain)", async () => {
  for (const origin of ["https://evil.test", "null", null])
    assert.equal((await record({ person: "alice", origin })).status, 403, String(origin));
  assert.equal((await record(impersonating("alice"))).status, 404);
  assert.equal((await record({ person: "alice", type: "text/plain" })).status, 415);
  assert.deepEqual(asked, []);
  for (const person of ["alice", "admin-alice"]) assert.equal((await record({ person })).status, 200, person);
});

test("PRM-1213: On a deployment with an OpenAI key, POST /v1/web/dictation given a non-empty audio body (audio/mp4 was tried) answers 200 with a body holding only text, the transcript OpenAI returned with its surrounding spaces removed; when OpenAI refuses with 401 it answers 502", async () => {
  const heard = await record({ person: "alice" });
  assert.deepEqual([heard.status, heard.json], [200, { text: "Review this draft." }]);
  assert.deepEqual(
    asked.map((request) => [request.url, request.authorization, request.body.includes("spoken-recording")]),
    [["https://api.openai.com/v1/audio/transcriptions", `Bearer ${OPENAI_KEY}`, true]],
  );
  transcriptionStatus = 401;
  assert.equal((await record({ person: "alice" })).status, 502);
});

test("PRM-1214: On a deployment with an OpenAI key, POST /v1/web/voice/sessions answers 401 to a request with no sign-in and 404 to an admin impersonating someone, and 400 to the bodies tried that are not JSON or whose sdp is not text beginning v=0 ({, null, [], {} and sdp bad)", async () => {
  assert.equal((await offer({})).status, 401);
  assert.equal(await signedOffer(), 401);
  assert.equal((await offer(impersonating("alice"))).status, 404);
  for (const body of ["{", "null", "[]", "{}", JSON.stringify({ sdp: "bad" })]) {
    const refused = await offer({ person: "alice" }, body);
    assert.deepEqual([refused.status, refused.json.error], [400, "invalid_offer"], body);
  }
  assert.deepEqual(asked, []);
  assert.equal(await signedOffer("alice"), 400);
  for (const person of ["alice", "admin-alice"]) assert.equal((await offer({ person })).status, 201, person);
});

test("PRM-1215: On a deployment with an OpenAI key, POST /v1/web/voice/sessions answers 201 with only the session id and the transport (type and sdp) OpenAI returned, leaving out the api_key OpenAI's answer carried, and asks OpenAI for the voice a person chose with PUT /v1/web/voice (carol) and for marin for a person who chose none (dave)", async () => {
  assert.equal((await choose({ person: "carol" }, { voice: "willow" })).status, 200);
  for (const person of ["carol", "dave"]) {
    const session = await offer({ person });
    assert.deepEqual([session.status, session.json], [201, ANSWER], person);
  }
  assert.deepEqual(
    asked.map((request) => [request.url, JSON.parse(request.body).session.audio.output.voice]),
    [
      ["https://api.openai.com/v1/live/sessions", "willow"],
      ["https://api.openai.com/v1/live/sessions", "marin"],
    ],
  );
});

test("PRM-1216: On a deployment with an OpenAI key, PUT /v1/web/voice answers 400 with invalid_voice to the voices tried that are not offered (none, nova, 3, __proto__); when a signed-in person, not an admin impersonating them, sends an offered voice (vesper) from the same origin it answers 200, after which GET /v1/web/voice answers that voice to the person who chose it (carol) and marin to another person who chose none (dave)", async () => {
  const earlier = await voiceOf("carol");
  for (const body of [{}, { voice: "none" }, { voice: "nova" }, { voice: 3 }, { voice: "__proto__" }]) {
    const refused = await choose({ person: "carol" }, body);
    assert.deepEqual([refused.status, refused.json.error], [400, "invalid_voice"], JSON.stringify(body));
  }
  assert.equal((await choose(impersonating("carol"), { voice: "vesper" })).status, 404);
  assert.equal((await choose({ person: "carol", origin: "https://evil.test" }, { voice: "vesper" })).status, 403);
  assert.equal(await voiceOf("carol"), earlier);
  assert.equal((await choose({ person: "carol" }, { voice: "vesper" })).status, 200);
  assert.equal(await voiceOf("carol"), "vesper");
  assert.equal(await voiceOf("dave"), "marin");
});

test("PRM-1217: On a deployment with an OpenAI key, GET /v1/web/voice answers a signed-in person who chose no voice (bob) enabled true, model gpt-live-1, voice marin, the offered voices in voices and the voice prompt texts in prompts, with cache-control no-store", async () => {
  const settings = await call("GET", "/voice", { person: "bob" });
  assert.deepEqual(
    [settings.status, settings.cache, settings.json],
    [
      200,
      "no-store",
      { enabled: true, model: "gpt-live-1", voice: "marin", voices: LIVE_VOICES, prompts: VOICE_PROMPTS },
    ],
  );
});
