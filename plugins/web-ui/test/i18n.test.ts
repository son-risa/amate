import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function withLocale(language: string, stored: string | null, fn: () => void): void {
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const store = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const doc = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { language }, configurable: true });
  refreshLanguage();
  Object.defineProperty(globalThis, "localStorage", {
    value: { getItem: () => stored },
    configurable: true,
  });
  try {
    fn();
  } finally {
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete (globalThis as Record<string, unknown>).navigator;
    if (store) Object.defineProperty(globalThis, "localStorage", store);
    else delete (globalThis as Record<string, unknown>).localStorage;
    if (doc) Object.defineProperty(globalThis, "document", doc);
    else delete (globalThis as Record<string, unknown>).document;
    refreshLanguage();
  }
}

const { t, refreshLanguage } = await import("../src/i18n.ts");
const { ja } = await import("../src/i18n-ja.ts");

test("a Japanese browser sees Japanese", () => {
  withLocale("ja-JP", null, () => {
    assert.equal(t("Projects"), "プロジェクト");
    assert.equal(t("Sign out"), "ログアウト");
  });
});

test("a browser in any other language keeps the English source text", () => {
  for (const language of ["en-US", "de-DE", "fr", "zh-CN"]) {
    withLocale(language, null, () => assert.equal(t("Projects"), "Projects", language));
  }
});

test("an untranslated key falls back to its English source text", () => {
  withLocale("ja-JP", null, () => {
    assert.equal(t("Some string nobody translated yet"), "Some string nobody translated yet");
  });
});

test("the inbox's default mail loop shows its name in the reader's language, and a name the user chose stays", async () => {
  const { loopName } = await import("../src/loop-name.ts");
  withLocale("ja-JP", null, () => {
    assert.equal(loopName({ name: "Email", source: "gmail" }), "メール");
    assert.equal(loopName({ name: "Email", sources: ["gmail"] }), "メール");
    assert.equal(loopName({ name: "Email", source: "slack" }), "Email");
    assert.equal(loopName({ name: "顧客のメール", source: "gmail" }), "顧客のメール");
    assert.equal(loopName({ name: "Slack", source: "slack" }), "Slack");
  });
  withLocale("en-US", null, () => assert.equal(loopName({ name: "Email", source: "gmail" }), "Email"));
});

test("a stored language preference overrides the browser", () => {
  withLocale("en-US", "ja", () => assert.equal(t("Projects"), "プロジェクト"));
  withLocale("ja-JP", "en", () => assert.equal(t("Projects"), "Projects"));
});

test("every entry in the dictionary is actually translated", () => {
  for (const [key, value] of Object.entries(ja)) {
    assert.notEqual(value, key, key);
    assert.ok(/[^\u0000-\u007F]/.test(value), key);
  }
});

test("a storage shim without getItem falls back to the browser language", () => {
  const store = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "document", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { language: "ja-JP" }, configurable: true });
  refreshLanguage();
  try {
    assert.equal(t("Projects"), "プロジェクト");
  } finally {
    if (store) Object.defineProperty(globalThis, "localStorage", store);
    else delete (globalThis as Record<string, unknown>).localStorage;
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete (globalThis as Record<string, unknown>).navigator;
    delete (globalThis as Record<string, unknown>).document;
    refreshLanguage();
  }
});

test("storage that throws on access never breaks a render", () => {
  const store = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "document", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "localStorage", {
    get() {
      throw new Error("SecurityError");
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, "navigator", { value: { language: "ja-JP" }, configurable: true });
  refreshLanguage();
  try {
    assert.equal(t("Projects"), "プロジェクト");
  } finally {
    if (store) Object.defineProperty(globalThis, "localStorage", store);
    else delete (globalThis as Record<string, unknown>).localStorage;
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete (globalThis as Record<string, unknown>).navigator;
    delete (globalThis as Record<string, unknown>).document;
    refreshLanguage();
  }
});

test("outside a browser the source text is used, whatever the host locale is", () => {
  assert.equal(typeof document, "undefined");
  assert.equal(t("Projects"), "Projects");
});

test("the language is resolved once, not on every single t() call", () => {
  const store = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const doc = Object.getOwnPropertyDescriptor(globalThis, "document");
  let reads = 0;
  Object.defineProperty(globalThis, "document", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { language: "ja-JP" }, configurable: true });
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem() {
        reads += 1;
        return null;
      },
    },
    configurable: true,
  });
  refreshLanguage();
  try {
    for (let i = 0; i < 500; i += 1) t("Projects");
    assert.equal(
      reads,
      1,
      `storage was read ${reads} times — a synchronous read per t() call costs more than the render`,
    );
    assert.equal(t("Projects"), "プロジェクト", "caching must not change what is rendered");
  } finally {
    if (store) Object.defineProperty(globalThis, "localStorage", store);
    else delete (globalThis as Record<string, unknown>).localStorage;
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete (globalThis as Record<string, unknown>).navigator;
    if (doc) Object.defineProperty(globalThis, "document", doc);
    else delete (globalThis as Record<string, unknown>).document;
    refreshLanguage();
  }
});

test("a language change in another tab invalidates the cached resolution", () => {
  const source = readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /addEventListener\("storage"/,
    "a cache with no invalidation path strands the user in the old language",
  );
  assert.match(source, /event\.key === "language"/);
});

test("the shipped shell says lang=en; a Japanese session corrects it", () => {
  const shell = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(shell, /<html lang="en">/, "the static shell cannot know who is about to load it");

  const root: { lang: string } = { lang: "en" };
  const doc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const store = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "document", { value: { documentElement: root }, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { language: "ja-JP" }, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null }, configurable: true });
  refreshLanguage();
  try {
    t("Projects");
    assert.equal(root.lang, "ja", "a screen reader and the browser's own UI follow this attribute");
  } finally {
    if (doc) Object.defineProperty(globalThis, "document", doc);
    else delete (globalThis as Record<string, unknown>).document;
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete (globalThis as Record<string, unknown>).navigator;
    if (store) Object.defineProperty(globalThis, "localStorage", store);
    else delete (globalThis as Record<string, unknown>).localStorage;
    refreshLanguage();
  }
});

test("a key that names an Object prototype member is not mistaken for a translation", () => {
  withLocale("ja-JP", null, () => {
    for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "__proto__"]) {
      assert.equal(
        t(name),
        name,
        `t() returned the inherited ${name} instead of the source text — the catalog is a plain ` +
          `object literal, so a bare index reaches Object.prototype and hands a function to the renderer.`,
      );
    }
  });
});

test("a stored language that names an Object prototype member falls back to the source text", () => {
  for (const code of ["constructor", "toString", "valueOf", "__proto__"]) {
    withLocale("en-US", code, () => {
      assert.equal(
        t("Projects"),
        "Projects",
        `a stored language of ${code} reached Object.prototype instead of falling back`,
      );
    });
  }
});

test("the catalog has no prototype, so a key that names an Object member cannot resolve", () => {
  assert.equal(
    Object.getPrototypeOf(ja),
    null,
    "the catalog grew a prototype — every Object.prototype member would answer as a translation",
  );
  for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    assert.equal(ja[name], undefined, `${name} resolved through the prototype instead of reading as untranslated`);
  }
});

test("the account is named as name (email) in both languages, and an email is never repeated", async () => {
  const { accountLabel } = await import("../src/account-label.ts");
  const named = { user: "taro@example.com", displayName: " Taro Yamada " };
  withLocale("en-US", null, () => {
    assert.equal(accountLabel(named), "Taro Yamada (taro@example.com)");
  });
  withLocale("ja-JP", null, () => {
    assert.equal(accountLabel(named), "Taro Yamada（taro@example.com）");
    assert.equal(accountLabel({ user: "demo@example.com", displayName: null }), "demo@example.com");
    assert.equal(accountLabel({ user: "demo@example.com", displayName: "demo@example.com" }), "demo@example.com");
    assert.equal(accountLabel({ user: "U012ABC", displayName: "Taro Yamada" }), "Taro Yamada");
    assert.equal(accountLabel({ user: "U012ABC", displayName: "" }), "U012ABC");
    assert.equal(accountLabel(null), "");
  });
});

test("the fork origin row and its show and hide toggle are written in the screen's language", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!doctype html><main></main>");
  Object.defineProperty(globalThis, "document", { configurable: true, value: dom.window.document });
  const [{ render }, { forkOriginView }] = await Promise.all([import("lit"), import("../src/fork-origin.ts")]);
  const host = dom.window.document.querySelector("main")!;
  const view = (expanded: boolean) => ({ title: "元", messageCount: 2, expanded, navigate() {}, toggle() {} });
  const shown = (language: string) => {
    const texts: string[] = [];
    for (const expanded of [false, true]) {
      let template: ReturnType<typeof forkOriginView> | undefined;
      withLocale(language, null, () => {
        template = forkOriginView(view(expanded));
      });
      Object.defineProperty(globalThis, "document", { configurable: true, value: dom.window.document });
      render(template, host);
      texts.push((host.textContent ?? "").replace(/\s+/g, " ").trim());
    }
    return texts;
  };
  try {
    assert.deepEqual(shown("ja-JP"), ["分岐元 元· メッセージ 2 件 表示", "分岐元 元· メッセージ 2 件 隠す"]);
    assert.deepEqual(shown("en-US"), ["Forked from 元· 2 messages show", "Forked from 元· 2 messages hide"]);
  } finally {
    delete (globalThis as Record<string, unknown>).document;
    dom.window.close();
  }
});
