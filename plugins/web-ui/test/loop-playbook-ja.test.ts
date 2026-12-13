import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

const INBOX_PLAYBOOK =
  "Inbox loops follow the built-in sync task for their source, rendered fresh on every fire; this stored playbook is not used.";

const loop = (id: string, playbook: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  playbook,
  playbookVersion: 1,
  successCondition: "done",
  shipActions: [],
  state: "enabled",
  health: "healthy",
  owner: "tester",
  ...extra,
});

const loops = [
  loop("gmail-inbox", INBOX_PLAYBOOK, { surface: "inbox:gmail" }),
  loop("outlook-inbox", "Stop", { surface: "inbox:outlook" }),
  loop("triage", "Stop"),
];

const { vite, close } = await browserEnv({
  dom: { url: "http://localhost/loops" },
  fetch: (input) => {
    const path = String(input);
    if (path === "/api/loops") return Promise.resolve(Response.json({ loops }));
    if (path.endsWith("/ingestion")) return Promise.resolve(Response.json({ sources: [], gmailAvailable: false }));
    const found = loops.find((l) => path === `/api/loops/${l.id}`);
    if (found)
      return Promise.resolve(
        Response.json({
          loop: found,
          items: [],
          outputs: [],
          vitals: { queue: { queued: 0, inProgress: 0 }, openOutputs: 0 },
        }),
      );
    return Promise.resolve(Response.json({}));
  },
});
after(close);

test("an inbox loop says in the reader's language that its playbook is not used, and a person's own playbook stays as written", async () => {
  document.body.innerHTML = '<div id="app"></div><main></main>';
  const main = document.querySelector("main")!;
  const { appState } = await vite.ssrLoadModule("/src/shell.ts");
  const { openLoop, renderLoopsPage } = await vite.ssrLoadModule("/src/loops.ts");
  const { refreshLanguage } = await vite.ssrLoadModule("/src/i18n.ts");
  appState.currentView = "loops";
  appState.mainEl = main;
  appState.me = { user: "tester", org: "test", permissions: ["loops"] };
  globalThis.localStorage.setItem("language", "ja");
  refreshLanguage();
  const playbook = async (id: string) => {
    openLoop(id);
    await renderLoopsPage();
    return {
      editable: main.querySelector<HTMLTextAreaElement>("textarea.loop-playbook:not(.loop-triage-instructions)")?.value,
      note: main.querySelector(".loop-playbook-note")?.textContent?.trim(),
    };
  };
  const notUsed =
    "受信箱のループは、発火のたびに作り直す組み込みの同期タスクに従います。ここに保存した手順書は使いません。";
  try {
    assert.deepEqual(await playbook("gmail-inbox"), { editable: undefined, note: notUsed });
    assert.deepEqual(await playbook("outlook-inbox"), { editable: undefined, note: notUsed });
    assert.deepEqual(await playbook("triage"), { editable: "Stop", note: undefined });
  } finally {
    globalThis.localStorage.removeItem("language");
    refreshLanguage();
  }
});
