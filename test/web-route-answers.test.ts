import "./support/auto-fake-sprites.ts";

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { AUTO_PILOT_REVIEW_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { signRequest } from "../src/auth/source-auth.ts";
import { buildApp } from "../src/wiring.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { stopAtEnd } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { browserImpersonationCookie, browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";

const SECRET = "web-route-answers-signing-secret-0123456789";
const active: string[] = [];
const built = stopAtEnd(buildApp(testConfig({ signingSecret: SECRET })));
const server = createServer(built.app, {
  ...built,
  ...browserSessionDeps,
  signingSecret: SECRET,
  capabilitySecret: SECRET,
  apns: { markWebActive: async (person: string) => void active.push(person) } as never,
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const browser = (cookie: string, method = "GET", body?: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json", cookie, origin: browserSessionDeps.portalUrl },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const capability = async (actorId: string, scope: ScopeId, aud?: string) => ({
  headers: {
    "x-agent-capability": await mintCapabilityToken(
      { actorId, scopeId: scope, exp: Date.now() + 60_000, ...(aud ? { aud } : {}) },
      SECRET,
    ),
  },
});

test("a grant list holds the asker's own grants and those lent to this conversation, and nobody else's", async () => {
  const lend = async (ownerId: string, audienceScopeId: ScopeId) => {
    const saved = await built.keychain!.save({ ownerId, service: "stripe", envKey: "STRIPE_KEY", secret: "sk-hidden" });
    return built.keychain!.createGrant({
      credentialId: saved.id,
      ownerId,
      audienceScopeId,
      purpose: "billing",
      mode: "standing",
    });
  };
  const mine = await lend("alice", scopeId("channel", "C2"));
  const here = await lend("bob", personalScope("alice"));
  const elsewhere = await lend("carol", scopeId("channel", "C3"));
  const response = await fetch(`${base}/v1/keychain/grants`, await capability("alice", personalScope("alice")));
  assert.equal(response.status, 200);
  const text = await response.text();
  const ids = (JSON.parse(text) as { grants: Array<{ id: string }> }).grants.map((grant) => grant.id);
  assert.deepEqual(ids.toSorted(), [mine.id, here.id].toSorted());
  assert.ok(!ids.includes(elsewhere.id));
  assert.ok(!text.includes("sk-hidden"));
});

test("a signed surface event is stored for search, and an unsigned one is refused", async () => {
  const ingest = (events: unknown[], signed = true) => {
    const path = `/v1/surface-cache/ingest?nonce=${randomUUID()}`;
    const body = JSON.stringify({ events });
    const ts = Math.floor(Date.now() / 1000);
    return fetch(`${base}${path}`, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        ...(signed
          ? { "x-timestamp": String(ts), "x-signature": signRequest(SECRET, ts, `POST\n${path}\n${body}`) }
          : {}),
      },
    });
  };
  const event = { container: "C9", ts: "1.0", userId: "U1", text: "quarterly zebra report" };
  assert.equal((await ingest([event], false)).status, 401);
  assert.equal((await ingest([])).status, 400);
  const stored = await ingest([event]);
  assert.equal(stored.status, 200);
  assert.deepEqual(await stored.json(), { ok: true, upserted: 1 });
});

test("using the web marks the signed-in person active, and an impersonating admin marks nobody", async () => {
  const alice = browserSessionCookie("alice");
  assert.equal((await fetch(`${base}/api/push/active`, browser(alice, "POST", {}))).status, 200);
  assert.deepEqual(active, ["alice"]);
  const worn = `${browserSessionCookie("admin-alice")}; ${browserImpersonationCookie("admin-alice", "carol")}`;
  assert.equal((await fetch(`${base}/api/push/active`, browser(worn, "POST", {}))).status, 200);
  assert.deepEqual(active, ["alice"]);
});

test("a conversation's people are listed to its member and hidden from anyone else", async () => {
  const session = await built.sessions.getOrCreateByThread("web:alice:people", "dm", personalScope("alice"));
  await built.sessions.addParticipant(session.id, "alice", "People");
  const people = (user: string) =>
    fetch(`${base}/api/sessions/${session.id}/participants?principalId=${user}`, browser(browserSessionCookie(user)));
  const own = await people("alice");
  assert.equal(own.status, 200);
  const { chat } = (await own.json()) as { chat: { members: { principalId: string }[] } };
  assert.deepEqual(
    chat.members.map((m) => m.principalId),
    ["alice"],
  );
  assert.equal((await people("bob")).status, 404);
});

test("a review answers 200 only when it cleared the change, 409 when it did not and 404 when unknown", async () => {
  const findings = ["a", "b"].map((where) => ({ where, guardrail: "Regex", severity: "high", why: "why", fix: "" }));
  const waivers = findings.map(({ where }) => ({ finding: `${where} Regex (high): why` }));
  const put = (id: string, verdict: string, reviewed = {}) =>
    built.autoPilotReviews!.put(id, {
      verdict,
      findings: [],
      ...reviewed,
      answer: "",
      subject: { kind: "commit", from: "abc" },
    } as never);
  await put("clear", "accept");
  await put("held", "request-changes");
  await put("waived", "request-changes", { findings, waivers });
  await put("half-waived", "request-changes", { findings, waivers: waivers.slice(1) });
  const read = async (id: string, aud?: string) =>
    fetch(`${base}/v1/auto-pilot/reviews/${id}`, aud ? await capability("alice", personalScope("alice"), aud) : {});
  assert.equal((await read("clear")).status, 401);
  const answers = [];
  for (const id of ["clear", "waived", "held", "half-waived", "missing"])
    answers.push((await read(id, AUTO_PILOT_REVIEW_AUD)).status);
  assert.deepEqual(answers, [200, 200, 409, 409, 404]);
});

test("the workspace Slack token is shown, saved and removed only by an org admin", async () => {
  const path = `${base}/api/admin/slack-config-token`;
  const admin = browserSessionCookie("admin-alice");
  const plain = browserSessionCookie("bob");
  for (const method of ["GET", "PUT", "DELETE"])
    assert.equal((await fetch(path, browser(plain, method, method === "PUT" ? {} : undefined))).status, 403, method);
  assert.equal(((await (await fetch(path, browser(admin))).json()) as { configured: boolean }).configured, false);
  const saved = await fetch(path, browser(admin, "PUT", { accessToken: "xoxe.xoxp-secret-part" }));
  assert.equal(saved.status, 200, await saved.clone().text());
  const shown = await (await fetch(path, browser(admin))).text();
  assert.equal((JSON.parse(shown) as { configured: boolean }).configured, true);
  assert.ok(!shown.includes("secret-part"));
  assert.equal((await fetch(path, browser(admin, "PUT", {}))).status, 400);
  assert.equal((await fetch(path, browser(admin, "DELETE"))).status, 200);
  assert.equal(((await (await fetch(path, browser(admin))).json()) as { configured: boolean }).configured, false);
});
