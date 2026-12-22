import assert from "node:assert/strict";
import { test } from "node:test";
import { browserEnv } from "./browser-env.ts";
import { item } from "./item-fixture.ts";

test("a display line core wrote reads in the reader's language, and every other display stays as written", async () => {
  const env = await browserEnv();
  try {
    const { forkOriginDetails, userItemMessage } = await env.vite.ssrLoadModule("/src/core-bridge.ts");
    const { refreshLanguage } = await env.vite.ssrLoadModule("/src/i18n.ts");
    const { sessionTitle } = await env.vite.ssrLoadModule("/src/sessions.ts");
    const fromCore = (display: string) =>
      userItemMessage(item("UserMessage", { text: "<wake/>", body: { display, systemDisplay: true } }))?.content;
    const relayed = (display: string) =>
      userItemMessage(
        item("UserMessage", { text: `<subagent-message>${display}</subagent-message>`, body: { display } }),
      )?.content;
    const typed = (display: string) =>
      userItemMessage(item("UserMessage", { text: display, body: { display, speakerId: "U1" } }))?.content;
    const steered = (display: string) =>
      userItemMessage(item("SteeringMessage", { text: display, body: { display } }))?.content;
    globalThis.localStorage.setItem("language", "ja");
    refreshLanguage();
    try {
      assert.equal(sessionTitle({ title: "Main chat" }), "メインのチャット");
      assert.equal(sessionTitle({ title: "Main chatter" }), "Main chatter");
      const fork = { forkedFrom: { sessionId: "main", title: "Main chat" }, forkBoundarySeq: 1 };
      assert.equal(forkOriginDetails(fork, 0)?.title, "メインのチャット");
      assert.equal(fromCore("Subagent sent a message"), "サブエージェントからメッセージが届きました");
      assert.equal(fromCore("Another conversation handed over a task"), "別の会話からタスクが渡されました");
      assert.equal(fromCore("Delegated task completed"), "任せたタスクが終わりました");
      assert.equal(fromCore("Delegated task failed"), "任せたタスクが失敗しました");
      assert.equal(fromCore("Delegated task stopped"), "任せたタスクが止まりました");
      assert.equal(fromCore("Continue"), "続行");
      assert.equal(relayed("Continue"), "Continue");
      assert.equal(relayed("Stop"), "Stop");
      assert.equal(typed("Stop"), "Stop");
      assert.equal(typed("Subagent sent a message"), "Subagent sent a message");
      assert.equal(steered("Retry"), "Retry");
    } finally {
      globalThis.localStorage.removeItem("language");
      refreshLanguage();
    }
    assert.equal(fromCore("Subagent sent a message"), "Subagent sent a message");
  } finally {
    await env.close();
  }
});
