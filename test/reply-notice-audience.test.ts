import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ApnsClient, type Notification } from "apns2";
import type { SessionStateEvent } from "../src/runs/session-state-bus.ts";
import type { Config } from "../src/config.ts";
import { sharedChatScope } from "../src/sessions/shared-chat.ts";
import { personalScope, type ScopeId } from "../src/types.ts";
import { buildApp } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { testMigratedDatabaseUrl } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";

async function webChat(label: string, overrides: Partial<Config> = {}) {
  const built = buildApp(
    testConfig({
      dataDir: mkdtempSync(join(tmpdir(), `reply-audience-${label}-`)),
      ...overrides,
    }),
  );
  await built.app.upsertDirectory(
    testTenant,
    ["owner@example.com", "bob@example.com", "carol@example.com"].map((principalId) => ({
      principalId,
      displayName: principalId,
      type: "internal" as const,
    })),
  );
  for (const who of ["owner@example.com", "bob@example.com"])
    await built.featureFlags.setEnabled("web_notifications", personalScope(who), true, "test");
  const shown: string[] = [];
  built.sessionStateBus.subscribe((event: SessionStateEvent) => {
    if (event.state === "notify") shown.push(...(event.participants ?? []));
  });
  const open = async (scope: ScopeId) => {
    const threadRef = `web:owner@example.com:${randomUUID()}`;
    const session = await built.sessions.getOrCreateByThread(threadRef, "dm", scope, undefined, "web");
    for (const who of ["owner@example.com", "bob@example.com"]) await built.sessions.addParticipant(session.id, who);
    const reply = async (text: string) => {
      await built.deliveries.enqueue({
        destination: { type: "web", target: threadRef, audienceScopeId: scope },
        text,
        idempotencyKey: randomUUID(),
        provenance: {
          trigger: "cron",
          surface: "cron",
          fireKey: `agent:main:cron:c1:${randomUUID()}`,
          sourceScopeId: scope,
          sourceThreadRef: "agent:main:cron:c1",
        },
      });
      await built.deliveries.pending("web");
      await new Promise((resolve) => setTimeout(resolve, 300));
    };
    return reply;
  };
  return { built, shown, open };
}

test("a reply in a group chat notifies a participant who is not a member of the group no longer, and the member still", async () => {
  const { built, shown, open } = await webChat("non-member");
  const chat = (await built.app.spawnSession("owner@example.com", { scopeId: personalScope("owner@example.com") }))!;
  const carol = ["carol@example.com"];
  const shared = await built.app.addSessionParticipants(testTenant, chat.session.id, "owner@example.com", carol, carol);
  assert.equal(shared.status, "ok");
  const reply = await open(sharedChatScope(chat.session.threadRef));
  await reply("hello");
  assert.deepEqual(shown, ["owner@example.com"]);
});

test("a reply notifies a person deactivated in the organization no longer, on the web or on their iPhone, and the active participant still", async (t) => {
  const send = t.mock.method(ApnsClient.prototype, "send", async (notification: Notification) => ({
    notification,
    statusCode: 200,
    headers: {},
  }));
  const pushed = () => send.mock.calls.map((call) => call.arguments[0].deviceToken);
  const { built, shown, open } = await webChat("deactivated", {
    apns: { keyId: "K", teamId: "T", privateKey: "unused" },
  });
  for (const [who, token] of [
    ["owner@example.com", "owner-phone"],
    ["bob@example.com", "bob-phone"],
  ] as const)
    await built.apns!.register(who, { token, topic: "org.example.qm", environment: "production" });
  const reply = await open(personalScope("owner@example.com") as ScopeId);
  await reply("first");
  assert.ok(shown.includes("bob@example.com"));
  assert.deepEqual(pushed().toSorted(), ["bob-phone", "owner-phone"]);
  shown.length = 0;
  send.mock.resetCalls();
  await built.identity.deactivate("bob@example.com");
  await reply("second");
  assert.deepEqual(shown, ["owner@example.com"]);
  assert.deepEqual(pushed(), ["owner-phone"]);
});

test("a reply notifies a person deactivated on another instance no longer once the roster refresh window passes", async (t) => {
  const databaseUrl = testMigratedDatabaseUrl();
  const { built, shown, open } = await webChat("other-instance", { databaseUrl });
  const reply = await open(personalScope("owner@example.com") as ScopeId);
  await reply("first");
  assert.ok(shown.includes("bob@example.com"));
  shown.length = 0;
  const other = buildApp(testConfig({ databaseUrl, dataDir: mkdtempSync(join(tmpdir(), "reply-audience-other-")) }));
  await other.identity.deactivate("bob@example.com");
  await other.runtime.stop();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 11_000 });
  await reply("second");
  assert.deepEqual(shown, ["owner@example.com"]);
  await built.runtime.stop();
});
