import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { htmlLang, languageFrom, supportedLanguage, translator, translatorFor } from "../src/util/i18n.ts";
import { ja } from "../src/util/i18n-ja.ts";
import { ERROR_MESSAGES } from "../src/util/error-messages.ts";
import { appShellHtml } from "../src/deploy/app-shell.ts";
import { approvalMessage, channelWelcomeMessage } from "../src/slack/lib.ts";
import { approvalOriginBlock } from "../src/slack/approval-cards.ts";
import { slackPluginConfigFromEnv } from "../src/slack/config.ts";
import { resolveBranding } from "../src/resolution/branding.ts";
import { withTenant } from "../src/tenants/context.ts";
import { scopeId } from "../src/types.ts";
import { TEST_TENANT } from "./support/test-tenant-id.ts";

test("Accept-Language selects a language we can actually serve", () => {
  assert.equal(languageFrom("ja-JP,ja;q=0.9,en;q=0.8"), "ja");
  assert.equal(languageFrom("en-US,en;q=0.9"), "en");
  assert.equal(languageFrom("de-DE,ja;q=0.3"), "ja");
  assert.equal(languageFrom("ja;q=0,en;q=0.5"), "en");
  assert.equal(languageFrom(undefined), "en");
});

test("every dictionary entry is actually translated", () => {
  for (const [key, value] of Object.entries(ja)) {
    assert.notEqual(value, key, key);
    assert.ok(/[^\x00-\x7F]/.test(value), key);
  }
});

test("every placeholder in a source key survives into its translation", () => {
  for (const [key, value] of Object.entries(ja)) {
    for (const slot of key.match(/\{[a-z]+\}/g) ?? []) assert.ok(value.includes(slot), `${key} lost ${slot}`);
  }
});

test("an untranslated key falls back to its English source text", () => {
  assert.equal(translator("ja")("Nothing translated this"), "Nothing translated this");
});

test("the deployed-app shell follows the visitor's language and tags the document", () => {
  const opts = { slug: "demo", portalUrl: "https://portal.test", path: "/" };
  const jaShell = appShellHtml({ ...opts, t: translatorFor("ja-JP"), lang: htmlLang("ja-JP") });
  assert.match(jaShell, /<html lang="ja">/);
  assert.ok(jaShell.includes("再読み込み"));
  assert.ok(jaShell.includes("バーを隠す"));

  const enShell = appShellHtml({ ...opts, t: translatorFor("en-US"), lang: htmlLang("en-US") });
  assert.match(enShell, /<html lang="en">/);
  assert.ok(enShell.includes("Reload"));
});

test("copy embedded in client-side script is server-interpolated, never left as a t() call", () => {
  const source = readFileSync(new URL("../src/api/routes/apps.ts", import.meta.url), "utf8");
  const scripts = source.match(/<script>[\s\S]*?<\/script>/g) ?? [];
  assert.ok(scripts.length > 0, "the gate page still embeds a script");
  for (const script of scripts) {
    assert.doesNotMatch(
      script.replace(/\$\{[^}]*\}/g, ""),
      /\bt\(/,
      "a t() call survived into browser JS, where t is undefined",
    );
  }
});

test("a value that is already escaped is never escaped again through t()", () => {
  for (const file of ["../src/api/routes/secret-drop.ts", "../src/api/routes/apps.ts", "../src/deploy/app-shell.ts"]) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    const preEscaped = [...text.matchAll(/const (\w+) = escapeHtml\(/g)].map((m) => m[1] ?? "");
    for (const call of text.matchAll(/escapeHtml\(\s*t\(([^;]*?)\)\)/g)) {
      const args = call[1] ?? "";
      for (const name of preEscaped) {
        assert.ok(
          !new RegExp(`\\b${name}\\b`).test(args),
          `${file}: ${name} is escaped at its definition and again inside t() — "R&D" would render as "R&amp;D"`,
        );
      }
    }
  }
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

test("the Slack surface renders its own strings in the configured language", () => {
  const ja = translator("ja");
  const en = translator("en");

  assert.match(channelWelcomeMessage(ja, undefined), /エージェント/);
  assert.match(channelWelcomeMessage(en, undefined), /^Hi! I'm the agent/);
  assert.ok(channelWelcomeMessage(ja, "https://example.test/c").includes("https://example.test/c"));

  const card = approvalMessage(ja, [{ requestId: "r1", command: "rm -rf /", reason: "destructive" }]);
  assert.match(card.text, /検出理由/);
  const labels = JSON.stringify(card.blocks);
  assert.match(labels, /"許可"/);
  assert.match(labels, /"辞退"/);
  assert.ok(labels.includes("rm -rf /"), "the command itself is never translated");
});

test("a language qm cannot serve falls back to English rather than showing keys", () => {
  const de = translator("de");
  assert.equal(channelWelcomeMessage(de, undefined), channelWelcomeMessage(translator("en"), undefined));
});

test("the Slack plugin reads its language from DEFAULT_LANGUAGE", () => {
  const base = { SLACK_BOT_TOKEN: "xoxb-t", SLACK_APP_TOKEN: "xapp-t" };
  assert.equal(slackPluginConfigFromEnv({ ...base, DEFAULT_LANGUAGE: "ja" })?.language, "ja");
  assert.equal(slackPluginConfigFromEnv(base)?.language, undefined);
});

test("a configured language is normalized the way Accept-Language is", () => {
  assert.equal(supportedLanguage("ja"), "ja");
  assert.equal(supportedLanguage("ja-JP"), "ja", "a region tag still selects the ja catalog");
  assert.equal(supportedLanguage("JA"), "ja");
  assert.equal(supportedLanguage("de"), "en", "a catalog we do not have falls back to the source language");
  assert.equal(supportedLanguage(undefined), "en");
  assert.equal(supportedLanguage("  "), "en");
});

function sourceFiles(): URL[] {
  const files: URL[] = [];
  const walk = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith(".ts") && !/^(?:i18n(?:-ja)?|error-messages)\.ts$/.test(entry.name))
        files.push(child);
    }
  };
  walk(new URL("../src/", import.meta.url));
  walk(new URL("../plugins/chassis/src/", import.meta.url));
  return files;
}

test("every ja entry is reachable from some surface — a dead key is a translation nobody sees", () => {
  const files = sourceFiles();
  assert.ok(files.length >= 520, `only ${files.length} sources walked; the walk has lost them`);
  const collapsed = files
    .map((f) => readFileSync(f, "utf8"))
    .join("\n")
    .replace(/\s+/g, " ");
  const shown = shownTexts().texts;
  for (const [code, sentence] of Object.entries(ERROR_MESSAGES))
    if (collapsed.includes(JSON.stringify(code))) shown.add(sentence);
  const unused = Object.keys(ja).filter(
    (key) =>
      !collapsed.includes(`t( "${key}"`) &&
      !collapsed.includes(`t("${key}"`) &&
      !collapsed.includes(`t( '${key}'`) &&
      !collapsed.includes(`t('${key}'`) &&
      !collapsed.includes(`message: ${JSON.stringify(key)}`) &&
      !shown.has(key),
  );
  assert.deepEqual(
    unused,
    [],
    "these ja keys are never passed to t() — the English literal renders instead. Both directions of this gate now walk the same files, so a key can no longer be live for one and dead for the other",
  );
});

test("every key passed to t() has a ja translation — a missing key renders English to a Japanese reader", () => {
  const files = sourceFiles();
  const pattern = /\bt\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g;
  const used = new Set<string>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(pattern)) {
      const key = (match[1] ?? match[2])?.replace(/\\"/g, '"').replace(/\\'/g, "'");
      if (key) used.add(key);
    }
  }
  const missing = [...used].filter((key) => !Object.prototype.hasOwnProperty.call(ja, key)).sort();
  assert.deepEqual(missing, [], "these t() keys have no ja entry");
});

const shownTextShapes: Array<{ name: string; pattern: string; only?: RegExp }> = (() => {
  const block = String.raw`(?:[^{}]|\{[^{}]*\})*?`;
  const literal = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|\x60((?:[^\x60\\]|\\.)*)\x60)`;
  return [
    { name: "refusal", pattern: String.raw`status:\s*"(?:refused|pending_approval)"${block}reason:\s*${literal}` },
    {
      name: "write access",
      pattern: String.raw`ok:\s*false(?:\s+as\s+const)?,\s*reason:\s*${literal}`,
      only: /\bWriteAccess\b/,
    },
    {
      name: "policy default",
      pattern: String.raw`new (?:CommandDenied|(?:Command)?NeedsApproval)\([^;]*?\.reason\s*\?\?\s*${literal}`,
    },
    { name: "screen default", pattern: String.raw`reason:\s*verdict\.reason\s*\?\?\s*${literal}` },
    {
      name: "screen source",
      pattern: String.raw`\bsource:\s*${literal}`,
      only: /flaggedScreenedInput|externalPromptData/,
    },
    { name: "sign-off", pattern: String.raw`new NeedsApproval\(\s*[\w.]+,\s*${literal}` },
    {
      name: "approval record",
      pattern: String.raw`reason:\s*${literal}${block}(?:kind:\s*"(?:approval|input)"|approvalKey)`,
    },
    { name: "approval summary", pattern: String.raw`summary:\s*${literal},\s*reason:`, only: /\bissueApproval\(/ },
    { name: "command rule", pattern: String.raw`decision:\s*"(?:deny|require_approval)"${block}reason:\s*${literal}` },
    { name: "approval constant", pattern: String.raw`_APPROVAL_REASON\s*=\s*${literal}` },
    { name: "person required", pattern: String.raw`\bPERSON_REQUIRED\s*=\s*${literal}` },
    { name: "tool approval default", pattern: String.raw`approvalReason\s*\?\?\s*${literal}` },
    { name: "scan limit", pattern: String.raw`new ScanLimit\(\s*${literal}` },
    { name: "grant coverage", pattern: String.raw`covers:\s*${literal},\s*coversVars` },
  ];
})();

function shownTexts(): { texts: Set<string>; silent: string[] } {
  const texts = new Set<string>();
  const hits = new Set<string>();
  for (const file of sourceFiles()) {
    const source = readFileSync(file, "utf8");
    for (const shape of shownTextShapes) {
      if (shape.only && !shape.only.test(source)) continue;
      for (const match of source.matchAll(new RegExp(shape.pattern, "g"))) {
        hits.add(shape.name);
        texts.add(
          match[3]?.includes("${") ? match[3] : (match[1] ?? match[2] ?? match[3] ?? "").replace(/\\(.)/g, "$1"),
        );
      }
    }
  }
  return { texts, silent: shownTextShapes.map((shape) => shape.name).filter((name) => !hits.has(name)) };
}

test("every refusal, approval or held-message text a surface shows has a ja translation", () => {
  const { texts, silent } = shownTexts();
  assert.deepEqual(silent, [], "a shape that matches nothing checks nothing");
  const missing = [...texts].filter((text) => !Object.prototype.hasOwnProperty.call(ja, text)).sort();
  assert.deepEqual(missing, [], "these texts reach a Japanese reader in English");
});

test("a Slack approval card names the organization's selfLabel where it would say QM, in both languages", () =>
  withTenant(TEST_TENANT, async () => {
    const org = scopeId("org", "acme");
    const card = (language: string) =>
      JSON.stringify(approvalOriginBlock(translator(language), {}, "https://qm.example.test/web-ui/s/QM"));
    await resolveBranding({ getBrandingDurable: async () => null }, org);
    assert.ok(card("en").includes("|a conversation in QM>"));
    assert.ok(card("ja").includes("|QM の会話>"));

    await resolveBranding({ getBrandingDurable: async () => ({ selfLabel: "AMATE" }) }, org);
    assert.ok(card("en").includes("<https://qm.example.test/web-ui/s/QM|a conversation in AMATE>"));
    assert.ok(card("ja").includes("|AMATE の会話>"));
    assert.equal(translator("en")("{name} asked", { name: "QM" }), "QM asked");
    await resolveBranding({ getBrandingDurable: async () => null }, org);
  }));
