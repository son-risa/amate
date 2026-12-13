import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

const visible = [
  {
    id: "v1",
    ownerScopeId: "personal:owner-0011",
    owner: "owner-0011",
    message: "weekly digest",
    schedule: { cron: "0 9 * * 1" },
    enabled: true,
    createdAt: 1,
  },
  {
    id: "v2",
    ownerScopeId: "personal:owner-0011",
    owner: "owner-0011",
    message: "daily digest",
    schedule: { cron: "0 9 * * *" },
    enabled: true,
    createdAt: 2,
    copies: [{ id: "v2-copy", owner: "copy-0012", status: "on", deliversTo: "web" }],
  },
];

let releaseOwner: () => void = () => {};
const ownerGate = new Promise<void>((resolve) => (releaseOwner = resolve));
let namesAsked = 0;

const { vite, close } = await browserEnv({
  dom: { url: "http://localhost/crons" },
  fetch: async (input) => {
    const path = String(input);
    if (path === "/api/contexts") return Response.json({ contexts: [] });
    if (path === "/api/crons") return Response.json({ crons: [], visible });
    if (path.startsWith("/api/scope-labels")) {
      namesAsked += 1;
      if (path.includes("copy-0012"))
        return Response.json({
          labels: { "personal:copy-0012": "personal:copy-0012" },
          names: { "personal:copy-0012": "鈴木 三郎" },
        });
      await ownerGate;
      return Response.json({ error: "internal", message: "names down" }, { status: 500 });
    }
    return Response.json({});
  },
});
after(close);

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

test("a cron whose names call shares another cron's failing request still shows the name its own request brought", async () => {
  document.body.innerHTML = '<div id="app"></div><main></main>';
  const main = document.querySelector("main")!;
  const { appState } = await vite.ssrLoadModule("/src/shell.ts");
  const { openCronById, renderCronsPage } = await vite.ssrLoadModule("/src/crons.ts");
  appState.currentView = "crons";
  appState.mainEl = main;
  appState.me = { user: "tester", personalScope: "personal:tester", org: "test" };
  openCronById("v1");
  await renderCronsPage();
  await settle();
  openCronById("v2");
  await renderCronsPage();
  await settle();
  releaseOwner();
  await settle();
  const detail = main.querySelector(".cron-detail")?.textContent ?? "";
  assert.match(detail, /鈴木 三郎/);
  const asked = namesAsked;
  await settle();
  assert.equal(namesAsked, asked);
});
