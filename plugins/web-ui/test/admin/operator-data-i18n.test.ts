import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test, { after, before, describe } from "node:test";
import { PATTERNS, READ_BACK_BY_THE_APP, TRANSLATABLE_ATTRIBUTES } from "../../src/admin/i18n.ts";
import { ja } from "../../src/admin/i18n-ja.ts";
import { mountPage } from "./fixture.ts";
import { FEATURES } from "../../../../src/feature-flags.ts";

const ADMIN = new URL("../../src/admin/", import.meta.url);
const adminSource = [
  ...readdirSync(ADMIN)
    .filter((file) => file.endsWith(".ts") && !file.startsWith("i18n"))
    .map((file) => readFileSync(new URL(file, ADMIN), "utf8")),
  readFileSync(new URL("../../src/spend.ts", import.meta.url), "utf8"),
  readFileSync(new URL("../../src/ui.ts", import.meta.url), "utf8"),
]
  .join("\n")
  .replace(/\s+/g, " ");
const keysNoScreenSays = Object.keys(ja).filter(
  (key) => /^[A-Za-z]+( [A-Za-z]+)*$/.test(key) && !adminSource.includes(key),
);
const OPERATOR_TEXT = keysNoScreenSays.find((key) => key.length > 4)!;
const OPERATOR_WORD = keysNoScreenSays.find((key) => key.length <= 4)!;

const CLOSED_SET_VALUES: Record<string, unknown> = {
  status: "active",
  mode: "standing",
  kind: "broker",
  type: "user",
  role: "org_admin",
  onboarding: "completed",
  securityPosture: "strict",
  sharingPosture: "open",
  sharingPostureOverride: "open",
  source: "broker",
  fidelity: "domain",
  decision: "act",
  transport: "anthropic",
  tone: "ok",
  inherited: false,
  trustTier: "third-party",
  provider: "github",
  harnessId: "claude",
  schedule: "0 9 * * 1",
  featureFlags: Object.entries(FEATURES).map(([featureName, feature]) => ({ featureName, ...feature })),
};
const NESTED_CLOSED_SET_VALUES: Record<string, Record<string, unknown>> = {
  commandPolicy: { mode: "denylist" },
  decisions: {},
};
const ABSENT_WHEN_EMPTY = /(Override|Policy)$/;
const NUMERIC_FIELD =
  /^(ts|total|count|limit|offset|size|bytes|at|version|standing|[a-z][a-zA-Z]*(At|Ms|Count|Bytes|Total|Seq|Version|Usd))$/;
const LIST_FIELD = /(?<![su])s$|Options$|List$|History$|^(list|catalog|standard|ackEmoji)$/;
const ARRAY_METHODS = new Set([
  "map",
  "forEach",
  "filter",
  "some",
  "every",
  "find",
  "findIndex",
  "flatMap",
  "reduce",
  "join",
  "slice",
  "includes",
  "indexOf",
  "sort",
  "concat",
  "at",
  "flat",
  "findLast",
  "toSorted",
]);
const LEGACY_HTML_METHODS = new Set([
  "anchor",
  "big",
  "blink",
  "bold",
  "fixed",
  "fontcolor",
  "fontsize",
  "italics",
  "link",
  "small",
  "strike",
  "sub",
  "sup",
]);
const RENDERED_DATE =
  /\d{4}\/\d{1,2}\/\d{1,2}(?: \d{1,2}:\d{2}(?::\d{2})?)?|\d{4}-\d{2}-\d{2}|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}(?:,? \d{1,2}:\d{2}(?::\d{2})?(?: [AP]M)?)?/g;
const WRONG_TYPE_MARKS = /\bundefined\b|\bNaN|Invalid Date|\[object |function \(/;
const RENDERER_PROTOCOL = new Set(["nodeType", "node", "cls", "badge", "badges", "action", "raw", "then", "toJSON"]);

function operatorRecord(fields: Record<string, unknown> = {}, text: string, depth = 0, empty = false): any {
  const items = () =>
    empty || depth > 3 ? [] : [operatorRecord({}, text, depth + 1), operatorRecord({}, text, depth + 1)];
  return new Proxy(
    { ...fields },
    {
      get(target, prop) {
        if (prop === Symbol.toPrimitive) return () => text;
        if (typeof prop === "symbol") return (target as any)[prop];
        if (Object.hasOwn(target, prop)) return (target as any)[prop];
        if (RENDERER_PROTOCOL.has(prop) || prop.startsWith("_") || prop.startsWith("$")) return undefined;
        if (prop === "constructor") return Object;
        if (prop === "toString" || prop === "valueOf") return () => text;
        if (prop === "length") return empty ? 0 : 2;
        if (ARRAY_METHODS.has(prop)) {
          const list = items();
          return (list as any)[prop].bind(list);
        }
        if (typeof (String.prototype as any)[prop] === "function" && !LEGACY_HTML_METHODS.has(prop))
          return (String.prototype as any)[prop].bind(text);
        if (empty && ABSENT_WHEN_EMPTY.test(prop)) return null;
        if (Object.hasOwn(NESTED_CLOSED_SET_VALUES, prop))
          return operatorRecord(NESTED_CLOSED_SET_VALUES[prop], text, depth + 1, empty);
        if (NUMERIC_FIELD.test(prop)) return empty ? 0 : 3;
        if (Object.hasOwn(CLOSED_SET_VALUES, prop)) return CLOSED_SET_VALUES[prop];
        if (/(^s|S)copeId$/.test(prop)) return "personal:" + text;
        if (/(Url|URL|^url|^href)$/.test(prop)) return "https://example.com/" + text;
        if (/^(id|name|title|label|key|model)$|Id$|Name$/.test(prop)) return text;
        if (prop === "candidates") return text + " eyes";
        if (LIST_FIELD.test(prop) || prop === text) return items();
        if (/By[A-Z]\w*$/.test(prop))
          return new Proxy({}, { get: (_, key) => (typeof key === "string" ? items() : undefined) });
        return depth > 5 ? text : operatorRecord({}, text, depth + 1, empty);
      },
    },
  );
}

const RESPONSES: Record<string, (text: string) => unknown> = {
  "/me": () => ({ org: "acme", principal: "alice@example.com", permissions: ["inbox"], isAdmin: true }),
  "/connector-catalog": () => ({
    catalog: [
      {
        provider: "github",
        configured: true,
        redirectPath: "github",
        scopes: ["repo"],
        setupGuide: {
          url: "https://github.com/settings/developers",
          console: "GitHub",
          steps: ["Create an OAuth app."],
        },
      },
    ],
  }),
  "/sessions": (text) =>
    operatorRecord(
      {
        totalByCategory: { conversation: 3, background: 3 },
        totalByType: { cron: 1 },
        sessions: [
          operatorRecord({ delivered: 0 }, text),
          operatorRecord({ delivered: 1 }, text),
          operatorRecord({ category: "background", origin: operatorRecord({ kind: "cron" }, text, 1) }, text),
          operatorRecord({ category: "background" }, text),
        ],
      },
      text,
    ),
  "/ambient-judgments": (text) =>
    operatorRecord(
      { judgments: ["act", "ignore", "fastlane"].map((decision) => operatorRecord({ decision }, text)) },
      text,
    ),
  "/ack-emoji-picks": (text) =>
    operatorRecord({ picks: ["picked", "declined"].map((outcome) => operatorRecord({ outcome }, text)) }, text),
  "/crons": (text) =>
    operatorRecord(
      {
        crons: [
          operatorRecord({ archived: false, enabled: true }, text),
          operatorRecord({ archived: false, enabled: false }, text),
          operatorRecord({ archived: true, enabled: false }, text),
        ],
      },
      text,
    ),
  "/scopes/org:acme": (text) =>
    operatorRecord(
      {
        baseModelDefault: text,
        baseModelOptions: [{ id: text }],
        modelCatalog: {
          [text]: { id: text, name: text, label: text, buttonLabel: text, provider: "openai", api: "openai-responses" },
        },
        runtime: null,
        cronRuntime: null,
        subagentRuntime: null,
        fallbackRuntime: null,
        memoryEmbeddingModel: text,
        memoryEmbeddingOptions: [{ id: text + text, name: text, provider: "qm:gateway" }],
        channelHeaderPinDefault: true,
        ackEmoji: [text],
        branding: operatorRecord({}, text, 1),
        appHandle: text,
        featureFlags: CLOSED_SET_VALUES.featureFlags,
      },
      text,
    ),
  "/spend": (text) => spendReport(text),
  "/api/spend": (text) => spendReport(text),
};
const EMPTY_RESPONSES: Record<string, (text: string) => unknown> = {
  "/spend": (text) => spendReport(text, true),
  "/api/spend": (text) => spendReport(text, true),
};

function spendReport(text: string, empty = false) {
  const days = empty ? [] : ["2026-09-01", "2026-09-02", "2026-09-03"];
  return operatorRecord(
    {
      window: { from: "2026-09-01", to: "2026-09-04", bucket: "day" },
      series: days.map((day) => operatorRecord({ day }, text)),
    },
    text,
    0,
    empty,
  );
}

type Screen = { translated: string[]; shown: number; failures: string[]; english: string[] };

async function boot(text: string, empty = false) {
  const handed = new Map<string, unknown>();
  const routes = new Proxy(
    {},
    {
      get(_, key) {
        if (typeof key !== "string" || !key.startsWith("GET ")) return undefined;
        return (request: { path: string }) => {
          const token = "response-" + handed.size;
          const path = decodeURIComponent(request.path);
          const respond = (empty ? EMPTY_RESPONSES : RESPONSES)[path];
          handed.set(JSON.stringify(token), (respond ?? ((t: string) => operatorRecord({}, t, 0, empty)))(text));
          return token;
        };
      },
    },
  );
  const failures: string[] = [];
  const page = await mountPage("/settings/governance?scope=org%3Aacme", routes, {
    setup(window) {
      window.localStorage.setItem("language", "ja");
      window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      window.structuredClone = (value: unknown) => value;
      window.addEventListener("unhandledrejection", (event: any) =>
        failures.push(String(event.reason?.stack ?? event.reason)),
      );
      window.addEventListener("error", (event: any) => failures.push(String(event.error?.stack ?? event.message)));
      const parse = window.JSON.parse;
      window.JSON.parse = (body: string, ...rest: unknown[]) =>
        handed.has(body) ? handed.get(body) : parse(body, ...rest);
    },
  });
  const { window, document } = page;
  const settle = () => page.settle(20);
  const reported = new WeakSet<object>();
  const where = (element: Element | null) => {
    const path: string[] = [];
    for (let e = element; e && e !== document.body && path.length < 4; e = e.parentElement)
      path.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + [...e.classList].map((c) => "." + c).join(""));
    return path.join(" > ");
  };
  const localizerRuns = async () => {
    const canary = document.createElement("p");
    canary.textContent = OPERATOR_TEXT;
    page.host.append(canary);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const ran = canary.textContent === ja[OPERATOR_TEXT];
    canary.remove();
    return ran;
  };
  await settle();
  return {
    localizerRuns,
    close: () => page.close(),
    shownText: (selector: string) =>
      [...document.querySelectorAll(selector)].map((element) =>
        (element.textContent ?? "").replace(/\s+/g, " ").trim(),
      ),
    async expand(selector: string) {
      const button = document.querySelector<HTMLButtonElement>(selector);
      assert.ok(button, `${selector} is not on the screen`);
      if (button.getAttribute("aria-expanded") !== "true") button.click();
      await settle();
    },
    async visit(path: string, openFirstRow: boolean): Promise<Screen> {
      const seen = failures.length + page.jsdomErrors.length;
      const explicit = path.includes("scope=") ? path : path + (path.includes("?") ? "&" : "?") + "scope=org%3Aacme";
      window.history.pushState(null, "", "/settings/" + explicit);
      await page.mount();
      await settle();
      if (openFirstRow) {
        const row = document.querySelector<HTMLElement>("tr.openable, .dense-row");
        assert.ok(row, `/${path} rendered no row to open`);
        row.click();
        await settle();
      }
      const translated: string[] = [];
      const english = new Set<string>();
      const untranslated = (value: string | null, element: Element | null, kept = READ_BACK_BY_THE_APP) => {
        const line = (value ?? "").replace(RENDERED_DATE, "").trim().replace(/\s+/g, " ");
        if (!line || WRONG_TYPE_MARKS.test(line)) return;
        if (!element || element.closest(`${kept}, script, style`)) return;
        const pieces = (line.includes(text) || /[぀-ヿ一-鿿]/.test(line) ? line.split(" · ") : [line])
          .map((piece) => piece.replaceAll(text, "¤").replace(/\S*¤\S*/g, "¤"))
          .filter((piece) => !countSlot(piece, text));
        for (const copy of pieces) if (OPERATOR_FRAMES.has(copy)) framesShown.add(copy);
        for (const copy of pieces.filter((piece) => !OPERATOR_FRAMES.has(piece)))
          if (/[A-Za-z]{3}/.test(copy) && !/[぀-ヿ一-鿿]/.test(copy)) english.add(copy);
      };
      let shown = 0;
      const walker = document.createTreeWalker(
        document.body,
        window.NodeFilter.SHOW_ELEMENT | window.NodeFilter.SHOW_TEXT,
      );
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === window.Node.TEXT_NODE) {
          if (["SCRIPT", "STYLE"].includes(node.parentElement?.tagName ?? "")) continue;
          const value = node.nodeValue ?? "";
          untranslated(value, node.parentElement);
          if (value.includes(text)) shown++;
          if ((value.includes(ja[text]!) || value.trim() === ja[text]) && !reported.has(node)) {
            reported.add(node);
            translated.push(where(node.parentElement));
          }
        } else
          for (const attribute of (node as Element).attributes) {
            if (TRANSLATABLE_ATTRIBUTES.includes(attribute.name))
              untranslated(attribute.value, node as Element, "[data-i18n-skip]");
            if (attribute.value.includes(ja[text]!) && !reported.has(attribute)) {
              reported.add(attribute);
              translated.push(`${where(node as Element)} [${attribute.name}]`);
            }
          }
      }
      return {
        translated,
        shown,
        failures: [...failures, ...page.jsdomErrors].slice(seen),
        english: [...english],
      };
    },
  };
}

const STATES = [
  "governance",
  "governance?scope=personal%3Aalice%40example.com",
  "models",
  "credentials",
  "connectors",
  "slack-settings",
  "customize",
  "customize?scope=personal%3Aalice%40example.com",
  "users",
  "user?principal=bob%40example.com",
  "keychain",
  "onboarding",
  "history",
  "history?kind=cron",
  "history?kind=background",
  "history?scope=personal%3Aalice%40example.com",
  "history/s/session-1",
  "judgments",
  "judgments?jid=J1",
  "ackemoji",
  "ackemoji?jid=J1",
  "errors",
  "errors?scope=personal%3Aalice%40example.com",
  "audit",
  "audit?scope=personal%3Aalice%40example.com",
  "egress",
  "egress?scope=personal%3Aalice%40example.com",
  "spend",
  "my-spend",
  "files",
  "files?scope=personal%3Aalice%40example.com",
  "skills",
  "skills?scope=personal%3Aalice%40example.com",
  "memory",
  "memory?scope=personal%3Aalice%40example.com",
  "deployments",
  "deployments?scope=personal%3Aalice%40example.com",
  "crons",
  "crons?scope=personal%3Aalice%40example.com",
];
const OPENED_STATES = ["history", "crons", "judgments", "ackemoji"];

test("the stand-in operator text is a live dictionary key that no admin screen says itself", () => {
  assert.ok(OPERATOR_TEXT && OPERATOR_TEXT.length > 4 && ja[OPERATOR_TEXT], "no long unused dictionary key left");
  assert.ok(OPERATOR_WORD && OPERATOR_WORD.length <= 4 && ja[OPERATOR_WORD], "no short unused dictionary key left");
});

const countSlot = (piece: string, text: string) =>
  piece.includes("¤") &&
  PATTERNS.ja!.some(
    ([pattern]) =>
      !new RegExp(pattern).test(piece.replaceAll("¤", text)) && new RegExp(pattern).test(piece.replaceAll("¤", "3")),
  );
const englishCopy = new Set<string>();
const OPERATOR_FRAMES = new Map<string, string>([
  [
    "Open ¤",
    "a verb and a name; a pattern would also translate an operator's own text that starts with Open; it stays English on the Japanese screen",
  ],
  ["client ¤", "an OAuth client id badge; the word names the kind of id"],
]);
const framesShown = new Set<string>();
const RECORDED = new URL("./untranslated-admin-copy.json", import.meta.url);

for (const text of [OPERATOR_TEXT, OPERATOR_WORD]) {
  describe(`operator text ${JSON.stringify(text)}`, () => {
    let admin: Awaited<ReturnType<typeof boot>>;
    before(async () => {
      admin = await boot(text);
    });
    after(() => admin.close());
    test("the Japanese localizer runs over the admin page", async () => {
      assert.ok(await admin.localizerRuns());
    });
    for (const [path, open] of [
      ...STATES.map((p) => [p, false] as const),
      ...OPENED_STATES.map((p) => [p, true] as const),
    ]) {
      test(`stays untranslated on /settings/${path}${open ? " after opening the first row" : ""}`, async () => {
        const screen = await admin.visit(path, open);
        if (text === OPERATOR_TEXT) for (const copy of screen.english) englishCopy.add(copy);
        assert.deepEqual(screen.failures, [], "the screen failed while rendering the stand-in data");
        assert.ok(screen.shown > 0, "the screen rendered none of the stand-in operator data");
        assert.deepEqual(screen.translated, [], "operator data was translated where it rendered");
      });
    }
    if (text === OPERATOR_TEXT) {
      test("each feature flag's hint shows in Japanese once the flag is chosen", async () => {
        await admin.visit("customize", false);
        for (const [featureName, feature] of Object.entries(FEATURES)) {
          await admin.expand(`[data-flag="${featureName}"]`);
          assert.deepEqual(
            admin.shownText(".feature-flag-editor > .hint"),
            "hint" in feature ? [ja[feature.hint]] : [],
            `${featureName} hint is not its Japanese translation from src/admin/i18n-ja.ts`,
          );
        }
      });
      test("every recorded frame around operator data still renders", () => {
        assert.deepEqual(
          [...OPERATOR_FRAMES.keys()].filter((frame) => !framesShown.has(frame)),
          [],
          "OPERATOR_FRAMES names a frame no screen renders any more; remove it",
        );
      });
      test("the English copy left on these screens is exactly the recorded list", () => {
        const recorded = new Set<string>(JSON.parse(readFileSync(RECORDED, "utf8")));
        const appeared = [...englishCopy].filter((copy) => !recorded.has(copy)).sort();
        const gone = [...recorded].filter((copy) => !englishCopy.has(copy)).sort();
        assert.deepEqual(appeared, [], "new English copy on an admin screen: translate it in src/admin/i18n-ja.ts");
        assert.deepEqual(gone, [], "no longer English: remove it from test/admin/untranslated-admin-copy.json");
      });
    }
  });
}

describe("every admin screen with nothing to show", () => {
  let admin: Awaited<ReturnType<typeof boot>>;
  const emptyEnglish = new Map<string, string>();
  before(async () => {
    admin = await boot(OPERATOR_TEXT, true);
  });
  after(() => admin.close());
  for (const path of STATES)
    test(`renders its empty state on /settings/${path} without failing`, async () => {
      const screen = await admin.visit(path, false);
      for (const copy of screen.english) if (!emptyEnglish.has(copy)) emptyEnglish.set(copy, path);
      assert.deepEqual(screen.failures, [], "the screen failed while rendering empty data");
    });
  test("an empty screen says nothing in English that is not on the recorded list", () => {
    const recorded = new Set<string>(JSON.parse(readFileSync(RECORDED, "utf8")));
    const appeared = [...emptyEnglish]
      .filter(([copy]) => !recorded.has(copy))
      .map(([copy, path]) => `/settings/${path}: ${copy}`)
      .sort();
    assert.deepEqual(appeared, [], "an empty admin screen shows English; translate it in src/admin/i18n-ja.ts");
  });
});
