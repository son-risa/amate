import "./support/auto-fake-sprites.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "../src/api/server.ts";
import { mintCapabilityToken, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { buildApp } from "./support/build-app.ts";
import { composioCap } from "./support/composio-fixture.ts";
import { liveRunStore } from "./support/live-run.ts";
import { testConfig, TEST_CAPABILITY_SECRET } from "./support/test-config.ts";

const gmailPubSub = {
  topic: "projects/test/topics/mail",
  audience: "https://example.test",
  serviceAccount: "a@example.test",
};

test("the approval card for a mail watch is written in the deployment's language", async (t) => {
  const b = buildApp(testConfig({ gmailPubSub, signingSecret: "watch-integration-test-key-long-enough" }));
  const server = createServer(b.app, { ...b, defaultLanguage: "ja", runs: liveRunStore(b.runs) });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>((r) => server.close(() => r())));
  const cards = t.mock.method(b.approvals, "put");
  const claims = { ...composioCap, audienceScopeId: composioCap.scopeId, aud: CONTROL_PLANE_AUD };
  const token = await mintCapabilityToken(
    { ...claims, sessionId: "dm:live", runId: "live:alice" },
    TEST_CAPABILITY_SECRET,
  );
  const answer = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1/watchers`, {
    method: "POST",
    headers: { "x-agent-capability": token, "content-type": "application/json" },
    body: JSON.stringify({
      source: { kind: "gmail", email: "alice@example.test", accountId: "default" },
      instruction: "Flag invoices",
    }),
  });
  assert.equal(answer.status, 202);
  assert.equal(cards.mock.calls[0]?.arguments[1]?.summary, "gmail:alice@example.test を見張る");
});
