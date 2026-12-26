import "./support/auto-fake-sprites.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import type { ServerDeps } from "../src/api/deps.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import type { CapabilityClaims } from "../src/auth/capability-token.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";
import type { SessionStateEvent } from "../src/runs/session-state-bus.ts";
import { scopeId, type TurnRequest } from "../src/types.ts";
import { type Core } from "../src/wiring.ts";
import { composioUserId } from "../src/api/routes/composio.ts";
import { orgId } from "../src/config.ts";
import type { DirectFileUploads } from "../src/files/direct-file-upload.ts";
import type { FileUpload } from "../src/files/file-upload-store.ts";
import { buildApp, stopAtEnd } from "./support/build-app.ts";
import { TEST_CAPABILITY_SECRET, testConfig } from "./support/test-config.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { testTenant } from "./support/test-tenant.ts";
import { liveRun, liveRunBinding } from "./support/live-run.ts";

const SECRET = "person-route-refusals-secret-0123456789";

interface Answer {
  status: number;
  json: any;
}

async function harness(t: TestContext, extra: Partial<ServerDeps> | ((built: Core) => Partial<ServerDeps>) = {}) {
  const config = testConfig({ signingSecret: SECRET });
  const built = stopAtEnd(buildApp(config));
  const server = createServer(built.app, {
    ...built,
    ...browserSessionDeps,
    ...(typeof extra === "function" ? extra(built) : extra),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let nonce = 0;
  const answer = async (res: Response): Promise<Answer> => {
    const text = await res.text();
    return {
      status: res.status,
      json: res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text,
    };
  };
  const send = async (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    answer(
      await fetch(`${base}${path}`, {
        method,
        headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const person = async (who: string, method: string, rawPath: string, body?: unknown) => {
    const path = `${rawPath}${rawPath.includes("?") ? "&" : "?"}_n=${nonce++}`;
    const raw = body === undefined ? "" : JSON.stringify(body);
    const identity = await mintSignedPayload({ p: who, exp: Date.now() + 60_000 }, SECRET);
    return send(
      method,
      path,
      { ...signedRequestHeaders(SECRET, method, path, raw), "x-portal-identity": identity },
      body,
    );
  };
  const browser = (who: string, method: string, path: string, body?: unknown) =>
    send(method, path, { cookie: browserSessionCookie(who), origin: browserSessionDeps.portalUrl }, body);
  const agent = async (
    claims: Partial<CapabilityClaims> & { actorId: string },
    method: string,
    path: string,
    body?: unknown,
  ) =>
    send(
      method,
      path,
      {
        "x-agent-capability": await mintCapabilityToken(
          {
            scopeId: scopeId("personal", claims.actorId),
            aud: CONTROL_PLANE_AUD,
            exp: Date.now() + CAPABILITY_TTL_MS,
            personAuthority: true,
            ...claims,
          },
          TEST_CAPABILITY_SECRET,
        ),
      },
      body,
    );
  const audits = async (action: string) =>
    (await built.auditLog.events(testTenant))
      .filter((e) => e.action === action)
      .map((e) => [e.principalId, e.resource]);
  return { built, person, browser, agent, audits };
}

const dm = (externalId: string, threadRef: string, surface = "test"): TurnRequest => ({
  surface,
  actor: { externalId },
  conversation: { kind: "dm", threadRef },
  text: "hello",
});

const CAPABILITY_REQUIRED = { error: "capability_required", message: "this endpoint is for the agent self-API" };

test("a person without the agent's token cannot pin into a conversation, and nothing is pinned", async (t) => {
  const h = await harness(t);
  await h.built.app.turn(dm("alice", "web:alice:pins"));
  const alice = { actorId: "alice", threadRef: "web:alice:pins" };
  assert.deepEqual(await h.person("alice", "POST", "/v1/pins", { text: "launch is Sept 4" }), {
    status: 401,
    json: CAPABILITY_REQUIRED,
  });
  assert.deepEqual((await h.agent(alice, "GET", "/v1/pins")).json, { pins: [] });
  assert.deepEqual(await h.audits("conversation.pin"), []);
  const pinned = await h.agent(alice, "POST", "/v1/pins", { text: "launch is Sept 4" });
  assert.equal(pinned.status, 200);
  assert.deepEqual(
    (await h.agent(alice, "GET", "/v1/pins")).json.pins.map((p: { text: string }) => p.text),
    ["launch is Sept 4"],
  );
  assert.deepEqual(await h.audits("conversation.pin"), [["alice", pinned.json.pin.id]]);
});

test("a person without the agent's token cannot unpin, and the pin stays", async (t) => {
  const h = await harness(t);
  await h.built.app.turn(dm("alice", "web:alice:unpin"));
  const alice = { actorId: "alice", threadRef: "web:alice:unpin" };
  const pin = (await h.agent(alice, "POST", "/v1/pins", { text: "keep me" })).json.pin;
  assert.deepEqual(await h.person("alice", "DELETE", `/v1/pins/${pin.id}`), { status: 401, json: CAPABILITY_REQUIRED });
  assert.deepEqual(
    (await h.agent(alice, "GET", "/v1/pins")).json.pins.map((p: { id: string }) => p.id),
    [pin.id],
  );
  assert.deepEqual(await h.audits("conversation.unpin"), []);
  assert.deepEqual(await h.agent(alice, "DELETE", `/v1/pins/${pin.id}`), { status: 200, json: { ok: true } });
  assert.deepEqual((await h.agent(alice, "GET", "/v1/pins")).json, { pins: [] });
  assert.deepEqual(await h.audits("conversation.unpin"), [["alice", pin.id]]);
});

test("a conversation keeps its title when a person without the agent's token or an outsider's agent renames it", async (t) => {
  const h = await harness(t);
  const id = (await h.built.app.turn(dm("alice", "web:alice:title"))).sessionId!;
  const alice = { actorId: "alice", internalAudience: true, audienceScopeId: scopeId("personal", "alice") };
  const title = async () => (await h.agent(alice, "GET", `/v1/conversations/${id}`)).json.session.title;
  const before = await title();
  assert.deepEqual(await h.person("alice", "POST", `/v1/conversations/${id}`, { title: "Renamed" }), {
    status: 401,
    json: CAPABILITY_REQUIRED,
  });
  assert.deepEqual(await h.agent({ actorId: "bob" }, "POST", `/v1/conversations/${id}`, { title: "Renamed" }), {
    status: 404,
    json: { error: "not_found", message: "not a conversation you can see" },
  });
  assert.equal(await title(), before);
  const renamed = await h.agent(alice, "POST", `/v1/conversations/${id}`, { title: "Renamed" });
  assert.equal(renamed.status, 200);
  assert.equal(await title(), "Renamed");
});

test("a person without the agent's token cannot add a Slack emoji, and no upload is attempted", async (t) => {
  const h = await harness(t, { browserSessionStore: { get: async () => null } as never });
  const body = { name: "partyparrot", image: Buffer.from("GIF89a").toString("base64") };
  assert.deepEqual(await h.person("alice", "POST", "/v1/emoji", body), {
    status: 401,
    json: { error: "unauthorized", message: "agent capability token required" },
  });
  assert.deepEqual(await h.audits("emoji_upload"), []);
  const tried = await h.agent({ actorId: "alice" }, "POST", "/v1/emoji", body);
  assert.equal(tried.status, 422);
  assert.equal(tried.json.ok, false);
  assert.deepEqual(await h.audits("emoji_upload"), [["alice", "partyparrot"]]);
});

async function canvasHarness(t: TestContext) {
  const thread = "web:alice:canvas";
  const runs = new Map([["run-live", { ...liveRun("alice", thread), id: "run-live" }]]);
  const h = await harness(t, { runs: { get: async (id: string) => runs.get(id) ?? null } as never });
  const sessionId = (await h.built.app.turn(dm("alice", thread, "web"))).sessionId!;
  await h.built.featureFlags.setEnabled("ui_canvas", scopeId("personal", "alice"), true, "test");
  const live = {
    ...liveRunBinding("alice"),
    actorId: "alice",
    surface: "web",
    runId: "run-live",
    threadRef: thread,
    internalAudience: true,
    audienceScopeId: scopeId("personal", "alice"),
  };
  const unauthorized = { ...live, personAuthority: false };
  const events: SessionStateEvent[] = [];
  const probe = `${thread}:listening`;
  await new Promise<void>((listening) => {
    const ping = setInterval(
      () => h.built.sessionStateBus.emit({ threadRef: probe, state: "idle", at: Date.now() }),
      20,
    );
    h.built.sessionStateBus.subscribe((event) => {
      if (event.threadRef === probe) {
        clearInterval(ping);
        listening();
      } else if (event.state === "ui") events.push(event);
    });
  });
  const canvas = async () => (await h.agent(live, "GET", "/v1/ui/canvas")).json.canvas;
  return { ...h, sessionId, thread, live, unauthorized, events, canvas };
}

const NOT_WEB_TURN = {
  error: "not_web_turn",
  message: "Only available on a web UI turn.",
};

test("a person's own canvas is not read through the agent route by the person or a run without her authority", async (t) => {
  const h = await canvasHarness(t);
  assert.equal((await h.agent(h.live, "POST", "/v1/ui/canvas", { html: "<p>mine</p>" })).status, 200);
  assert.deepEqual(await h.person("alice", "GET", "/v1/ui/canvas"), { status: 401, json: CAPABILITY_REQUIRED });
  assert.deepEqual(await h.agent(h.unauthorized, "GET", "/v1/ui/canvas"), { status: 403, json: NOT_WEB_TURN });
  assert.deepEqual(await h.agent(h.live, "GET", "/v1/ui/canvas"), {
    status: 200,
    json: { canvas: { html: "<p>mine</p>", css: "", js: "", pinned: false, rev: 1 } },
  });
});

test("a person or a run without their authority cannot replace the canvas, and it stays as the live web turn drew it", async (t) => {
  const h = await canvasHarness(t);
  assert.equal((await h.agent(h.live, "POST", "/v1/ui/canvas", { html: "<p>mine</p>" })).status, 200);
  const drawn = await h.canvas();
  for (let i = 0; i < 200 && h.events.length !== 1; i++) await new Promise((r) => setTimeout(r, 20));
  const signals = h.events.length;
  assert.equal(signals, 1);
  assert.deepEqual(await h.person("alice", "POST", "/v1/ui/canvas", { html: "<p>forged</p>" }), {
    status: 401,
    json: CAPABILITY_REQUIRED,
  });
  assert.deepEqual(await h.agent(h.unauthorized, "POST", "/v1/ui/canvas", { html: "<p>forged</p>" }), {
    status: 403,
    json: NOT_WEB_TURN,
  });
  assert.deepEqual(await h.canvas(), drawn);
  assert.equal(h.events.length, signals);
  assert.deepEqual(await h.audits("ui.canvas.write"), [["alice", `session:${h.sessionId}`]]);
  const replaced = await h.agent(h.live, "POST", "/v1/ui/canvas", { html: "<p>next</p>" });
  assert.equal(replaced.status, 200);
  assert.deepEqual([(await h.canvas()).html, (await h.canvas()).rev], ["<p>next</p>", 2]);
  for (let i = 0; i < 200 && h.events.length <= signals; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.events.length, signals + 1);
  const signal = h.events.at(-1)!;
  assert.deepEqual([signal.participants, signal.threadRef, signal.ui], [["alice"], h.thread, { kind: "canvas" }]);
});

test("a person or a run without their authority cannot dismiss the canvas, and it stays on the person's screen", async (t) => {
  const h = await canvasHarness(t);
  assert.equal((await h.agent(h.live, "POST", "/v1/ui/canvas", { html: "<p>mine</p>" })).status, 200);
  const drawn = await h.canvas();
  assert.deepEqual(await h.person("alice", "DELETE", "/v1/ui/canvas"), { status: 401, json: CAPABILITY_REQUIRED });
  assert.deepEqual(await h.agent(h.unauthorized, "DELETE", "/v1/ui/canvas"), { status: 403, json: NOT_WEB_TURN });
  assert.deepEqual(await h.canvas(), drawn);
  assert.deepEqual(await h.audits("ui.canvas.dismiss"), []);
  assert.deepEqual(await h.agent(h.live, "DELETE", "/v1/ui/canvas"), { status: 200, json: { canvas: null } });
  assert.equal(await h.canvas(), null);
  assert.deepEqual(await h.audits("ui.canvas.dismiss"), [["alice", `session:${h.sessionId}`]]);
});

test("a person or a run without their authority cannot ask the browser to show its screen, and no request reaches it", async (t) => {
  const h = await canvasHarness(t);
  assert.deepEqual(await h.person("alice", "POST", "/v1/ui/observe", {}), { status: 401, json: CAPABILITY_REQUIRED });
  assert.deepEqual(await h.agent(h.unauthorized, "POST", "/v1/ui/observe", {}), { status: 403, json: NOT_WEB_TURN });
  assert.equal(h.events.length, 0);
  const pending = h.agent(h.live, "POST", "/v1/ui/observe", { selector: "main" });
  let asked: SessionStateEvent | undefined;
  for (let i = 0; i < 200 && !asked; i++) {
    asked = h.events.find((e) => e.ui?.kind === "observe");
    if (!asked) await new Promise((r) => setTimeout(r, 20));
  }
  assert.ok(asked?.ui?.kind === "observe");
  assert.equal(h.events.length, 1);
  assert.deepEqual(asked.participants, ["alice"]);
  const answered = await h.person("alice", "POST", `/v1/ui/observe/${asked.ui.callId}/result`, {
    principalId: "alice",
    snapshot: { html: "<main/>" },
  });
  assert.equal(answered.status, 200);
  const result = await pending;
  assert.equal(result.status, 200);
  assert.deepEqual(result.json.snapshot, { html: "<main/>" });
});

test("the Composio identity answers only the signed-in person's own ids and refuses a person no longer active", async (t) => {
  const h = await harness(t);
  await h.built.identity.deactivate("dave");
  assert.deepEqual(await h.person("dave", "GET", "/v1/composio/identity"), {
    status: 403,
    json: {
      error: "forbidden",
      message: "You don't have permission to do this. Ask an administrator if you need access.",
    },
  });
  const own = composioUserId(orgId(), "alice");
  assert.deepEqual(await h.person("alice", "GET", "/v1/composio/identity?principalId=bob"), {
    status: 200,
    json: { userId: own, userIds: [own] },
  });
});

test("listing Composio tools refuses a person with no Composio key of their own and never uses another person's key", async (t) => {
  const calls: Array<{ url: string; key: string | undefined }> = [];
  const h = await harness(t, {
    composioFetch: (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), key: (init?.headers as Record<string, string> | undefined)?.["x-api-key"] });
      return Response.json({ items: [{ slug: "GMAIL_SEND", name: "Send", toolkit: { slug: "gmail" } }] });
    }) as typeof fetch,
  });
  await h.built.keychain!.save({
    ownerId: "alice",
    service: "composio",
    envKey: "COMPOSIO_API_KEY",
    secret: "alice-key",
  });
  assert.deepEqual(await h.person("bob", "GET", "/v1/composio/tools?toolkit=gmail"), {
    status: 403,
    json: {
      error: "composio_unavailable",
      message: "App connections aren’t available for your account yet. Ask your administrator to enable them.",
    },
  });
  assert.equal(calls.length, 0);
  const listed = await h.person("alice", "GET", "/v1/composio/tools?toolkit=gmail");
  assert.equal(listed.status, 200);
  assert.deepEqual(
    listed.json.items.map((i: { slug: string }) => i.slug),
    ["GMAIL_SEND"],
  );
  assert.deepEqual(
    calls.map((c) => c.key),
    ["alice-key"],
  );
});

const ADMIN_REQUIRED = { error: "forbidden", message: "admin grant required for this scope" };

test("the shadow deliveries refuse a member who is not an org admin, and the refusal reads nothing", async (t) => {
  const h = await harness(t);
  const path = `/v1/admin/deliveries/shadow?scope=${encodeURIComponent(scopeId("org", orgId()))}`;
  assert.deepEqual(await h.person("carol", "GET", path), { status: 403, json: ADMIN_REQUIRED });
  assert.deepEqual(await h.audits("deliveries.shadow.read"), []);
  assert.equal((await h.person("admin-alice", "GET", path)).status, 200);
  assert.deepEqual(await h.audits("deliveries.shadow.read"), [["admin-alice", "deliveries/shadow"]]);
});

test("a member who is not an org admin cannot revoke an external user from the browser, and the user stays active", async (t) => {
  const h = await harness(t, (built) => ({
    portalIdentitySecret: SECRET,
    replayDedupe: { durable: true, claim: built.replayDedupe!.claim.bind(built.replayDedupe!) },
  }));
  const email = "pat@partner.example";
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  assert.equal((await h.browser("admin-alice", "POST", "/v1/admin/external-users", { email, expiresAt })).status, 200);
  const member = async () => {
    await h.built.identity.refresh(true);
    return h.built.identity.externalMember(email);
  };
  const invited = await member();
  assert.deepEqual(await h.browser("carol", "DELETE", `/v1/admin/external-users/${encodeURIComponent(email)}`), {
    status: 403,
    json: ADMIN_REQUIRED,
  });
  assert.deepEqual(await member(), invited);
  assert.equal(h.built.identity.classify(email).type, "internal");
  assert.deepEqual(await h.audits("external_user.revoke"), []);
  const revoked = await h.browser("admin-alice", "DELETE", `/v1/admin/external-users/${encodeURIComponent(email)}`);
  assert.equal(revoked.status, 200);
  assert.notDeepEqual(await member(), invited);
  assert.equal(h.built.identity.classify(email).type, "guest");
  assert.deepEqual(await h.audits("external_user.revoke"), [["admin-alice", email]]);
});

function fakeUploads(owner: string) {
  const signed: string[] = [];
  const upload: FileUpload = {
    id: "a".repeat(32),
    actorId: owner,
    scopeId: scopeId("personal", owner),
    name: "private.txt",
    mimetype: "text/plain",
    sizeBytes: 1,
    partSize: 64 * 1024 * 1024,
    checksums: [],
    uploadId: "private-upload",
    state: "pending",
    expiresAt: Date.now() + 60_000,
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
  };
  const uploads = {
    async get(id: string) {
      return id === upload.id ? upload : null;
    },
    async list(actorId: string) {
      return actorId === owner ? [upload] : [];
    },
    async sign(_tenant: unknown, id: string, part: number) {
      signed.push(`${id}/${part}`);
      return { url: "https://uploads.example/part", headers: {}, expiresAt: 1 };
    },
  } as unknown as DirectFileUploads;
  return { upload, uploads, signed };
}

test("the upload client is handed to any signed-in person and refused to a person no longer active", async (t) => {
  const h = await harness(t, { fileUploads: fakeUploads("alice").uploads });
  await h.built.identity.deactivate("dave");
  assert.deepEqual(await h.person("dave", "GET", "/v1/files/upload-client?viewer=dave"), {
    status: 401,
    json: { error: "actor_required", message: "We couldn't tell who sent this request. Sign in again and retry." },
  });
  const client = await h.person("bob", "GET", "/v1/files/upload-client?viewer=bob");
  assert.equal(client.status, 200);
  assert.match(client.json, /def main\(\):/);
});

test("a person who did not start an upload gets not found for its part URL, and nothing is signed", async (t) => {
  const f = fakeUploads("alice");
  const h = await harness(t, { fileUploads: f.uploads });
  assert.deepEqual(await h.person("bob", "POST", `/v1/files/uploads/${f.upload.id}/parts/1`, { principalId: "bob" }), {
    status: 404,
    json: { error: "not_found", message: "Not found, or you don't have access to it." },
  });
  assert.deepEqual(f.signed, []);
  assert.deepEqual(
    await h.person("alice", "POST", `/v1/files/uploads/${f.upload.id}/parts/1`, { principalId: "alice" }),
    { status: 200, json: { url: "https://uploads.example/part", headers: {}, expiresAt: 1 } },
  );
  assert.deepEqual(f.signed, [`${f.upload.id}/1`]);
});

test("the keychain overview in the browser shows each person only their own entries", async (t) => {
  const h = await harness(t);
  const saved = await h.built.keychain!.save({
    ownerId: "alice",
    service: "stripe",
    envKey: "STRIPE_KEY",
    secret: "sk_alice",
  });
  const bob = await h.browser("bob", "GET", "/v1/keychain/overview");
  assert.equal(bob.status, 200);
  assert.deepEqual([bob.json.credentials, bob.json.grants, bob.json.asks], [[], [], []]);
  assert.deepEqual(await h.browser("bob", "GET", "/v1/keychain/overview?principalId=alice"), {
    status: 403,
    json: { error: "forbidden", message: "portal identity does not match the requested actor" },
  });
  const alice = await h.browser("alice", "GET", "/v1/keychain/overview");
  assert.equal(alice.status, 200);
  assert.deepEqual(
    alice.json.credentials.map((c: { id: string; service: string }) => [c.id, c.service]),
    [[saved.id, "stripe"]],
  );
  assert.doesNotMatch(JSON.stringify(alice.json), /sk_alice/);
});

test("a person who may not administer a loop cannot fire it from the browser, and it does not fire", async (t) => {
  const fired: string[] = [];
  const h = await harness(t, (built) => ({
    loops: { ...built.loops, fire: { fire: async (id: string) => void fired.push(id) } as never },
  }));
  for (const who of ["alice", "bob"])
    await h.built.featureFlags.setEnabled("inbox_loops", scopeId("personal", who), true, "test");
  const created = await h.browser("alice", "POST", "/v1/loops", {
    name: "Sentry triage",
    playbook: "triage the issues",
    successCondition: "a fix PR is linked",
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.loop.id as string;
  assert.deepEqual(await h.browser("bob", "POST", `/v1/loops/${id}/fire`), {
    status: 403,
    json: { error: "forbidden", message: "you may not administer this loop" },
  });
  assert.deepEqual(fired, []);
  assert.deepEqual(await h.audits("loop_fire"), []);
  const ok = await h.browser("alice", "POST", `/v1/loops/${id}/fire`);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ok, true);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fired, [id]);
  assert.deepEqual(await h.audits("loop_fire"), [["alice", id]]);
});

test("a member who is not an org admin cannot unlink a sign-in from the browser, and the link stays", async (t) => {
  const h = await harness(t);
  const alias = "oidc:1111111111111111111111111111111111111111111111111111111111111111:am9yZGFu";
  await h.built.principalLinks.link({
    principalId: alias,
    canonicalId: "jordan@acme.test",
    evidence: "SSO email jordan@acme.test matched the directory email",
    linkedBy: "admin-alice",
  });
  const links = async () => (await h.built.principalLinks.list()).map((l) => [l.principalId, l.canonicalId]);
  const before = await links();
  assert.equal(before.length, 1);
  assert.deepEqual(await h.browser("carol", "DELETE", `/v1/admin/principal-links/${encodeURIComponent(alias)}`), {
    status: 403,
    json: ADMIN_REQUIRED,
  });
  assert.deepEqual(await links(), before);
  assert.deepEqual(await h.audits("principal_link.delete"), []);
  const removed = await h.browser("admin-alice", "DELETE", `/v1/admin/principal-links/${encodeURIComponent(alias)}`);
  assert.equal(removed.status, 200);
  assert.deepEqual(await links(), []);
  assert.equal((await h.audits("principal_link.delete")).length, 1);
});

test("a person without the agent's token cannot share a cron, and no copy reaches the recipient", async (t) => {
  const h = await harness(t);
  const alice = { actorId: "alice", internalAudience: true, audienceScopeId: scopeId("personal", "alice") };
  const bob = { actorId: "bob", internalAudience: true, audienceScopeId: scopeId("personal", "bob") };
  const created = await h.agent(alice, "POST", "/v1/crons", {
    title: "Weekly digest",
    schedule: { everyMs: 3_600_000 },
    task: "summarize the week",
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.cron.id as string;
  const copies = async () =>
    (await h.built.app.listCronsForViewer("bob")).owned
      .filter((c) => c.sharedFrom === id)
      .map((c) => [c.owner, c.enabled]);
  const share = { type: "cron", id, toScope: scopeId("personal", "bob"), permission: "read" };
  assert.deepEqual(await h.person("alice", "POST", "/v1/share", share), {
    status: 403,
    json: { error: "forbidden", message: "sharing requires an agent capability token" },
  });
  assert.deepEqual(await h.agent(bob, "POST", "/v1/share", share), {
    status: 403,
    json: { error: "forbidden", message: "only someone who manages this cron can share it" },
  });
  assert.deepEqual(await copies(), []);
  const shared = await h.agent(alice, "POST", "/v1/share", share);
  assert.equal(shared.status, 200, JSON.stringify(shared.json));
  assert.deepEqual(await copies(), [["bob", false]]);
});

test("a skill's admin page refuses a member who is not an org admin, and the refusal reads nothing", async (t) => {
  const h = await harness(t);
  const made = await h.built.skills.create({
    scopeId: scopeId("personal", "alice"),
    manifest: {
      name: "summarize",
      description: "sum it up",
      requiredCapabilities: [],
      body: "# Summarize\nDo the thing.",
    },
    createdBy: "alice",
  });
  const path = `/v1/admin/skills/${made.id}?scope=${encodeURIComponent(scopeId("org", orgId()))}`;
  assert.deepEqual(await h.browser("carol", "GET", path), { status: 403, json: ADMIN_REQUIRED });
  assert.deepEqual(await h.audits("skill.read"), []);
  const read = await h.browser("admin-alice", "GET", path);
  assert.equal(read.status, 200);
  assert.equal(read.json.body, "# Summarize\nDo the thing.");
  assert.deepEqual(await h.audits("skill.read"), [["admin-alice", made.id]]);
});

test("the Slack installation page refuses a member who is not an org admin, and the refusal reads nothing", async (t) => {
  const h = await harness(t);
  assert.deepEqual(await h.browser("carol", "GET", "/v1/admin/slack-installation"), {
    status: 403,
    json: ADMIN_REQUIRED,
  });
  assert.deepEqual(await h.audits("slack-installation.read"), []);
  assert.equal((await h.browser("admin-alice", "GET", "/v1/admin/slack-installation")).status, 200);
  assert.deepEqual(await h.audits("slack-installation.read"), [["admin-alice", "slack-installation"]]);
});

test("a member who is not an org admin cannot start the Slack installation, and it does not start", async (t) => {
  const started: unknown[] = [];
  const h = await harness(t, {
    managedSlack: {
      start: async (step: unknown) => {
        started.push(step);
        return { url: "https://slack.com/oauth/v2/authorize?state=x" };
      },
    } as never,
  });
  assert.deepEqual(await h.browser("carol", "POST", "/v1/admin/slack-installation/start", { step: "install" }), {
    status: 403,
    json: ADMIN_REQUIRED,
  });
  assert.deepEqual(started, []);
  assert.deepEqual(await h.audits("slack-installation.managed-start"), []);
  assert.deepEqual(await h.browser("admin-alice", "POST", "/v1/admin/slack-installation/start", { step: "install" }), {
    status: 200,
    json: { url: "https://slack.com/oauth/v2/authorize?state=x" },
  });
  assert.deepEqual(started, ["install"]);
  assert.deepEqual(await h.audits("slack-installation.managed-start"), [["admin-alice", "slack-installation"]]);
});
