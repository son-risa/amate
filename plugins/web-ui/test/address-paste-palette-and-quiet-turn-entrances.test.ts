import assert from "node:assert/strict";
import test from "node:test";
import type { Agent } from "@earendil-works/pi-agent-core";
import { browserEnv } from "./browser-env.ts";
import { harness, runtimeConfig, SESSION, settle, stubMotion } from "./deep-link-boot-fixture.ts";
import { item } from "./item-fixture.ts";
import type { ComposerSurface, ConvCtx } from "../src/conv-types.ts";
import type { Item } from "../src/items.ts";

test("PRM-15: the web UI shows and copies an app at its own address", async () => {
  const listed = [
    {
      id: "own",
      name: "amate-share-test",
      webUrl: "/d/amate-share-test/",
      appUrl: "https://amate-share-test.amate.ai/",
    },
    { id: "handle", name: "launch", webUrl: "/d/launch/", appUrl: "https://acme-launch.apps.example.com/" },
    { id: "path", name: "notes", webUrl: "/d/notes/" },
  ].map((app) => ({ ...app, ownerScopeId: "personal:tester", status: "running", permission: "write" }));
  const env = await browserEnv({
    dom: { url: "http://localhost/apps" },
    html: '<!doctype html><div id="app"></div><main></main>',
    fetch: async (input) => {
      const path = String(input);
      const app = listed.find((row) => path === `/api/apps/${row.id}`);
      return Response.json(app ? { app } : { apps: listed, contexts: [] });
    },
  });
  try {
    const copied: string[] = [];
    Object.defineProperty(env.win.navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    const { appState } = await env.vite.ssrLoadModule("/src/shell.ts");
    const { renderApps, openAppById } = await env.vite.ssrLoadModule("/src/apps-page.ts");
    const main = document.querySelector("main")!;
    Object.assign(appState, {
      currentView: "apps",
      mainEl: main,
      me: { user: "tester", personalScope: "personal:tester", org: "test" },
    });
    for (const [id, shown, address] of [
      ["own", "https://amate-share-test.amate.ai/", "https://amate-share-test.amate.ai/"],
      ["handle", "https://acme-launch.apps.example.com/", "https://acme-launch.apps.example.com/"],
      ["path", "/d/notes/", "http://localhost/d/notes/"],
    ] as const) {
      openAppById(id);
      await renderApps();
      await settle(() => Boolean(main.querySelector(".app-detail-url")));
      assert.equal(main.querySelector(".app-detail-url")?.textContent, shown);
      assert.equal(main.querySelector(".app-setting-value code")?.textContent, shown);
      const copy = [...main.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Copy URL");
      copy!.click();
      await settle(() => copied.at(-1) === address);
      assert.equal(copied.at(-1), address);
    }
    assert.equal(copied.length, 3);
  } finally {
    await env.close();
  }
});

interface Pasted {
  name: string;
  type: string;
}

test("PRM-336: a paste of images with other text pastes as text, and every other paste with files attaches them", async () => {
  const env = await browserEnv({
    html: '<!doctype html><div id="app"></div><div id="composer"></div>',
    fetch: async () => Response.json({ sessions: [] }),
  });
  const restoreMotion = stubMotion();
  let composer: ComposerSurface | undefined;
  try {
    const { appState } = await env.vite.ssrLoadModule("/src/shell-state.ts");
    const { createComposerSurface } = await env.vite.ssrLoadModule("/src/composer.ts");
    const { render } = await env.vite.ssrLoadModule("lit");
    const { seedRuntimeConfig } = await env.vite.ssrLoadModule("/src/runtime-config-store.ts");
    seedRuntimeConfig("personal:tester", runtimeConfig);
    appState.me = { user: "tester", personalScope: "personal:tester", org: "test" };
    const host = document.querySelector<HTMLElement>("#composer")!;
    const agent = { state: { isStreaming: false, messages: [] } } as unknown as Agent;
    const draw = (): void => render(composer!.composerForm(agent), host);
    const ctx = {
      pane: false,
      chat: {
        state: {
          agent,
          host,
          threadRef: "web:tester:paste",
          sessionId: null,
          scopeId: null,
          resolvingApprovals: new Set<string>(),
        },
        activePendingApprovals: () => [],
        turnRuntime: () => null,
        hasLiveRun: () => false,
        drawActiveChat: draw,
      },
    } as unknown as ConvCtx;
    const chips = () =>
      [...host.querySelectorAll(".attachment-strip .file-chip")].map(
        (chip) =>
          chip.querySelector("[title]")?.getAttribute("title") ??
          chip.querySelector(".composer-image-open")?.getAttribute("aria-label")?.replace("Preview ", "") ??
          chip.querySelector(".chip-open span")?.textContent,
      );
    const paste = async (files: Pasted[], text: string, expected: number) => {
      composer?.dispose();
      composer = createComposerSurface(ctx) as ComposerSurface;
      ctx.composer = composer;
      draw();
      const event = new env.win.Event("paste", { bubbles: true, cancelable: true });
      const items = files.map(({ name, type }) => ({
        kind: "file",
        type,
        getAsFile: () => new File(["x"], name, { type }),
      }));
      Object.defineProperty(event, "clipboardData", {
        value: {
          items: [...items, { kind: "string", type: "text/plain", getAsFile: () => null }],
          getData: (kind: string) => (kind === "text/plain" ? text : ""),
        },
      });
      host.querySelector("textarea")!.dispatchEvent(event);
      await settle(() => chips().length === expected);
      return { handled: event.defaultPrevented, chips: chips() };
    };
    const shot = { name: "shot.png", type: "image/png" };
    const photo = { name: "photo.jpg", type: "image/jpeg" };
    const notes = { name: "notes.txt", type: "text/plain" };
    const asText = { handled: false, chips: [] };
    const attached = (...files: Pasted[]) => ({ handled: true, chips: files.map((file) => file.name) });
    const long = "x".repeat(2500);

    assert.deepEqual(await paste([shot], "Sales are up 120%", 0), asText);
    assert.deepEqual(await paste([shot, photo], `shot.png\nSales are up 120%`, 0), asText);
    assert.deepEqual(await paste([shot], "todo:check", 0), asText);
    assert.deepEqual(await paste([shot], "https://example.com/a.png\rlook at this", 0), asText);
    assert.deepEqual(await paste([shot], long, 1), { handled: true, chips: ["Pasted text · 2.5k chars"] });
    assert.deepEqual(await paste([], long, 1), { handled: true, chips: ["Pasted text · 2.5k chars"] });

    assert.deepEqual(await paste([shot], "", 1), attached(shot));
    assert.deepEqual(await paste([shot], " \n\t", 1), attached(shot));
    assert.deepEqual(await paste([shot, notes], "Sales are up 120%", 2), attached(shot, notes));
    assert.deepEqual(await paste([notes], "notes.txt", 1), attached(notes));
    assert.deepEqual(await paste([shot], "shot.png\n", 1), attached(shot));
    assert.deepEqual(await paste([shot, photo], "shot.png\rphoto.jpg", 2), attached(shot, photo));
    assert.deepEqual(await paste([shot, photo], "shot.png\nphoto.jpg", 2), attached(shot, photo));
    assert.deepEqual(await paste([shot, photo], "shot.png\r\nphoto.jpg", 2), attached(shot, photo));
    assert.deepEqual(await paste([shot], "http://example.com/a.png", 1), attached(shot));
    assert.deepEqual(await paste([shot], "https://example.com/a.png", 1), attached(shot));
    assert.deepEqual(await paste([shot], "file:///Users/someone/b.png", 1), attached(shot));
    assert.deepEqual(await paste([shot], `https://example.com/${long}`, 1), attached(shot));

    assert.deepEqual(await paste([], "", 0), asText);
    assert.deepEqual(await paste([], "hello", 0), asText);
  } finally {
    composer?.dispose();
    restoreMotion();
    await env.close();
  }
});

test("PRM-1308: an imported palette sets dark mode from its background or declared type, and paints its colours", async () => {
  const env = await browserEnv({
    dom: { url: "http://localhost/settings" },
    html: '<!doctype html><div id="app"></div><main></main>',
    fetch: async () => Response.json({ contexts: [], items: [], grants: [], sessions: [] }),
  });
  try {
    globalThis.DOMParser = env.win.DOMParser;
    const { appState } = await env.vite.ssrLoadModule("/src/shell.ts");
    const { renderSettings } = await env.vite.ssrLoadModule("/src/settings.ts");
    Object.assign(appState, {
      currentView: "settings",
      mainEl: document.querySelector("main"),
      me: { user: "tester", personalScope: "personal:tester", org: "test" },
    });
    renderSettings();
    const style = () => document.getElementById("custom-theme")?.textContent ?? "";
    const choose = async (name: string, body: string) => {
      const input = document.querySelector<HTMLInputElement>(".theme-file-input")!;
      const before = style();
      Object.defineProperty(input, "files", { configurable: true, value: [new File([body], name)] });
      input.dispatchEvent(new env.win.Event("change"));
      await settle(() => style() !== before);
    };
    const color = (key: string, r: number, g: number, b: number) =>
      `<key>${key}</key><dict><key>Red Component</key><real>${r}</real><key>Green Component</key><real>${g}</real><key>Blue Component</key><real>${b}</real></dict>`;
    const terminal = (background: string) =>
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>${background}${color("Foreground Color", 0.5137, 0.5804, 0.5882)}</dict></plist>`;
    const dark = () => document.documentElement.classList.contains("dark");

    assert.equal(dark(), false);
    await choose("Solarized Dark.itermcolors", terminal(color("Background Color", 0, 0.1686, 0.2118)));
    assert.equal(dark(), true);
    assert.match(style(), /--background:#002b36;/);
    assert.match(style(), /--foreground:#839496;/);
    await choose("Solarized Light.itermcolors", terminal(color("Background Color", 0.9922, 0.9647, 0.8902)));
    assert.match(style(), /--background:#fdf6e3;/);
    assert.equal(dark(), false);
    await choose("dark.itermcolors", terminal(color("Background Color", 0, 0.1686, 0.2118)));
    assert.equal(dark(), true);
    await choose("said-light.json", JSON.stringify({ type: "light", colors: { "editor.background": "#101010" } }));
    assert.match(style(), /--background:#101010;/);
    assert.equal(dark(), false);
  } finally {
    await env.close();
  }
});

const call = (seq: number, tool: string, body: Record<string, unknown>, result: Record<string, unknown>): Item[] => [
  item("ToolCall", { seq, createdAt: 100 + seq, tool, callId: `c${seq}`, body }),
  item("ToolResult", { seq: seq + 1, createdAt: 101 + seq, tool, callId: `c${seq}`, body: result }),
];

async function opened(items: Item[]) {
  const session = { ...SESSION, type: "dm" as const, createdAt: 1 };
  const h = await harness({ path: `/s/${session.id}`, session, listSessions: [session], items });
  h.releaseSessions();
  await h.boot();
  await settle(() => Boolean(document.querySelector(".work-rows, .tool-row")));
  return h;
}

const rows = () => [...document.querySelectorAll(".message-stack .tool-row")];

async function disclosed(row: Element) {
  const details = row as HTMLDetailsElement;
  details.open = true;
  details.dispatchEvent(new window.Event("toggle"));
  await settle(() => Boolean(row.querySelector(".tool-disclosure-host")?.textContent?.trim()));
  return row.textContent ?? "";
}

test("PRM-1310: the work timeline shows the execute call and its result, and no row for the tools that only end a turn", async () => {
  const h = await opened([
    item("UserMessage", { seq: 1, createdAt: 100, text: "list the files" }),
    ...call(2, "execute", { command: "ls reports" }, { code: 0 }),
    ...call(4, "finish_silently", { reason: "Guidance set" }, { silent: true }),
    ...call(6, "stay_silent", {}, { ok: true }),
    item("AgentMessage", { seq: 8, createdAt: 140, text: "Listed them." }),
  ]);
  try {
    assert.equal(rows().length, 1);
    assert.equal(rows()[0]!.classList.contains("tool-ok"), true);
    assert.match(await disclosed(rows()[0]!), /ls reports/);
  } finally {
    await h.close();
  }
});

test("PRM-1311: a hidden wake that finishes silently is one empty reply that keeps its real work and drops finish_silently", async () => {
  const h = await opened([
    item("UserMessage", {
      seq: 1,
      createdAt: 100,
      text: '<wake reason="monitor" surface="monitor" at="1970-01-01T00:00:00.000Z"><why>still running</why></wake>',
      hidden: true,
    }),
    ...call(2, "background", { action: "poll" }, { action: "poll" }),
    ...call(4, "finish_silently", { reason: "nothing new" }, { silent: true }),
    item("AgentMessage", { seq: 6, createdAt: 140, text: "" }),
  ]);
  try {
    const history = h.visibleConversation().state.agent!.state.messages as unknown as Array<{
      role: string;
      content: Array<{ text?: string }>;
      work?: { activity: Array<{ item: Item }> };
    }>;
    assert.deepEqual(
      history.map((message) => [message.role, message.content.map((part) => part.text).join("")]),
      [["assistant", ""]],
    );
    assert.deepEqual(
      history[0]!.work?.activity.map(({ item: entry }) => `${entry.kind}:${entry.tool}`),
      ["ToolCall:background", "ToolResult:background"],
    );
    assert.equal(rows().length, 1);
    assert.match(await disclosed(rows()[0]!), /poll/);
  } finally {
    await h.close();
  }
});
