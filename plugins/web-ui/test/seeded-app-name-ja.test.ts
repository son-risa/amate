import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

const apps = [
  { id: "cal-1", name: "calendar-ada", seed: "calendar", ownerScopeId: "personal:ada", createdBy: "ada" },
  {
    id: "cal-2",
    name: "calendar-bob",
    displayName: "Family calendar",
    seed: "calendar",
    ownerScopeId: "personal:ada",
    createdBy: "ada",
  },
  { id: "other", name: "other", displayName: "Calendar", ownerScopeId: "personal:ada", createdBy: "ada" },
];
const row = (app: (typeof apps)[number]) => ({
  id: app.id,
  appId: app.id,
  ...(app.seed ? { seed: app.seed } : {}),
  title: app.displayName ?? "Calendar",
  position: 0,
  state: "ok",
  embeddable: true,
  manage: false,
  app: { ...app, permission: "write" },
});
const pins = [
  ...apps.map(row),
  {
    id: "seed:calendar",
    seed: "calendar",
    title: "Calendar",
    position: 3,
    state: "seed_pending",
    embeddable: true,
    manage: true,
  },
  {
    id: "gone",
    appId: "gone",
    seed: "calendar",
    title: "My week",
    position: 4,
    state: "no_access",
    embeddable: false,
    manage: false,
  },
];
const { vite, close } = await browserEnv({
  fetch: async (input) => {
    if (String(input) === "/api/apps") return Response.json({ apps });
    if (String(input) === "/api/seeded-apps/calendar") return Response.json({ app: { ...apps[0], webUrl: "/d/cal/" } });
    return Response.json({ limit: 6, pins });
  },
});
after(close);

const { appState } = await vite.ssrLoadModule("/src/shell-state.ts");
const { pinnedRows, refreshPins } = await vite.ssrLoadModule("/src/app-pins.ts");
const { renderApps } = await vite.ssrLoadModule("/src/apps-page.ts");
const { renderPinnedApp } = await vite.ssrLoadModule("/src/pinned-app.ts");
const { refreshLanguage } = await vite.ssrLoadModule("/src/i18n.ts");
const { render } = await vite.ssrLoadModule("lit");
appState.me = { user: "ada", personalScope: "personal:ada", org: "o", permissions: [] };

async function shown(language: string) {
  globalThis.localStorage.setItem("language", language);
  refreshLanguage();
  try {
    await refreshPins();
    const nav = document.createElement("nav");
    render(pinnedRows({ activeId: null, collapsed: false }), nav);
    const main = document.createElement("main");
    appState.currentView = "apps";
    appState.mainEl = main;
    await renderApps();
    return {
      sidebar: [...nav.querySelectorAll(".pinned-app-row")].map((r) => [
        r.textContent?.trim(),
        r.getAttribute("aria-label"),
      ]),
      apps: [...main.querySelectorAll(".app-row .list-row-title")].map((r) => r.textContent?.trim()),
    };
  } finally {
    globalThis.localStorage.removeItem("language");
    refreshLanguage();
  }
}

test("an unnamed seeded calendar is titled in the reader's language, while a named one and an unrelated app named Calendar stay as written", async () => {
  assert.deepEqual(await shown("ja"), {
    sidebar: [
      ["予定表", "予定表"],
      ["Family calendar", "Family calendar"],
      ["Calendar", "Calendar"],
      ["予定表", "予定表"],
      ["My week", "My week"],
    ],
    apps: ["予定表", "Family calendar", "Calendar"],
  });
  assert.deepEqual(await shown("en"), {
    sidebar: [
      ["Calendar", "Calendar"],
      ["Family calendar", "Family calendar"],
      ["Calendar", "Calendar"],
      ["Calendar", "Calendar"],
      ["My week", "My week"],
    ],
    apps: ["Calendar", "Family calendar", "Calendar"],
  });
});

test("a seeded app's frame is told the reader's language", async () => {
  appState.currentView = "calendar";
  for (const language of ["ja", "en"]) {
    globalThis.localStorage.setItem("language", language);
    refreshLanguage();
    appState.mainEl = document.createElement("main");
    renderPinnedApp();
    const frame = () => appState.mainEl.querySelector("iframe");
    for (let i = 0; i < 50 && !frame(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(new URL(frame().src).searchParams.get("lang")!.split("-")[0], language);
  }
});
