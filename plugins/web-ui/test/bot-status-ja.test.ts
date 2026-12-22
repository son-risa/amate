import assert from "node:assert/strict";
import { test } from "node:test";
import { createInboxFixture } from "./inbox-composer-fixture.ts";

test("a bot's status line and every elapsed time read in Japanese", async (t) => {
  const f = await createInboxFixture();
  t.after(() => f.close());
  globalThis.localStorage.setItem("language", "ja");
  await f.vite.ssrLoadModule("/src/shell.ts");
  const { botStatusText, elapsedLabel } = await f.vite.ssrLoadModule("/src/bot-presence.ts");
  const chat = { title: "", workingSince: 0 };
  const upcoming = [{ at: 0, cron: { schedule: {} } }];
  const cases: Array<[object, string]> = [
    [{ state: "working", working: [chat] }, "処理中"],
    [{ state: "working", working: [chat, chat] }, "2 件を処理中"],
    [{ state: "waiting", waiting: [chat] }, "あなた待ち"],
    [{ state: "waiting", waiting: [chat, chat] }, "2 件の会話であなた待ち"],
    [{ state: "scheduled", upcoming }, "次回の実行: まもなく"],
    [{ state: "resting", recent: [], lastActiveAt: Date.now() - 9 * 86_400_000 }, "最終使用 9 日前"],
    [{ state: "resting", recent: [], lastActiveAt: null }, "まだ使われていません"],
  ];
  for (const [status, lead] of cases)
    assert.equal(
      botStatusText(
        status,
        () => "",
        () => "",
      ).lead,
      lead,
    );
  assert.deepEqual(
    [5, 65, 3900].map((s) => elapsedLabel(0, s * 1000)),
    ["5 秒", "1 分 5 秒", "1 時間 5 分"],
  );
  const { goalElapsedLabel } = await f.vite.ssrLoadModule("/src/goal-strip.ts");
  assert.deepEqual(
    [5, 60, 65, 3600, 3900].map((s) => goalElapsedLabel(0, s * 1000)),
    ["5 秒", "1 分", "1 分 5 秒", "1 時間", "1 時間 5 分"],
  );
  const { workedLabel } = await f.vite.ssrLoadModule("/src/work-duration.ts");
  assert.deepEqual(
    [5, 65, 3905].map((s) => workedLabel("作業", s)),
    ["作業（5 秒）", "作業（1 分 5 秒）", "作業（1 時間 5 分 5 秒）"],
  );
  const { liveWorkDuration } = await f.vite.ssrLoadModule("/src/live-work-duration.ts");
  const { html, render } = await f.vite.ssrLoadModule("lit");
  const host = document.createElement("div");
  render(html`${liveWorkDuration({ status: "complete", startedAt: 0, finishedAt: 65_000, activity: [] })}`, host);
  assert.equal(host.textContent, "1 分 5 秒");
});
