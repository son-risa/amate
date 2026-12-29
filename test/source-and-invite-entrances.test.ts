import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { hashId } from "../src/util/crypto.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "source-invite-entrance-source".repeat(2);
const CAPABILITY_SECRET = "source-invite-entrance-agent".repeat(2);
const IDENTITY_SECRET = "source-invite-entrance-person".repeat(2);
const PORTAL = "https://portal.example.com";
const IDP = "https://idp.example.test/oidc/invites";
const PUSH_AUDIENCE = "https://qm.example.test/push";
const PUSH_ACCOUNT = "push@project.example.test";

const googleKey = await generateKeyPair("RS256");
const googleJwks = { keys: [{ ...(await exportJWK(googleKey.publicKey)), kid: "google", alg: "RS256" }] };
const idpAsked: Array<{ email: string; returnTo: string }> = [];
const mails: Array<{ to: string; text: string; html: string }> = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://www.googleapis.com/oauth2/v3/certs")) return Response.json(googleJwks);
  if (url.startsWith("https://gmail.googleapis.com/"))
    return Response.json(
      url.includes("/watch")
        ? { historyId: "100", expiration: String(Date.now() + 86_400_000) }
        : {
            emailAddress: `${new Headers(init?.headers).get("authorization")!.split(" ").at(-1)}@example.com`,
            historyId: "100",
          },
    );
  if (url === "https://api.resend.com/emails") {
    const sent = JSON.parse(String(init!.body));
    mails.push({ to: sent.to[0], text: sent.text, html: sent.html });
    return Response.json({ id: "mail" });
  }
  if (url === IDP) {
    const form = new URLSearchParams(String(init!.body));
    const email = form.get("email")!;
    idpAsked.push({ email, returnTo: form.get("return_to")! });
    if (email.startsWith("late@")) return Response.json("refused", { status: 403 });
    if (email.startsWith("known@")) return Response.json({ status: "registered" });
    return Response.json({ status: "invited", url: `https://idp.example.test/invite?t=${email}` }, { status: 201 });
  }
  return realFetch(input, init);
};

const appContainers: ReturnType<typeof createHttpServer>[] = [];
const daemon = createHttpServer(async (req, res) => {
  const args: string[] = JSON.parse(Buffer.concat(await req.toArray()).toString());
  if (args[0] === "run") {
    const container = createHttpServer((_req, answer) => answer.end("board"));
    appContainers.push(container);
    const port = Number(args[args.indexOf("-p") + 1]!.split(":")[1]);
    await new Promise<void>((resolve) => container.listen(port, "127.0.0.1", resolve));
  }
  if (args[0] === "ps") return void res.end(`${args[3]!.slice("name=".length)}\tnet\n`);
  res.end(args[0] === "inspect" ? "true\n" : "");
});
const binDir = mkdtempSync(join(tmpdir(), "source-invite-entrances-"));
writeFileSync(
  join(binDir, "docker"),
  `#!${process.execPath}
fetch(process.env.TEST_DOCKER_DAEMON, { method: "POST", body: JSON.stringify(process.argv.slice(2)) })
  .then((res) => res.text())
  .then((out) => process.stdout.write(out));
`,
  { mode: 0o755 },
);
process.env.PATH = `${binDir}${delimiter}${process.env.PATH}`;

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  gmailPubSub: { topic: "projects/p/topics/t", audience: PUSH_AUDIENCE, serviceAccount: PUSH_ACCOUNT },
  resendApiKey: "resend-key",
  emailFrom: "invites@example.com",
  idpInvite: { url: IDP, clientId: "qm", clientSecret: "idp-secret" },
});
const built = stopAtEnd(buildApp(config, { canClaimRuns: () => false }));
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
  portalUrl: PORTAL,
  emailAuthDomain: "corp.example",
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["U1", "U2", "alice", "bob", "mallory", "josh", "ada"].map((person) => testMember(person)),
  );
  for (const person of ["alice", "josh", "mallory"]) await inboxLoops(person, true);
  await new Promise<void>((resolve) => daemon.listen(0, "127.0.0.1", resolve));
  process.env.TEST_DOCKER_DAEMON = `http://127.0.0.1:${(daemon.address() as AddressInfo).port}`;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  for (const listening of [server, daemon, ...appContainers])
    await new Promise<void>((resolve) => listening.close(() => resolve()).closeAllConnections());
  rmSync(binDir, { recursive: true, force: true });
  globalThis.fetch = realFetch;
});

const inboxLoops = (person: string, on: boolean) =>
  built.featureFlags.setEnabled("inbox_loops", personalScope(person), on, "josh");

async function send(method: string, path: string, headers: Record<string, string>, raw?: string) {
  const res = await fetch(`${base}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
  const text = await res.text();
  const json = res.headers.get("content-type")?.startsWith("application/json") ? (JSON.parse(text) as Json) : {};
  return { status: res.status, headers: res.headers, text, json };
}

function call(person: string | null, method: string, path: string, body?: Json, extra: Record<string, string> = {}) {
  const raw = body && JSON.stringify(body);
  const query = person ? `${path.includes("?") ? "&" : "?"}principalId=${person}` : "";
  const target = withSourceAuthNonce(`${path}${query}`, SECRET);
  const identity = person && mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET);
  return send(
    method,
    target,
    {
      ...signedHeaders(SECRET, method, target, raw),
      ...(identity ? { [PORTAL_IDENTITY_HEADER]: identity } : {}),
      ...extra,
    },
    raw,
  );
}

async function agent(person: string, method: string, path: string, body?: Json, claims: Json = {}) {
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId: personalScope(person),
      audienceScopeId: personalScope(person),
      aud: CONTROL_PLANE_AUD,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
      ...claims,
    },
    CAPABILITY_SECRET,
  );
  const headers = { "x-agent-capability": token, "content-type": "application/json" };
  return send(method, path, headers, body && JSON.stringify(body));
}

const loopOf = async (owner: string, surface?: string) =>
  (
    await built.loops.store.create({
      owner,
      createdBy: owner,
      ownerScopeId: personalScope(owner),
      name: `loop ${randomUUID()}`,
      playbook: "Review",
      successCondition: "Reviewed",
      ...(surface ? { surface } : {}),
    })
  ).loop;

const published = () =>
  built.app.deploy({
    ownerScopeId: personalScope("U1"),
    createdBy: "U1",
    entrypoint: "node server.js",
    files: [{ path: "server.js", data: "" }],
    name: `board-${randomUUID().slice(0, 8)}`,
  });

test("PRM-636: When josh has a loop whose surface is inbox:gmail, GET /v1/loops/inbox with josh's capability answers 200 with that loop, and with ada's capability answers 200 with {loop: null, syncCron: null}", async () => {
  const loop = await loopOf("josh", "inbox:gmail");
  const own = await agent("josh", "GET", "/v1/loops/inbox");
  assert.equal(own.status, 200, own.text);
  assert.equal(own.json.loop.id, loop.id);
  const other = await agent("ada", "GET", "/v1/loops/inbox");
  assert.equal(other.status, 200);
  assert.deepEqual(other.json, { loop: null, syncCron: null });
});

test("PRM-741: GET /v1/loops/:id/ingestion on alice's loop answers 403 forbidden to mallory, answers 403 feature_disabled to alice while inbox_loops is off for her, and lists alice's one webhook source to her while it is on", async () => {
  const path = `/v1/loops/${(await loopOf("alice")).id}/ingestion`;
  const made = await call("alice", "POST", path, { kind: "webhook" });
  assert.equal(made.status, 201, made.text);
  const refused = await call("mallory", "GET", path);
  assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"]);
  await inboxLoops("alice", false);
  try {
    const off = await call("alice", "GET", path);
    assert.deepEqual([off.status, off.json.error], [403, "feature_disabled"]);
  } finally {
    await inboxLoops("alice", true);
  }
  const listed = await call("alice", "GET", path);
  assert.equal(listed.status, 200);
  assert.deepEqual(
    listed.json.sources.map((source: Json) => [source.id, source.kind]),
    [[made.json.source.id, "webhook"]],
  );
});

test("PRM-852: GET /v1/sessions/:id/swarm, source-signed with a portal identity, answers 200 to alice while the conversation lets her see it, and 403 session access denied to alice once the conversation's viewer check refuses her", async () => {
  const session = await built.sessions.getOrCreateByThread(
    `web:bob:${randomUUID()}`,
    "dm",
    personalScope("bob"),
    undefined,
    "web",
  );
  await built.sessions.addParticipant(session.id, "bob");
  await built.app.addSessionParticipants(testTenant, session.id, "bob", ["alice"], ["alice"]);
  const room = scopeId("group", session.threadRef);
  const actor = { id: "bob", type: "internal" as const };
  const { run } = await built.runs.enqueue({
    sessionId: session.threadRef,
    request: {
      actor,
      conversation: { kind: "group", threadRef: session.threadRef, channelRef: session.threadRef, audience: [actor] },
      origin: { kind: "human" },
      text: "Start workers",
      surface: "web",
      scopeVersion: hashId(["alice", "bob"]),
    },
  });
  const claimed = (await built.runs.claimById(run.id, "swarm-entrance", 60_000))!;
  const spawned = await agent(
    "bob",
    "POST",
    "/v1/swarm",
    { action: "spawn", requestId: "pool", count: 1, text: "Work" },
    {
      scopeId: room,
      audienceScopeId: room,
      sessionId: session.id,
      threadRef: session.threadRef,
      runId: run.id,
      scopeVersion: hashId(["alice", "bob"]),
      runAttempt: claimed.attempts,
      runLeaseToken: claimed.leaseToken,
    },
  );
  assert.equal(spawned.status, 202, spawned.text);
  const read = (person: string) => call(person, "GET", `/v1/sessions/${session.id}/swarm`);
  const seen = await read("alice");
  assert.equal(seen.status, 200, seen.text);
  await built.app.removeSessionParticipant(testTenant, session.id, "bob", "alice");
  const hidden = await read("alice");
  assert.deepEqual([hidden.status, hidden.json.error], [403, "session access denied"]);
});

test("PRM-1026: To mallory, who is not the loop's owner and does not pass as an org admin, the loop routes answer 403: POST /v1/loops/:id/ingestion for alice's loop answers 403 and adds no ingestion source, and POST /v1/loops/:id/triage/preview on josh's loop answers 403 forbidden", async () => {
  const alices = await loopOf("alice");
  const path = `/v1/loops/${alices.id}/ingestion`;
  const refused = await call("mallory", "POST", path, { kind: "webhook" });
  assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"]);
  assert.deepEqual(await built.loopIngress.list(alices.id), []);
  assert.equal((await call("alice", "POST", path, { kind: "webhook" })).status, 201);
  const preview = `/v1/loops/${(await loopOf("josh")).id}/triage/preview`;
  const body = { triage: { prioritize: { enabled: true } } };
  for (const person of ["josh", "mallory"])
    await built.featureFlags.setEnabled("loop_triage", personalScope(person), true, "josh");
  const hidden = await call("mallory", "POST", preview, body);
  assert.deepEqual([hidden.status, hidden.json.error], [403, "forbidden"]);
  const own = await call("josh", "POST", preview, body);
  assert.equal(own.status, 200, own.text);
});

test("PRM-1220: On a deployment that requires a signed portal identity, for apps U1 published, GET /v1/apps/:id/thumbnail answers 404 for an app with no thumbnail, to U2 who holds no share, and to a request whose sec-fetch-dest is document", async () => {
  const bare = await published();
  const carded = await published();
  const path = `/v1/apps/${carded.id}/thumbnail`;
  assert.equal((await call("U1", "POST", path, { thumbnail: "<body>card</body>" })).status, 200);
  const read = (person: string, at: string, dest = "iframe") =>
    call(person, "GET", at, undefined, { "sec-fetch-dest": dest });
  assert.equal((await read("U1", path)).status, 200);
  assert.equal((await read("U1", `/v1/apps/${bare.id}/thumbnail`)).status, 404);
  assert.equal((await read("U2", path)).status, 404);
  assert.equal((await read("U1", path, "document")).status, 404);
});

test("PRM-1221: On a deployment that requires a signed portal identity, GET /v1/apps/:id/thumbnail from U1, who published the app, in a request that is not a top-level document (an iframe one was tried), answers with a body ending in the thumbnail HTML as text/html under a content-security-policy beginning sandbox; default-src 'none'; with at set to the thumbnail's time its cache-control includes immutable, and without at it is no-store", async () => {
  const path = `/v1/apps/${(await published()).id}/thumbnail`;
  const card = "<body><h1>Board</h1></body>";
  const set = await call("U1", "POST", path, { thumbnail: card });
  assert.equal(set.status, 200, set.text);
  const read = (at: string) => call("U1", "GET", at, undefined, { "sec-fetch-dest": "iframe" });
  const pinned = await read(`${path}?at=${set.json.app.thumbnailAt}`);
  assert.equal(pinned.status, 200);
  assert.ok(pinned.text.endsWith(card));
  assert.match(pinned.headers.get("content-type")!, /^text\/html/);
  assert.match(pinned.headers.get("content-security-policy")!, /^sandbox; default-src 'none'/);
  assert.match(pinned.headers.get("cache-control")!, /immutable/);
  assert.equal((await read(path)).headers.get("cache-control"), "no-store");
});

test("PRM-1252: On a deployment with Gmail push configured, POST /v1/loop-ingress/gmail answers 401 to a push with no authorization, and to a verified notification for an address no Gmail source watches it answers 202 and records no delivery", async () => {
  for (const person of ["alice", "josh"]) {
    await built.connectorTokens.setConnectorToken("gmail.googleapis.com", person, { accessToken: person }, "personal");
    const loop = await loopOf(person);
    const made = await call(person, "POST", `/v1/loops/${loop.id}/ingestion`, { kind: "gmail" });
    assert.equal(made.status, 201, made.text);
  }
  const token = await new SignJWT({ email: PUSH_ACCOUNT, email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: "google" })
    .setIssuer("https://accounts.google.com")
    .setAudience(PUSH_AUDIENCE)
    .setExpirationTime("5m")
    .sign(googleKey.privateKey);
  const push = (emailAddress: string, authorization?: string) =>
    send(
      "POST",
      "/v1/loop-ingress/gmail",
      authorization ? { authorization } : {},
      JSON.stringify({
        message: { data: Buffer.from(JSON.stringify({ emailAddress, historyId: "120" })).toString("base64") },
      }),
    );
  const db = new pg.Client({ connectionString: config.databaseUrl });
  await db.connect();
  try {
    const deliveries = async () => (await db.query("SELECT 1 FROM loop_ingress_deliveries")).rowCount;
    assert.equal((await push("alice@example.com")).status, 401);
    assert.equal((await push("other@example.com", `Bearer ${token}`)).status, 202);
    assert.equal(await deliveries(), 0);
    assert.equal((await push("alice@example.com", `Bearer ${token}`)).status, 202);
    assert.equal(await deliveries(), 1);
  } finally {
    await db.end();
  }
});

async function invite(path: string, body: Json) {
  const sent = mails.length;
  const answer = await call("admin-alice", "POST", path, body);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.json.emailSent, true, answer.text);
  assert.equal(mails.length, sent + 1);
  return { json: answer.json, mail: mails[sent]! };
}

const passkeySignIn = (mail: { text: string }) => {
  assert.ok(mail.text.includes(`${PORTAL}/auth/login`), mail.text);
  assert.doesNotMatch(mail.text, /auth\/invite#token=/);
};

test("PRM-1324: In a deployment with an identity provider invite endpoint and an invitation mailer, when an org admin invites new@corp.example through POST /v1/admin/users/invite, core hands the identity provider that address and <portal>/auth/login, and the mail carries the registration URL the identity provider returned as a link to create a passkey instead of a magic link (auth/invite#token=); the mail to an outside person invited through POST /v1/admin/external-users also carries the returned registration URL", async () => {
  const asked = idpAsked.length;
  const team = await invite("/v1/admin/users/invite", { email: "new@corp.example" });
  assert.deepEqual(idpAsked.slice(asked), [{ email: "new@corp.example", returnTo: `${PORTAL}/auth/login` }]);
  assert.ok(team.mail.text.includes("https://idp.example.test/invite?t=new@corp.example"), team.mail.text);
  assert.match(team.mail.text, /create a passkey/);
  assert.match(team.mail.html, />Create a passkey<\/a>/);
  assert.doesNotMatch(team.mail.text, /auth\/invite#token=/);
  const outside = await invite("/v1/admin/external-users", {
    email: "pat@partner.example",
    expiresAt: Date.now() + 86_400_000,
  });
  assert.ok(outside.mail.text.includes("https://idp.example.test/invite?t=pat@partner.example"), outside.mail.text);
});

test("PRM-1325: In a deployment with an identity provider invite endpoint and an invitation mailer, POST /v1/admin/users/invite by an org admin sends a mail carrying <portal>/auth/login instead of a magic link (auth/invite#token=) both to an address for which the identity provider returns no registration URL and to one for which the identity provider fails, and when it fails the answer's registrationLinkProblem carries the identity provider's failure", async () => {
  const known = await invite("/v1/admin/users/invite", { email: "known@corp.example" });
  passkeySignIn(known.mail);
  assert.equal(known.json.registrationLinkProblem, undefined);
  const late = await invite("/v1/admin/users/invite", { email: "late@corp.example" });
  passkeySignIn(late.mail);
  assert.match(late.json.registrationLinkProblem, /HTTP 403/);
});
