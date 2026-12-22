import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const SRC = new URL("../src/", import.meta.url).pathname;
const BRAND = new Set(
  "QM Slack GitHub Gmail Google Claude ChatGPT Codex OpenAI Gemini OpenCode Pi Stripe Linear Notion Dropbox Mermaid macOS Mac Apple VS Code OK URL URLs ID IDs API AI HTTP HTTPS JSON CSV PDF DM CLI SDK UI MCP OAuth SSO AWS GitLab CI SOUL Opus Sonnet Haiku Fable Anthropic Arcee Mistral Composio Web".split(
    " ",
  ),
);
const STATE_FIELD =
  /(error|notice|message|status|hint|note|title|label|summary|detail|caption|placeholder|empty|reason|description|textContent|innerText|ariaLabel)$/i;
const COPY_HOLDER =
  /(labels?|titles?|texts?|messages?|summar(y|ies)|hints?|captions?|descriptions?|copy|headings?|tooltips?|tips?|names|suggestions?|shortcuts?|guidance|state)$/i;
const READER_ATTRIBUTES = new Set(["aria-label", "title", "placeholder", "alt"]);
const UI_CALLS = new Set(["notify", "toast", "showToast", "alert", "confirm", "setStatus", "listBackLink", "tip"]);
const MARKUP_TAGS = new Set(["html", "svg"]);
const TAG = String.fromCharCode(0);
const HOLE = String.fromCharCode(1);

const ALLOWED: Array<[string, string, number, string]> = [
  [
    "ui-canvas.ts",
    "the snapshot could not be delivered: {…}",
    1,
    "an observe error returned to the agent's tool call, never rendered on a screen",
  ],
  [
    "ui-canvas.ts",
    "screenshot exceeded the size budget; narrow it with a selector",
    1,
    "an observe error returned to the agent's tool call, never rendered on a screen",
  ],
  ["composer.ts", "Enter", 1, "a keyboard key name compared against the event"],
  [
    "inbox.ts",
    "inbox-filter-control inbox-priority-control",
    1,
    "CSS classes handed to the select builder, never shown",
  ],
  ["sent-mail.ts", "Outlook", 1, "a product's name, shown as a brand"],
  ["webhooks.ts", "Standard Webhooks", 1, "a specification's name, shown as a brand"],
  [
    "loop-name.ts",
    "Email",
    1,
    "the name core gives its default mail loop, compared to know when to show the translated label",
  ],
  ["composer.ts", "Escape", 2, "a keyboard key name compared against the event"],
  ["composer.ts", "file-chip composer-image", 1, "CSS classes"],
  ["contexts.ts", "surface surface-mark", 1, "CSS classes"],
  ["connection-card.ts", "kc-text-action danger", 1, "CSS classes"],
  ["switch.ts", "qm-switch on", 1, "CSS classes"],
  ["cron-schedule-picker.ts", "Escape", 1, "a keyboard key name compared against the event"],
  ["crons.ts", "cron-run-detail cron-run-error", 1, "CSS classes"],
  ["crons.ts", "Escape", 2, "a keyboard key name compared against the event"],
  ["crons.ts", "Enter", 1, "a keyboard key name compared against the event"],
  ["apps-page.ts", "Escape", 2, "a keyboard key name compared against the event"],
  ["apps-page.ts", "https://*.example.com", 1, "an example origin, shown as code"],
  ["loops.ts", "Escape", 1, "a keyboard key name compared against the event"],
  ["loops.ts", "Gmail Pub/Sub", 1, "a product's name, shown as a brand"],
  ["model-connect.ts", "Enter", 1, "a keyboard key name compared against the event"],
  ["model-connect.ts", "Escape", 1, "a keyboard key name compared against the event"],
  ["model-connect.ts", '[data-source=" {…} "] .mc-pick', 1, "a CSS selector"],
  ["people-results.ts", "Enter", 1, "a keyboard key name shown in a shortcut hint"],
  ["rename-field.ts", "Enter", 1, "a keyboard key name compared against the event"],
  ["rename-field.ts", "Escape", 1, "a keyboard key name compared against the event"],
  ["file-viewer.ts", "card audio", 1, "CSS classes"],
  [
    "file-tile.ts",
    "File {…} image failed to load",
    1,
    "an error handed to swallow() for the log, never rendered on a screen",
  ],
  ["model-options.ts", "Gateway", 1, "a provider's name, shown as a brand"],
  ["model-options.ts", "Meta", 1, "a provider's name, shown as a brand"],
  ["model-picker.ts", ".loadout-search input", 1, "a CSS selector"],
  ["model-picker.ts", '.loadout-submenu [data-model=" {…} "]', 1, "a CSS selector"],
  ["ui.ts", ".menu-option:not(:disabled)", 1, "a CSS selector"],
  ["ui.ts", ".menu-option.active:not(:disabled)", 1, "a CSS selector"],
  ["model-picker.ts", "Escape", 2, "a keyboard key name compared against the event"],
  ["model-picker.ts", ".split-canvas:not(.single-pane)", 1, "a CSS selector"],
  ["split.ts", "Escape", 1, "a keyboard key name compared against the event"],
  ["runtime-capabilities.ts", "Auto", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Default", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Extra high", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "High", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Low", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Max", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Medium", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Provider default", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["runtime-capabilities.ts", "Ultracode", 1, "EFFORT_LEVELS labels are never shown; effortLabel() translates"],
  ["session-share.ts", "End", 2, "a keyboard key name compared against the event"],
  ["session-share.ts", "Home", 2, "a keyboard key name compared against the event"],
  ["session-share.ts", "btn primary", 1, "CSS classes"],
  ["sessions.ts", "Enter", 1, "a keyboard key name compared against the event"],
  ["webhooks.ts", "Escape", 2, "a keyboard key name compared against the event"],
  ["webhooks.ts", "Enter", 1, "a keyboard key name compared against the event"],
  ["sessions.ts", "surface surface-mark", 1, "CSS classes"],
  ["sessions.ts", "Space Shift+Space Control+Space Meta+Space", 1, "aria-keyshortcuts key names, never shown"],
  ["side-chat.ts", ":scope > .side-chat-card, :scope .side-chat-panel", 1, "a CSS selector"],
  ["side-chat.ts", ":scope > .side-chat-marker", 1, "a CSS selector"],
  ["shared-session.ts", "message-bubble user-bubble", 1, "CSS classes"],
  ["theme-import.ts", "Black", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "Blue", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "Cyan", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "Green", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "Magenta", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "Red", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "White", 1, "an iTerm color key the importer reads, never shown"],
  ["theme-import.ts", "Yellow", 1, "an iTerm color key the importer reads, never shown"],
  ["webhooks.ts", "action: opened, reopened", 2, "an example filter, shown as a placeholder"],
  ["webhooks.ts", "path: value1, value2", 2, "the filter syntax, shown as code"],
  ["persona-slack.ts", "Generate Token", 1, "Slack's own button name, shown as Slack names it"],
  ["keychain.ts", "list-row kc-row kc-flash", 1, "CSS classes"],
  ["keychain.ts", "list-row kc-row", 1, "CSS classes"],
  ["keychain.ts", "btn primary", 1, "CSS classes"],
  ["app-chat.ts", "btn app-chat-launcher", 1, "CSS classes"],
  ["pinned-app.ts", "icon-btn subtle compact", 1, "CSS classes"],
  ["onboarding-slack.ts", "welcome-slack pending", 1, "CSS classes"],
  ["slack-account.ts", "welcome-slack pending", 1, "CSS classes"],
  ["chat.ts", "QM to our Slack workspace", 1, "the name in the prompt sent to the agent, never rendered on a screen"],
  ["chat.ts", "my own AI account", 1, "the name in the prompt sent to the agent, never rendered on a screen"],
];

function englishy(text: string): boolean {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length < 3) return false;
  if (/[぀-ヿ一-鿿]/.test(s)) return false;
  if (/^[\w./:#@?=&%+-]+$/.test(s) && !/^[A-Z][a-z]{2,}$/.test(s)) return false;
  if (/^M[\d.\s-]/.test(s)) return false;
  const words = (s.match(/[A-Za-z][A-Za-z'’]+/g) ?? []).filter((w) => !BRAND.has(w));
  if (words.length === 0) return false;
  return words.length >= 2 || /^[A-Z][a-z]{2,}$/.test(words[0]!);
}

function insideT(node: ts.Node): boolean {
  for (let p = node.parent; p && !ts.isSourceFile(p); p = p.parent) {
    if (!ts.isCallExpression(p)) continue;
    const callee = p.expression;
    if (ts.isIdentifier(callee) && callee.text === "t") return true;
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "console"
    )
      return true;
  }
  return false;
}

function inHtml(node: ts.Node): boolean {
  for (let p = node.parent; p && !ts.isSourceFile(p); p = p.parent)
    if (ts.isTaggedTemplateExpression(p) && MARKUP_TAGS.has(p.tag.getText())) return true;
  return false;
}

function nameOf(node: ts.Node): string {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isIdentifier(node)) return node.text;
  return "";
}

function assigns(p: ts.Node): p is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(p) &&
    (p.operatorToken.kind === ts.SyntaxKind.EqualsToken || p.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken)
  );
}

function holderName(node: ts.Node): string {
  for (let p = node.parent; p && !ts.isSourceFile(p); p = p.parent) {
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
    if (assigns(p)) return nameOf(p.left);
    if (ts.isPropertyDeclaration(p) || ts.isPropertyAssignment(p)) return p.name.getText();
    if (ts.isFunctionLike(p)) return "";
  }
  return "";
}

function enclosingFunctionName(node: ts.Node): string {
  for (let p = node.parent; p && !ts.isSourceFile(p); p = p.parent) {
    if ((ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p)) && p.name) return p.name.getText();
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent))
      return p.parent.name.getText();
  }
  return "";
}

function reachesTheReader(node: ts.Node): boolean {
  let p = node.parent;
  while (
    p &&
    (ts.isConditionalExpression(p) || ts.isParenthesizedExpression(p) || (ts.isBinaryExpression(p) && !assigns(p)))
  )
    p = p.parent;
  if (!p) return false;
  if (ts.isReturnStatement(p) && COPY_HOLDER.test(enclosingFunctionName(p))) return true;
  if (ts.isArrayLiteralExpression(p) && COPY_HOLDER.test(holderName(p))) return true;
  if (ts.isPropertyAssignment(p) && !STATE_FIELD.test(p.name.getText()) && ts.isObjectLiteralExpression(p.parent))
    if (COPY_HOLDER.test(holderName(p.parent))) return true;
  if (
    ts.isCallExpression(p) &&
    nameOf(p.expression) === "setAttribute" &&
    p.arguments[1] === node &&
    ts.isStringLiteral(p.arguments[0]!) &&
    READER_ATTRIBUTES.has(p.arguments[0].text)
  )
    return true;
  if (assigns(p)) {
    const name = nameOf(p.left);
    return STATE_FIELD.test(name);
  }
  if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return STATE_FIELD.test(p.name.text);
  if (ts.isCallExpression(p)) {
    const callee = p.expression;
    const name = nameOf(callee);
    if (UI_CALLS.has(name)) return true;
  }
  if (ts.isPropertyAssignment(p) && STATE_FIELD.test(p.name.getText())) return true;
  return inHtml(node);
}

function bareCopy(source: string, file: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isTaggedTemplateExpression(n) && MARKUP_TAGS.has(n.tag.getText())) {
      const tpl = n.template;
      const pieces: ts.Node[] = ts.isNoSubstitutionTemplateLiteral(tpl)
        ? [tpl]
        : [tpl.head, ...tpl.templateSpans.map((s) => s.literal)];
      const raw = pieces.map((piece) => (piece as ts.TemplateLiteralLikeNode).rawText ?? "").join(HOLE);
      const stripped = raw
        .replace(/<!--[\s\S]*?-->/g, (m) => TAG.repeat(m.length))
        .replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, (m) => TAG.repeat(m.length));
      for (const m of stripped.matchAll(new RegExp(`[^${TAG}]+`, "g")))
        for (const part of m[0].split(HOLE)) {
          const text = part.replace(/\s+/g, " ").trim();
          if (text && englishy(text)) found.push(text);
        }
      for (const m of raw.matchAll(new RegExp(`\\b(?:placeholder|title|aria-label|alt)="([^"${HOLE}]*)"`, "g")))
        if (englishy(m[1]!)) found.push(m[1]!);
    }
    if (ts.isTemplateExpression(n) && !ts.isTaggedTemplateExpression(n.parent) && !insideT(n) && reachesTheReader(n)) {
      const text = [n.head.text, ...n.templateSpans.map((span) => span.literal.text)].join(" {…} ");
      const shape = text.replace(/\s+/g, " ").trim();
      const machine = /^(?:https?:|\/|data:|--)/.test(shape) || shape.includes(";") || /^[a-z0-9 _{}…-]+$/.test(shape);
      if (!machine && englishy(shape.replaceAll("{…}", " "))) found.push(shape);
    }
    if (
      (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) &&
      !ts.isTaggedTemplateExpression(n.parent) &&
      !ts.isImportDeclaration(n.parent) &&
      !insideT(n) &&
      englishy(n.text) &&
      reachesTheReader(n)
    )
      found.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

function screens(): string[] {
  return readdirSync(SRC).filter((f) => f.endsWith(".ts") && !f.startsWith("i18n"));
}

test("the scan reads the shapes a first version missed", () => {
  const found = bareCopy(
    [
      'function statusLabel() { return "Waiting for approval"; }',
      'btn.textContent = "Copied to clipboard";',
      'el.setAttribute("aria-label", "Close the panel");',
      'const LABELS = { running: "Still running" };',
      'const choiceLabels = ["Every day", "Every week"];',
      "const a = html`<button>Add</button>`;",
      'state.error += "Try again later.";',
      'const card = { description: "Connect your calendar first" };',
      "const b = svg`<text>Loading chart data</text>`;",
    ].join("\n"),
    "probe.ts",
  );
  assert.deepEqual(
    found.sort(),
    [
      "Add",
      "Close the panel",
      "Connect your calendar first",
      "Copied to clipboard",
      "Every day",
      "Every week",
      "Loading chart data",
      "Still running",
      "Try again later.",
      "Waiting for approval",
    ].sort(),
  );
});

test("the scan finds copy written straight into a screen and passes copy that goes through t()", () => {
  const bare = bareCopy(
    'const a = html`<p>Loading your apps…</p><button title="Close panel">${t("Save")}</button>`;\nstate.error = "Could not save.";\nnotify("Saved");\nconst b = html`${busy ? "Working…" : t("Go")}`;',
    "probe.ts",
  );
  assert.deepEqual(bare.sort(), ["Close panel", "Could not save.", "Loading your apps…", "Saved", "Working…"].sort());
  assert.deepEqual(
    bareCopy('const a = html`<p>${t("Loading your apps…")}</p>`;\nstate.error = t("Could not save.");', "probe.ts"),
    [],
  );
});

test("no screen writes English copy straight into what the reader sees", () => {
  const files = screens();
  assert.ok(files.length >= 126, `only ${files.length} screens walked; the walk has lost them`);
  const counts = new Map<string, number>();
  for (const file of files)
    for (const text of bareCopy(readFileSync(join(SRC, file), "utf8"), file))
      counts.set(`${file}\t${text}`, (counts.get(`${file}\t${text}`) ?? 0) + 1);
  const allowed = new Map(ALLOWED.map(([file, text, n]) => [`${file}\t${text}`, n]));
  const unexpected = [...counts]
    .filter(([key, n]) => (allowed.get(key) ?? 0) < n)
    .map(([key]) => key.replace("\t", ": "));
  assert.deepEqual(
    unexpected,
    [],
    "English copy the reader sees is written straight into a screen. Pass it through t() with a Japanese entry. If it is not copy (a key name, a CSS class, an example), add it to ALLOWED with the reason",
  );
  const stale = [...allowed].filter(([key, n]) => (counts.get(key) ?? 0) < n).map(([key]) => key.replace("\t", ": "));
  assert.deepEqual(
    stale,
    [],
    "ALLOWED names text the scan no longer finds; remove it so the list only holds live exceptions",
  );
});
