import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { htmlLang, languageFrom, setBrandLabel, translator, translatorFor } from "../src/i18n.ts";
import { ja } from "../src/i18n-ja.ts";
import { signInErrorHtml } from "../src/pages.ts";

test("Accept-Language selects a language we can actually serve", () => {
  assert.equal(languageFrom("ja-JP,ja;q=0.9,en;q=0.8"), "ja");
  assert.equal(languageFrom("en-US,en;q=0.9"), "en");
  assert.equal(languageFrom("de-DE,ja;q=0.3"), "ja");
  assert.equal(languageFrom("ja;q=0,en;q=0.5"), "en");
});

test("the product name in copy follows the brand label core reports, and text a caller passes in does not", () => {
  try {
    setBrandLabel("AMATE");
    assert.equal(translator("ja")("Ready to open QM"), "AMATE を開く準備ができました");
    assert.equal(translator("en")("Ready to open QM"), "Ready to open AMATE");
    assert.equal(translator("en")("{name}", { name: "QM" }), "QM");
    setBrandLabel(undefined);
    assert.equal(translator("ja")("Ready to open QM"), "QM を開く準備ができました");
  } finally {
    setBrandLabel(undefined);
  }
});

test("every dictionary entry is actually translated", () => {
  for (const [key, value] of Object.entries(ja)) {
    assert.notEqual(value, key, key);
    assert.ok(/[^ -]/.test(value), key);
  }
});

test("every placeholder in a source key survives into its translation", () => {
  for (const [key, value] of Object.entries(ja)) {
    for (const slot of key.match(/\{[a-z]+\}/g) ?? []) assert.ok(value.includes(slot), `${key} lost ${slot}`);
  }
});

test("the sign-in failure page a Japanese visitor sees is Japanese", () => {
  const page = signInErrorHtml(translatorFor("ja-JP"), htmlLang("ja-JP"), "sign-in session expired, please try again");
  assert.match(page, /<html lang="ja">/);
  assert.ok(page.includes("ログインできませんでした"));
  assert.ok(page.includes("もう一度ログインする"));
});

test("an English visitor keeps the English sign-in failure page", () => {
  const page = signInErrorHtml(translatorFor("en-GB"), htmlLang("en-GB"), "invalid sign-in state");
  assert.match(page, /<html lang="en">/);
  assert.match(page, /We couldn(?:&#39;|\u0027|')t sign you in/);
});

test("an untranslated detail string still renders rather than disappearing", () => {
  const page = signInErrorHtml(translator("ja"), "ja", "some brand new failure nobody translated");
  assert.ok(page.includes("some brand new failure nobody translated"));
});

test("English first with Japanese as a fallback serves English, not Japanese", () => {
  assert.equal(languageFrom("en-US,en;q=0.9,ja;q=0.8"), "en");
  assert.equal(languageFrom("en-GB,ja;q=0.5"), "en");
  assert.equal(languageFrom("fr-FR,en;q=0.9,ja;q=0.8"), "en");
});

test("Japanese ranked above English serves Japanese", () => {
  assert.equal(languageFrom("ja,en;q=0.9"), "ja");
  assert.equal(languageFrom("ja-JP,ja;q=0.9,en-US;q=0.8"), "ja");
});

test("a language we cannot serve falls through to the next acceptable one", () => {
  assert.equal(languageFrom("de-DE,ja;q=0.7,en;q=0.3"), "ja");
  assert.equal(languageFrom("de,fr;q=0.8"), "en");
});

test("the secret-drop proxy carries the visitor's language to core", () => {
  const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const drop = source.slice(source.indexOf("async function handleSecretDrop"));
  assert.match(
    drop.slice(0, 1200),
    /"accept-language": req\.headers\["accept-language"\]/,
    "core renders this page and only sees the headers the portal forwards",
  );
});

const UNTRANSLATABLE_REASONS = new Map([
  [
    "index.ts: `portal refusing to start: ${problems.length} misconfiguration(s)`",
    "startup check; the operator reads it in the log",
  ],
  [
    'oidc.ts: `token exchange failed: HTTP ${r.status} ${String(json.error ?? "without a reason")}`',
    "not in the catalog, so the page shows the fixed sentence; the raw text goes to the log and the denial audit row",
  ],
  [
    'oidc.ts: `token exchange failed: ${String(json.error ?? "ok:false")}`',
    "not in the catalog, so the page shows the fixed sentence; the raw text goes to the log and the denial audit row",
  ],
  [
    "oidc.ts: `pushed authorization failed: ${answer}`",
    "the sign-in page shows its fixed sentence; the raw text goes to the log only",
  ],
  [
    "oidc.ts: `pushed authorization returned no request_uri: ${answer}`",
    "the sign-in page shows its fixed sentence; the raw text goes to the log only",
  ],
  [
    'oidc.ts: `userinfo failed: HTTP ${r.status} ${r.headers.get("www-authenticate") ?? "without a reason"}`',
    "not in the catalog, so the page shows the fixed sentence; the raw text goes to the log and the denial audit row",
  ],
  [
    'oidc.ts: `userinfo failed: ${String(json.error ?? "ok:false")}`',
    "not in the catalog, so the page shows the fixed sentence; the raw text goes to the log and the denial audit row",
  ],
  [
    "oidc.ts: `${what} returned non-JSON (HTTP ${r.status})`",
    "not in the catalog, so the page shows the fixed sentence; the raw text goes to the log and the denial audit row",
  ],
  [
    "tenant-choice.ts: `company workspace lookup failed: HTTP ${r.status}`",
    "the company install and trusted sign-in routes show their fixed sentence; the raw text goes to the log only",
  ],
  [
    "tenant-choice.ts: `link workspace lookup failed: HTTP ${r.status}`",
    "the connect link and secret drop routes show their fixed unavailable sentence; the raw text goes to the log only",
  ],
  [
    "tenant-choice.ts: `workspace lookup failed: HTTP ${r.status}`",
    "not in the catalog, so the page shows the fixed sentence; the raw text goes to the log and the denial audit row",
  ],
  [
    "index.ts: `HTTP ${r.status}`",
    "core refusing a session's principal signs the session out; the text reaches only that log line",
  ],
  [
    "app-handoff.ts: `host lookup failed: HTTP ${r.status}`",
    "an app host lookup that fails answers 500; the raw text goes to the error report only",
  ],
  [
    "trusted-admin.ts: `Trusted administrator provisioning failed: HTTP ${response.status} ${await response.text()}`",
    "the trusted callback shows its fixed sentence and logs the raw text",
  ],
  [
    "trusted-admin.ts: `Self-serve workspace failed: HTTP ${response.status} ${await response.text()}`",
    "the trusted callback shows its fixed sentence and the workspace choice answers 500; the raw text goes to the log only",
  ],
  [
    'trusted-entry.ts: `Trusted provider returned ${url.searchParams.get("error")?.slice(0, 100) ?? ""}`',
    "the trusted callback shows its fixed sentence and logs the raw text",
  ],
  ["trusted-entry.ts: `Trusted OIDC requires ${field}`", "configuration check at startup"],
  ["trusted-entry.ts: `Invalid trusted OIDC ${field}`", "configuration check at startup"],
]);

function reasonsIn(file: string, source: string): { literals: string[]; templates: string[] } {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const literals: string[] = [];
  const templates: string[] = [];
  const take = (e: ts.Expression | undefined): void => {
    if (!e) return;
    if (ts.isParenthesizedExpression(e)) return take(e.expression);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) literals.push(e.text);
    else if (ts.isTemplateExpression(e)) templates.push(`${file}: ${e.getText().replace(/\s+/g, " ")}`);
    else if (ts.isBinaryExpression(e)) {
      take(e.left);
      take(e.right);
    } else if (ts.isConditionalExpression(e)) {
      take(e.whenTrue);
      take(e.whenFalse);
    }
  };
  const refusal = (n: ts.Node): boolean =>
    (ts.isFunctionDeclaration(n) && (n.name?.text ?? "").endsWith("Refusal")) ||
    (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text.endsWith("Refusal"));
  const visit = (n: ts.Node, inRefusal: boolean): void => {
    if (ts.isThrowStatement(n) && n.expression && ts.isNewExpression(n.expression)) take(n.expression.arguments?.[0]);
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "fail") take(n.arguments[0]);
    if (inRefusal && ts.isReturnStatement(n)) take(n.expression);
    ts.forEachChild(n, (c) => visit(c, inRefusal || refusal(n)));
  };
  visit(sf, false);
  return { literals, templates };
}

test("the reason walk reads a throw split across lines, a refusal's return, and a template", () => {
  const found = reasonsIn(
    "probe.ts",
    'function envRefusal() { return "outside the list"; }\nthrow new Error(\n  "split across lines",\n);\nthrow new Error(`built ${x}`);\nfail(ok ? "one" : "other");',
  );
  assert.deepEqual(found.literals.sort(), ["one", "other", "outside the list", "split across lines"]);
  assert.deepEqual(found.templates, ["probe.ts: `built ${x}`"]);
});

test("every reason a person is turned away has a translation", () => {
  const OPERATOR_ONLY = new Set(["oidc-discovery.ts"]);
  const files = readdirSync(new URL("../src/", import.meta.url).pathname).filter(
    (f) => f.endsWith(".ts") && !OPERATOR_ONLY.has(f),
  );
  const walked = files.map((f) => reasonsIn(f, readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")));
  const thrown = walked.flatMap((w) => w.literals).filter((m) => /^[a-z]/.test(m));
  assert.deepEqual(
    [...new Set(walked.flatMap((w) => w.templates))].sort(),
    [...UNTRANSLATABLE_REASONS.keys()].sort(),
    "a reason built from a template cannot have a catalog entry, so the person sees it in English. Throw a fixed sentence instead, or record it in UNTRANSLATABLE_REASONS with why no person reads it",
  );
  for (const name of OPERATOR_ONLY) {
    const text = readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
    assert.ok(
      /throw new Error\("[a-z]/.test(text),
      `${name} is excluded as operator-only, but it throws nothing in the reader-facing shape; the exclusion holds nothing and cannot be judged`,
    );
    assert.doesNotMatch(
      readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"),
      new RegExp(`signInErrorHtml\\([^)]*${name.replace(".ts", "")}`),
      `${name} is excluded as operator-only, so nothing it throws may reach signInErrorHtml`,
    );
  }
  assert.ok(
    files.length >= 10,
    `only ${files.length} sources walked; the walk has lost them and a message can hide in the one it skipped`,
  );
  assert.ok(thrown.length > 5, "these are the messages signInErrorHtml shows the person verbatim");
  const untranslated = thrown.filter((m) => !Object.hasOwn(ja, m));
  assert.deepEqual(untranslated, [], "a refused sign-in explains itself in the reader's language or not at all");

  assert.match(
    readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"),
    /signInErrorHtml\(t, lang, t\(hasTranslation\(detail\) \? detail : "sign-in failed"\)\)/,
    "the detail must go through the catalog, and a detail the catalog lacks must not reach the page in English",
  );
});

test("a key that names an Object prototype member is not mistaken for a translation", () => {
  for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "__proto__"]) {
    assert.equal(
      translator("ja")(name),
      name,
      `translator returned the inherited ${name} instead of the source text — the catalog is a plain ` +
        `object literal, so a bare index reaches Object.prototype and hands a function to the renderer.`,
    );
  }
});

test("a language that names an Object prototype member falls back to the source text", () => {
  for (const code of ["constructor", "toString", "valueOf", "__proto__"]) {
    assert.equal(
      translator(code)("Sign in"),
      "Sign in",
      `translator(${code}) reached Object.prototype for the dictionary instead of falling back`,
    );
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
