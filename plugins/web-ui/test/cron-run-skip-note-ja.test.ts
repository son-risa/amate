import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browserEnv } from "./browser-env.ts";

const OWNER_GONE = "owner is no longer an internal principal";
const MEMBERSHIP_SKIP = "the acting person is no longer a member of this trigger's home scope — run skipped";
const MODEL_REPLY = "Summarized three open pull requests.";

const { vite, close } = await browserEnv({
  dom: { url: "http://localhost/crons" },
  fetch: (input) => {
    const path = String(input);
    if (path.includes("/runs"))
      return Promise.resolve(
        Response.json({
          runs: [
            { fireKey: "f1", threadRef: "cron:c1:fire:1", firedAt: 1, status: "completed", reply: MODEL_REPLY },
            { fireKey: "f2", threadRef: "cron:c1:fire:2", firedAt: 2, status: "skipped", note: MEMBERSHIP_SKIP },
            { fireKey: "f3", threadRef: "cron:c1:fire:3", firedAt: 3, status: "refused", note: OWNER_GONE },
          ],
        }),
      );
    if (path === "/api/contexts") return Promise.resolve(Response.json({ contexts: [] }));
    if (path === "/api/crons")
      return Promise.resolve(
        Response.json({
          crons: [
            {
              id: "c1",
              ownerScopeId: "personal:tester",
              owner: "tester",
              title: "PR digest",
              message: "digest",
              schedule: { cron: "0 9 * * *" },
              enabled: true,
              createdAt: 1,
            },
          ],
        }),
      );
    return Promise.resolve(Response.json({}));
  },
});
after(close);

async function runDetails(): Promise<string[]> {
  document.body.innerHTML = '<div id="app"></div><main></main>';
  const main = document.querySelector("main")!;
  const { appState } = await vite.ssrLoadModule("/src/shell.ts");
  const { openCronById, renderCronsPage } = await vite.ssrLoadModule("/src/crons.ts");
  appState.currentView = "crons";
  appState.mainEl = main;
  appState.me = { user: "tester", personalScope: "personal:tester", org: "test" };
  openCronById("c1");
  await renderCronsPage();
  await new Promise((r) => setTimeout(r, 20));
  return [...main.querySelectorAll(".cron-run-detail")].map((el) => el.textContent?.trim() ?? "");
}

test("a skipped or refused run's note reads in the reader's language in the run history, and a model reply stays as written", async () => {
  const { refreshLanguage } = await vite.ssrLoadModule("/src/i18n.ts");
  globalThis.localStorage.setItem("language", "ja");
  refreshLanguage();
  try {
    assert.deepEqual(await runDetails(), [
      "持ち主がもう組織の内部の人ではないため、実行しませんでした",
      "実行する人がこのトリガーの属する範囲の会員でなくなったため、実行を飛ばしました",
      MODEL_REPLY,
    ]);
  } finally {
    globalThis.localStorage.removeItem("language");
    refreshLanguage();
  }
  assert.deepEqual(await runDetails(), [OWNER_GONE, MEMBERSHIP_SKIP, MODEL_REPLY]);
});
