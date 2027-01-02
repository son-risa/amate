import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import type { ConvHost, Conversation } from "../src/conv-types.ts";
import type { CoreSession } from "../src/core-bridge.ts";

test("描画した画面に、訳し損ねた英語が残っていない", async () => {
  const dom = new JSDOM(
    '<!doctype html><meta name="brand-self-label" content="AMATE"><div id="app"></div><main id="main"></main><aside id="side"></aside><nav id="top"></nav>',
    {
      url: "http://localhost/web-ui/?view=contexts",
    },
  );
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  Object.defineProperty(dom.window.HTMLDialogElement.prototype, "showModal", {
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  dom.window.localStorage.setItem("language", "ja");
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    history: dom.window.history,
    localStorage: dom.window.localStorage,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    HTMLDialogElement: dom.window.HTMLDialogElement,
    customElements: dom.window.customElements,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    SubmitEvent: dom.window.SubmitEvent,
    InputEvent: dom.window.InputEvent,
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: clearTimeout,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  };
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const at = Date.now() - 3_600_000;
  const scope = "personal:owner";
  const rows = {
    contexts: [{ scopeId: scope, kind: "personal", name: "個人", sessionCount: 2, lastActivityAt: at }],
    sessions: [
      {
        id: "x1",
        scopeId: scope,
        threadRef: "web:x1",
        type: "dm",
        title: "会話",
        updatedAt: at,
        createdAt: at,
        surface: "web",
      },
      {
        id: "x2",
        scopeId: scope,
        threadRef: "dm:U1",
        type: "dm",
        title: "Slack の会話",
        updatedAt: at,
        createdAt: at,
        surface: "slack",
      },
    ],
    connectors: [{ id: "google", provider: "google", status: "connected", accountType: "default" }],
    memory: { content: "覚書", updatedAt: at, scopeId: scope },
    webhooks: [
      {
        id: "w1",
        ownerScopeId: scope,
        owner: "owner",
        action: "仕分け",
        verification: { scheme: "github" },
        enabled: true,
        createdAt: at,
        lastFiredAt: at,
        url: "https://example.test/hook",
        filters: [{ path: "action", in: ["opened"] }],
        destination: { type: "person", target: "owner" },
        lastDeliveryId: "d1",
      },
      {
        id: "w2",
        ownerScopeId: scope,
        owner: "owner",
        action: "停止中",
        verification: { scheme: "slack" },
        enabled: false,
        createdAt: at,
        lastError: "失敗",
        url: "https://example.test/off",
      },
    ],
    skills: [
      {
        id: "s1",
        name: "deploy",
        description: "配る",
        scope: "personal",
        scopeId: scope,
        updatedAt: at,
        assetCount: 2,
        editable: true,
      },
    ],
    crons: [
      {
        id: "c1",
        ownerScopeId: scope,
        owner: "owner",
        title: "夜間",
        action: "実行",
        enabled: true,
        archived: false,
        schedule: { cron: "0 0 * * *", timezone: "Asia/Tokyo" },
        createdAt: at,
        lastFiredAt: at,
        nextFireAt: at + 86_400_000,
      },
      {
        id: "c2",
        ownerScopeId: scope,
        owner: "owner",
        title: "毎時",
        enabled: true,
        archived: false,
        schedule: { everyMs: 3_600_000, firstFireAt: at },
        createdAt: at,
      },
      {
        id: "c3",
        ownerScopeId: scope,
        owner: "owner",
        title: "1回",
        enabled: false,
        archived: true,
        schedule: { firstFireAt: at },
        createdAt: at,
      },
    ],
    files: {
      owned: [
        {
          id: "f1",
          name: "a.txt",
          mimetype: "text/plain",
          sizeBytes: 1024,
          direction: "out",
          createdAt: at,
          openable: true,
          ownerScopeId: scope,
        },
      ],
      shared: [
        {
          id: "f2",
          name: "b.txt",
          mimetype: "text/plain",
          sizeBytes: 2048,
          direction: "in",
          createdAt: at,
          openable: true,
          ownerScopeId: scope,
        },
      ],
    },
    deployments: [
      {
        id: "d1",
        slug: "demo",
        title: "デモ",
        scopeId: scope,
        ownerScopeId: scope,
        createdBy: "owner",
        createdAt: at,
        status: "running",
        archived: false,
        endpoint: "https://example.test/app",
      },
    ],
  };
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path === "/api/contexts") return Response.json({ contexts: rows.contexts });
    if (path.startsWith("/api/scope-resources"))
      return Response.json({ files: [{ id: "f1", name: "報告.pdf", sizeBytes: 1, createdAt: at }], apps: [] });
    if (path.startsWith("/api/sessions")) return Response.json({ sessions: rows.sessions });
    if (path.startsWith("/api/approval-grants"))
      return Response.json({
        grants: [
          { id: "g1", covers: "共有ドライブの読み取り", scope: "session", createdAt: at, sessionId: "x1" },
          { id: "g2", covers: "予定表への書き込み", scope: "always", createdAt: at },
        ],
        sessions: rows.sessions,
      });
    if (path.startsWith("/api/webhooks")) return Response.json({ webhooks: rows.webhooks });
    if (path.startsWith("/api/skills")) return Response.json({ skills: rows.skills });
    if (path.startsWith("/api/crons")) return Response.json({ crons: rows.crons });
    if (path.startsWith("/api/files")) return Response.json(rows.files);
    if (path.startsWith("/api/deployments")) return Response.json({ deployments: rows.deployments });
    if (path.startsWith("/api/connectors"))
      return Response.json({
        providers: {
          github: {
            connected: true,
            available: true,
            hosts: ["github.com"],
            accountLabel: "acme",
            scopes: ["repo"],
            expiresAt: at + 86_400_000,
          },
        },
      });
    if (path.startsWith("/api/keychain"))
      return Response.json({
        credentials: [
          { id: "cred1", service: "Stripe", kind: "token", envKey: "STRIPE_API_KEY", expiresAt: at + 86_400_000 },
          { id: "cred2", service: "Postgres", kind: "file", host: "db.example", createdAt: at },
        ],
        connectorCredentials: [
          { credentialId: "gh1", host: "github.com", connected: true, expiresAt: at + 86_400_000 },
        ],
        grants: [
          {
            id: "g3",
            credentialId: "gh1",
            audienceScopeId: scope,
            mode: "standing",
            purpose: "課題の巡回",
            status: "active",
          },
          {
            id: "g4",
            credentialId: "cred1",
            audienceScopeId: "org:acme",
            mode: "once",
            purpose: "全社の集計",
            status: "active",
          },
          {
            id: "g5",
            credentialId: "cred1",
            audienceScopeId: "group:",
            mode: "once",
            purpose: "班の確認",
            status: "active",
          },
          {
            id: "g6",
            credentialId: "cred1",
            audienceScopeId: "team:",
            mode: "once",
            purpose: "組の確認",
            status: "active",
          },
          {
            id: "g7",
            credentialId: "cred1",
            audienceScopeId: "personal:",
            mode: "once",
            purpose: "個別の確認",
            status: "active",
          },
          {
            id: "g8",
            credentialId: "cred1",
            audienceScopeId: "channel:",
            mode: "once",
            purpose: "部屋の確認",
            status: "active",
          },
          {
            id: "g9",
            credentialId: "cred1",
            audienceScopeId: "channel:一般",
            mode: "once",
            purpose: "部屋の確認",
            status: "active",
          },
          {
            id: "g10",
            credentialId: "cred1",
            audienceScopeId: "team:設計",
            mode: "once",
            purpose: "組の確認",
            status: "active",
          },
          {
            id: "g1",
            credentialId: "cred1",
            audienceScopeId: scope,
            mode: "once",
            purpose: "請求の集計",
            status: "active",
            expiresAt: at + 3_600_000,
          },
          {
            id: "g2",
            credentialId: "cred1",
            audienceScopeId: scope,
            mode: "standing",
            purpose: "日次の同期",
            status: "active",
          },
        ],
        asks: [
          {
            id: "a1",
            credentialId: "cred1",
            requesterId: "u1",
            requesterScopeId: scope,
            purpose: "残高の確認",
            requestedMode: "once",
            expiresAt: at + 600_000,
          },
          {
            id: "a2",
            credentialId: "cred2",
            requesterId: "u2",
            requesterScopeId: scope,
            purpose: "移行の下見",
            requestedMode: "standing",
            expiresAt: at + 600_000,
          },
        ],
        usage: [
          { credentialId: "cred1", ts: at, scopeLabel: scope, status: "materialized" },
          { credentialId: "cred2", ts: at, scopeLabel: scope, status: "materialized" },
        ],
        scopeNames: { [scope]: "個人" },
      });
    if (path.startsWith("/api/user-model-auth/status"))
      return Response.json({ account: "company", individualModelAuth: true, connections: [] });
    if (path.startsWith("/api/memory")) return Response.json(rows.memory);
    if (path.startsWith("/api/runtime-config"))
      return Response.json({
        scopeId: scope,
        models: ["claude-opus-5", "claude-fable-5"],
        modelCatalog: {
          "claude-opus-5": {
            id: "claude-opus-5",
            name: "Claude Opus 5",
            label: "Claude Opus 5",
            buttonLabel: "Claude Opus 5",
            provider: "anthropic",
          },
          "claude-fable-5": {
            id: "claude-fable-5",
            name: "Claude Fable 5",
            label: "Claude Fable 5",
            buttonLabel: "Claude Fable 5",
            provider: "anthropic",
          },
        },
        orgDefault: { modelId: "claude-opus-5", effortLevel: "medium", revision: 1 },
        scopeOverride: null,
        effective: { modelId: "claude-opus-5", effortLevel: "medium", fastMode: true },
        upgradeAvailable: false,
        fastModeModelIds: ["claude-opus-5"],
        interactiveFastMode: true,
      });
    return Response.json({});
  };

  const allowed = new Set([
    "QM",
    "cron",
    "GitHub",
    "Slack",
    "Stripe",
    "Web",
    "MB",
    "KB",
    "GB",
    "URL",
    "ID",
    "HMAC",
    "SHA256",
    "DM",
    "AM",
    "PM",
    "cookie",
    "Cron",
    "Opus",
    "Google",
    "Workspace",
    "Linear",
    "Claude",
    "ChatGPT",
    "OpenAI",
    "Pro",
    "Max",
    "Plus",
    "Codex",
    "Apple",
    "macOS",
    "Mac",
    "Ctrl",
    "iTerm2",
    "iTerm",
    "itermcolors",
    "VS",
    "Code",
    "json",
  ]);
  const fixtureData = new Set([
    "github",
    "slack",
    "deploy",
    "a.txt",
    "b.txt",
    "text/plain",
    "demo",
    "you@org.com",
    "Postgres",
    "db.example",
    "/deploy",
    "/deploy を開く",
    "pi:claude-opus-5",
    "owner",
    "· acme",
    "owner · acme",
    "qm chat",
  ]);
  const suspect = (text: string): boolean => {
    if (fixtureData.has(text)) return false;
    const withoutData = [...fixtureData]
      .reduce((rest, data) => rest.replaceAll(data, " "), text)
      .replace(/[A-Za-z_]+(?:\/[A-Za-z_]+)+/g, " ");
    return (withoutData.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).some(
      (word) => word.length > 1 && !allowed.has(word) && !/^[A-Z0-9.]+$/.test(word),
    );
  };
  const found = new Map<string, string>();
  const unbranded = new Map<string, string>();
  const harvest = (where: string, root: Node): void => {
    if (root.nodeType === 3) {
      const text = (root.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text.length > 3 && suspect(text)) found.set(text, where);
      if (/\bQM\b/.test(text)) unbranded.set(text, where);
      return;
    }
    if (root.nodeType !== 1) return;
    const el = root as Element;
    for (const name of ["title", "aria-label", "placeholder"]) {
      const value = el.getAttribute(name);
      if (value && value.length > 3 && suspect(value)) found.set(value, `${where} [@${name}]`);
      if (value && /\bQM\b/.test(value)) unbranded.set(value, `${where} [@${name}]`);
    }
    for (const child of Array.from(el.childNodes)) harvest(where, child);
  };

  const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { appState } = (await vite.ssrLoadModule("/src/shell-state.ts")) as {
      appState: Record<string, unknown>;
    };
    appState.me = { user: "owner", org: "acme" };
    appState.mainEl = document.querySelector("#main");
    appState.sidebarEl = document.querySelector("#side");
    appState.topEl = document.querySelector("#top");
    const views: Array<[string, string, string]> = [
      ["webhooks", "/src/webhooks.ts", "renderWebhooksPage"],
      ["skills", "/src/skills.ts", "renderSkills"],
      ["crons", "/src/crons.ts", "renderCronsPage"],
      ["files", "/src/files.ts", "renderFiles"],
      ["apps", "/src/apps-page.ts", "renderApps"],
      ["contexts", "/src/contexts.ts", "renderContexts"],
      ["keychain", "/src/keychain.ts", "renderKeychain"],
      ["memory", "/src/memory.ts", "renderMemory"],
      ["chats", "/src/sessions.ts", "renderChatsPage"],
      ["sidebar", "/src/shell.ts", "renderSidebarTop"],
      ["settings", "/src/settings.ts", "renderSettings"],
      ["inbox", "/src/inbox.ts", "renderInbox"],
    ];
    for (const [view, path, fn] of views) {
      appState.currentView = view;
      const mod = (await vite.ssrLoadModule(path)) as Record<string, (force?: boolean) => Promise<void>>;
      assert.equal(typeof mod[fn], "function", `${path} が ${fn} を出していない`);
      await mod[fn]!(true);
      await new Promise((resolve) => setTimeout(resolve, 60));
      harvest(view, document.querySelector("#main")!);
      harvest(`${view}/side`, document.querySelector("#side")!);
      harvest(`${view}/top`, document.querySelector("#top")!);
    }
    const clickText = (text: string): boolean => {
      const target = Array.from(document.querySelectorAll("button, a")).find((element) =>
        (element.textContent ?? "").trim().includes(text),
      );
      if (!target) return false;
      target.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
      return true;
    };
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));
    const main = document.querySelector("#main")!;

    appState.currentView = "crons";
    const cronsModule = (await vite.ssrLoadModule("/src/crons.ts")) as { renderCronsPage: () => Promise<void> };
    await cronsModule.renderCronsPage();
    await settle();
    assert.ok(clickText("夜間"), "cron の行を開けない");
    await settle();
    harvest("crons/detail", main);
    assert.ok(clickText("削除"), "cron の削除ダイアログを開けない");
    await settle();
    harvest("crons/delete-dialog", main);

    appState.currentView = "skills";
    const skillsModule = (await vite.ssrLoadModule("/src/skills.ts")) as { renderSkills: () => Promise<void> };
    const sessionsModule = (await vite.ssrLoadModule("/src/sessions.ts")) as {
      sessionsState: { list: unknown[] };
    };
    await skillsModule.renderSkills();
    await settle();
    const archive = document.querySelector<HTMLElement>('.skill-archive-trigger[aria-label="アーカイブ"]');
    archive?.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    assert.ok(archive, "skill のアーカイブダイアログを開けない");
    await settle();
    harvest("skills/archive-dialog", main);

    appState.currentView = "contexts";
    const contextsModule = (await vite.ssrLoadModule("/src/contexts.ts")) as {
      renderContexts: () => Promise<void>;
      contextsState: { createOpen: boolean };
    };
    await contextsModule.renderContexts();
    await settle();
    contextsModule.contextsState.createOpen = true;
    await contextsModule.renderContexts();
    await settle();
    harvest("contexts/new-project-dialog", main);
    contextsModule.contextsState.createOpen = false;
    (contextsModule as unknown as { openContextDetail: (scopeId: string) => void }).openContextDetail(scope);
    await settle();
    assert.deepEqual(
      Array.from(main.querySelectorAll(".context-resource-heading a"), (a) => a.getAttribute("href")),
      [`/files?scope=${encodeURIComponent(scope)}`],
    );

    appState.currentView = "chats";
    const conversations = (await vite.ssrLoadModule("/src/conversations.ts")) as {
      createConversation: (host: ConvHost) => Conversation;
      disposeConversation: (conv: Conversation) => void;
    };
    const conv = conversations.createConversation({
      pane: false,
      ownsUrl: false,
      container: () => main as HTMLElement,
      claimContainer: () => main as HTMLElement,
      visible: () => true,
      density: () => "full",
      onDensityChange: () => {},
      ensureDeliveryStream: () => {},
    });
    const seeded = sessionsModule.sessionsState.list;
    sessionsModule.sessionsState.list = [];
    conv.newChat({ scopeId: scope, name: "設計" });
    await settle();
    harvest("chat/welcome", main);
    sessionsModule.sessionsState.list = seeded;
    conv.newChat({ scopeId: scope, name: "設計" });
    await settle();
    harvest("chat/empty", main);
    conv.mountReadOnly(rows.sessions[0] as CoreSession, []);
    await settle();
    harvest("chat/readonly", main);
    conversations.disposeConversation(conv);

    const failing = views.concat([["keychain", "/src/keychain.ts", "renderKeychain"]]);
    for (const [label, respond] of [
      ["文言あり", async () => new Response(JSON.stringify({ error: "サーバの障害" }), { status: 500 })],
      ["文言なし", async () => new Response("", { status: 500 })],
      ["切断", async () => Promise.reject(new Error("ネットワーク断"))],
    ] as Array<[string, () => Promise<Response>]>) {
      globalThis.fetch = respond;
      for (const [view, path, fn] of failing) {
        appState.currentView = view;
        const mod = (await vite.ssrLoadModule(path)) as Record<string, (force?: boolean) => Promise<void>>;
        await Promise.resolve(mod[fn]!(true)).catch(() => {});
        await settle();
        harvest(`失敗(${label})/${view}`, main);
      }
    }

    const shell = (await vite.ssrLoadModule("/src/shell.ts")) as {
      renderAuthGate: (gate: { kind: string }) => void;
    };
    const app = document.querySelector("#app")!;
    for (const gate of [{ kind: "portal" }, { kind: "unreachable" }]) {
      shell.renderAuthGate(gate);
      await new Promise((resolve) => setTimeout(resolve, 20));
      harvest(`authGate/${gate.kind}`, app);
    }
  } finally {
    await vite.close();
  }
  assert.deepEqual(
    [...found].map(([text, where]) => `${where}: ${text}`),
    [],
    "描画した画面に英語が残っている",
  );
  assert.deepEqual(
    [...unbranded].map(([text, where]) => `${where}: ${text}`),
    [],
    "ブランド名を AMATE にした画面に QM が残っている。文は t() を通し、t() を通らない所は brandName() を使う",
  );
});
