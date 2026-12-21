import "./support/auto-fake-sprites.ts";
import { selectDefaultSandbox } from "./support/default-sandbox.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createInsecureTestServer } from "../src/api/server.ts";
import { type Core } from "../src/wiring.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { defaultOrgPolicy } from "../src/policy/command-policy.ts";
import { configureCommandRules } from "./support/command-rules.ts";
import { personalScope } from "../src/types.ts";

const ADMIN = { "content-type": "application/json", "x-admin-actor": "admin-alice@default-org" };

function start(): { base: string; built: Core; close: () => Promise<void> } {
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "policy-route-")) }));
  const server = createInsecureTestServer(built.app, testCore(built));
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { base, built, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const putPolicy = (base: string, b: unknown) =>
  fetch(`${base}/v1/admin/scopes/org:default-org/command-policy`, {
    method: "PUT",
    headers: ADMIN,
    body: JSON.stringify(b),
  });

const postTurn = (base: string, b: unknown) =>
  fetch(`${base}/v1/turns`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(b),
  });

test("a pending approval survives a surface restart: GET /v1/approvals/:id returns a replayable request", async () => {
  const srv = start();
  try {
    await configureCommandRules(srv.built.config);
    await selectDefaultSandbox(srv.built, "U1", personalScope("U1"));
    const command = "git push --force origin main";
    const turn = {
      surface: "slack",
      actor: { externalId: "U1", displayName: "Alice" },
      conversation: { kind: "dm", threadRef: "dm:U1:t-approval-recovery" },
      text: `!run ${command}`,
    };
    const first = await postTurn(srv.base, turn);
    const firstBody = (await first.json()) as {
      status: string;
      pendingApprovals?: { requestId: string; command: string }[];
    };
    assert.equal(firstBody.status, "pending_approval");
    const requestId = firstBody.pendingApprovals?.[0]?.requestId;
    assert.ok(requestId);

    const pendingByThread = await fetch(
      `${srv.base}/v1/approvals/pending?threadRef=${encodeURIComponent(turn.conversation.threadRef)}`,
    );
    assert.equal(pendingByThread.status, 200);
    const pendingBody = (await pendingByThread.json()) as {
      pending?: { status?: string; pendingApprovals?: { requestId?: string }[] } | null;
    };
    assert.equal(pendingBody.pending?.status, "pending_approval");
    assert.equal(pendingBody.pending?.pendingApprovals?.[0]?.requestId, requestId);

    const fetched = await fetch(`${srv.base}/v1/approvals/${requestId}`);
    assert.equal(fetched.status, 200);
    const record = (await fetched.json()) as {
      requestId: string;
      command: string;
      reason?: string;
      request?: {
        actor: { externalId: string };
        conversation: { threadRef: string };
        text: string;
        approval?: unknown;
      };
    };
    assert.equal(record.requestId, requestId);
    assert.equal(record.command, command);
    assert.ok(record.reason);
    assert.equal(record.request?.actor.externalId, "U1");
    assert.equal(record.request?.conversation.threadRef, "dm:U1:t-approval-recovery");
    assert.equal(record.request?.text, `!run ${command}`);
    assert.equal(record.request?.approval, undefined);

    const approved = await postTurn(srv.base, { ...record.request, approval: { requestId, approved: true } });
    const approvedBody = (await approved.json()) as { status: string };
    assert.equal(approvedBody.status, "ok");

    const gone = await fetch(`${srv.base}/v1/approvals/${requestId}`);
    assert.equal(gone.status, 404);
    const pendingGone = await fetch(
      `${srv.base}/v1/approvals/pending?threadRef=${encodeURIComponent(turn.conversation.threadRef)}`,
    );
    assert.equal(((await pendingGone.json()) as { pending?: unknown }).pending, null);
  } finally {
    await srv.close();
  }
});

test("a subagent approval already carded to the person's home DM is listed there once", async () => {
  const srv = start();
  try {
    const { sessions, approvals } = srv.built;
    const home = await sessions.getOrCreateByThread("web:U2:direct", "dm", personalScope("U2"));
    const child = await sessions.getOrCreateByThread("agent:main:subagent:homed", "dm", personalScope("U2"));
    await sessions.setParentSession(child.id, home.id);
    for (const { id } of [home, child]) await sessions.addParticipant(id, "U2");
    const request = {
      surface: "monitor",
      actor: { externalId: "U2" },
      conversation: { kind: "dm" as const, threadRef: home.threadRef },
      text: "deploy",
    };
    await approvals.put("homed", { sessionId: child.id, command: "deploy", cardTo: "U2", createdAt: 1, request });
    const listed = await fetch(`${srv.base}/v1/sessions/${home.id}/approvals?viewer=U2`);
    const body = (await listed.json()) as { approvals: { requestId: string; subagent?: string }[] };
    assert.deepEqual(
      body.approvals.map((a) => [a.requestId, a.subagent ?? null]),
      [["homed", null]],
    );
  } finally {
    await srv.close();
  }
});

test("GET /v1/sessions/:id/approvals lists the commands the session is still paused on", async () => {
  const srv = start();
  try {
    await configureCommandRules(srv.built.config);
    const command = "git push --force origin main";
    const turn = {
      surface: "slack",
      actor: { externalId: "U2", displayName: "Bob" },
      conversation: { kind: "dm", threadRef: "dm:U2:t-approvals-list" },
      text: `!run ${command}`,
    };
    const first = await postTurn(srv.base, turn);
    const firstBody = (await first.json()) as {
      status: string;
      sessionId: string;
      pendingApprovals?: { requestId: string }[];
    };
    assert.equal(firstBody.status, "pending_approval");
    const requestId = firstBody.pendingApprovals?.[0]?.requestId;
    assert.ok(requestId);

    const listed = await fetch(
      `${srv.base}/v1/sessions/${encodeURIComponent(firstBody.sessionId)}/approvals?viewer=U2`,
    );
    assert.equal(listed.status, 200);
    const body = (await listed.json()) as { approvals: { requestId: string; command: string; reason: string }[] };
    assert.equal(body.approvals.length, 1);
    assert.equal(body.approvals[0]?.requestId, requestId);
    assert.equal(body.approvals[0]?.command, command);
    assert.ok(body.approvals[0]?.reason);

    const otherViewer = await fetch(
      `${srv.base}/v1/sessions/${encodeURIComponent(firstBody.sessionId)}/approvals?viewer=U999`,
    );
    assert.equal(otherViewer.status, 200);
    assert.deepEqual(((await otherViewer.json()) as { approvals: unknown[] }).approvals, []);

    const noViewer = await fetch(`${srv.base}/v1/sessions/${encodeURIComponent(firstBody.sessionId)}/approvals`);
    assert.equal(noViewer.status, 400);

    const empty = await fetch(`${srv.base}/v1/sessions/some-other-session/approvals?viewer=U2`);
    assert.equal(empty.status, 200);
    assert.deepEqual(((await empty.json()) as { approvals: unknown[] }).approvals, []);
  } finally {
    await srv.close();
  }
});

test("admin command-policy write validates the body and rejects invalid regexes", async () => {
  const srv = start();
  try {
    const ok = await putPolicy(srv.base, {
      mode: "denylist",
      rules: [...defaultOrgPolicy().rules, { pattern: "^curl\\b", decision: "require_approval", reason: "network" }],
    });
    assert.equal(ok.status, 200);

    const badRegex = await putPolicy(srv.base, {
      mode: "denylist",
      rules: [{ pattern: "(", decision: "deny" }],
    });
    assert.equal(badRegex.status, 400);
    const body = (await badRegex.json()) as { message: string };
    assert.match(body.message, /not a valid regex/);

    const badMode = await putPolicy(srv.base, { mode: "blocklist", rules: [] });
    assert.equal(badMode.status, 400);

    const badShape = await putPolicy(srv.base, { mode: "denylist" });
    assert.equal(badShape.status, 400);
  } finally {
    await srv.close();
  }
});

test("the org policy write refuses a policy that stops gating what the floor gates", async () => {
  const srv = start();
  try {
    const r = await putPolicy(srv.base, {
      mode: "denylist",
      rules: [
        { pattern: "\\bgit\\s+push\\b", decision: "require_approval", reason: "review before pushing" },
        { pattern: "\\bgh\\s+pr\\s+create\\b", decision: "require_approval", reason: "review before opening" },
      ],
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { message: string };
    assert.match(body.message, /rm -rf/);
    assert.match(body.message, /mkfs/);
    assert.match(body.message, /allow instead of/);
  } finally {
    await srv.close();
  }
});

test("the org policy write refuses a broad allow placed ahead of the floor", async () => {
  const srv = start();
  try {
    const r = await putPolicy(srv.base, {
      mode: "denylist",
      rules: [{ pattern: "\\brm\\b", decision: "allow" }, ...defaultOrgPolicy().rules],
    });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { message: string }).message, /rm -rf/);
  } finally {
    await srv.close();
  }
});

test("the org policy write accepts rules that tighten the floor or add to it", async () => {
  const srv = start();
  try {
    const tightened = defaultOrgPolicy().rules.map((rule) =>
      rule.reason === "recursive delete" ? { ...rule, decision: "deny", reason: "no recursive delete at all" } : rule,
    );
    const r = await putPolicy(srv.base, {
      mode: "denylist",
      rules: [
        ...tightened,
        { pattern: "\\bgit\\s+push\\b", decision: "require_approval", reason: "review before pushing" },
      ],
    });
    assert.equal(r.status, 200);
  } finally {
    await srv.close();
  }
});

test("a lower scope may still relax its own rules — the org floor is evaluated first anyway", async () => {
  const srv = start();
  try {
    const r = await fetch(`${srv.base}/v1/admin/scopes/channel:C1/command-policy`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ mode: "denylist", rules: [{ pattern: "\\brm\\b", decision: "allow" }] }),
    });
    assert.equal(r.status, 200);
  } finally {
    await srv.close();
  }
});
