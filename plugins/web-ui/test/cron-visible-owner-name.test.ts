import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

const visible = [
  {
    id: "v1",
    ownerScopeId: "personal:owner-0002",
    owner: "owner-0002",
    message: "weekly digest",
    schedule: { cron: "0 9 * * 1" },
    enabled: true,
    createdAt: 1,
  },
];

const { vite, close } = await browserEnv({
  dom: { url: "http://localhost/crons" },
  fetch: (input) => {
    const path = String(input);
    if (path === "/api/contexts") return Promise.resolve(Response.json({ contexts: [] }));
    if (path === "/api/crons") return Promise.resolve(Response.json({ crons: [], visible }));
    if (path.startsWith("/api/scope-labels"))
      return Promise.resolve(
        Response.json({
          labels: { "personal:owner-0002": "personal:owner-0002" },
          names: { "personal:owner-0002": "佐藤 次郎" },
        }),
      );
    return Promise.resolve(Response.json({}));
  },
});
after(close);

test("a cron someone else owns shows its owner's name, not their id", async () => {
  document.body.innerHTML = '<div id="app"></div><main></main>';
  const main = document.querySelector("main")!;
  const { appState } = await vite.ssrLoadModule("/src/shell.ts");
  const { openCronById, renderCronsPage } = await vite.ssrLoadModule("/src/crons.ts");
  appState.currentView = "crons";
  appState.mainEl = main;
  appState.me = { user: "tester", personalScope: "personal:tester", org: "test" };
  openCronById("v1");
  await renderCronsPage();
  await new Promise((r) => setTimeout(r, 30));
  const detail = main.querySelector(".cron-detail")?.textContent ?? "";
  assert.match(detail, /佐藤 次郎/);
  assert.doesNotMatch(detail, /owner-0002/);
});
