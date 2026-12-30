import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ja } from "../../../../plugins/web-ui/src/admin/i18n-ja.ts";

const REPO = new URL("../../../../", import.meta.url);
const ROUTES = new URL("src/api/routes/", REPO);
const LOCALIZER = new URL("plugins/web-ui/src/admin/i18n.ts", REPO);

const ROUTE_FILE_FLOOR = 65;
const COPY_FLOOR = 39;
const UNTRANSLATED_CEILING = 19;

const SURFACE_FILES = [
  "src/api/routes/admin-resources.ts",
  "src/api/routes/admin/offboard.ts",
  "src/api/routes/admin/origins.ts",
  "src/api/routes/admin/scope-config.ts",
  "src/api/routes/admin/spend.ts",
  "src/api/routes/admin/users.ts",
  "src/api/routes/context.ts",
  "src/api/routes/harness-sessions.ts",
  "src/api/routes/decisions-resource.ts",
  "src/api/routes/app-sharing.ts",
  "src/api/routes/apps.ts",
  "src/api/routes/loops.ts",
  "src/api/routes/persona-exposure.ts",
  "src/api/routes/personas.ts",
  "src/api/routes/secret-drop.ts",
  "src/api/routes/sharing.ts",
  "src/api/routes/web-events.ts",
  "src/triggers/provenance.ts",
];

const UNTRANSLATED: string[] = [
  'Basic realm="app git"',
  "Change ${resource} for ${targetScope}",
  "Ceiling on the conversation history budget in tokens, a positive integer (empty restores the default of ${HISTORY_BUDGET_DEFAULT_TOKENS}). The budget still never exceeds half of a model's usable context window. Applies to every model. Lower makes long conversations cheaper on per-token providers but keeps less history verbatim.",
  "Credential ${operation} failed and rollback could not be verified. Review this credential before retrying.",
  "Credential ${operation} failed; the previous credential and grants were restored.",
  "Cron",
  "I can only read a private channel you're in, and I can't confirm you're in ${label}.",
  "I can't read private channel ${label} into this conversation unless everyone here is a member of it.",
  "I can't confirm your identity in this workspace — your sign-in may not be linked to Slack — so I can't check whether you're in ${label}. Connecting / signing in with Slack should fix it.",
  "Invalid app SOCKS port",
  "Loop: ${loop.name}",
  "Memory brain access removed",
  "Memory brain changed",
  "Percent of the history budget compaction keeps verbatim, ${COMPACT_KEEP_PERCENT.min}-${COMPACT_KEEP_PERCENT.max} (empty restores the default of ${COMPACT_KEEP_PERCENT.default}). Lower keeps less recent history verbatim but compacts less often and costs less.",
  "Runtime for chats beside a published app until the person picks another model in that chat; it takes precedence over their conversation runtime and saved model variant. Unset means ${APP_EDIT_DEFAULT_RUNTIME.modelId}. When the person cannot run it on this deployment, the chat uses their conversation runtime.",
  "SOUL must be at most ${MAX_SOUL_CHARS} characters",
  "They signed in but the app isn't shared with them. To grant it, share the app with personal:${viewer}.",
  "This organization's starting suggested activities and welcome: { seeds: { activities, apps? } }, or { seeds: null } to clear.",
  "Turn ${state} ${FEATURES[change.feature].label} for ${await flagTargetName(ctx, change.target)}",
];

function tsFiles(root: URL): URL[] {
  const found: URL[] = [];
  const walk = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith(".ts")) found.push(child);
    }
  };
  walk(root);
  return found;
}

function relative(file: URL): string {
  return fileURLToPath(file).slice(fileURLToPath(REPO).length);
}

function filesEmittingLabels(): string[] {
  return tsFiles(ROUTES)
    .filter((file) => /\[?\s*["'`]?\blabel\b["'`]?\s*\]?\s*:/.test(readFileSync(file, "utf8")))
    .map(relative)
    .sort();
}

function operatorCopy(): string[] {
  const seen = new Set<string>();
  for (const path of SURFACE_FILES) {
    const source = readFileSync(new URL(path, REPO), "utf8");
    for (const match of source.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
      const text = (match[1] ?? match[2] ?? match[3] ?? "").replace(/\\"/g, '"').replace(/\\'/g, "'");
      const passedToT = /\bt\(\s*$/.test(source.slice(Math.max(0, match.index - 16), match.index));
      if (!passedToT && /^[A-Z]/.test(text) && /[a-z]/.test(text)) seen.add(text);
    }
  }
  return [...seen].sort();
}

function chromeOnlyMaxLength(): number {
  const found = /const CHROME_ONLY_MAX_LENGTH = (\d+);/.exec(readFileSync(LOCALIZER, "utf8"));
  assert.ok(found, "plugins/web-ui/src/admin/i18n.ts no longer declares CHROME_ONLY_MAX_LENGTH as a number");
  return Number(found[1]);
}

function translatedEverywhere(): Set<string> {
  const shortOnlyInChrome = chromeOnlyMaxLength();
  return new Set(Object.keys(ja).filter((key) => key.length > shortOnlyInChrome));
}

test("the walk reaches the route tree, so this gate cannot pass by looking at nothing", () => {
  const routes = tsFiles(ROUTES);
  assert.ok(
    routes.length >= ROUTE_FILE_FLOOR,
    `${fileURLToPath(ROUTES)} yielded ${routes.length} file(s), below the floor of ${ROUTE_FILE_FLOOR}. ` +
      "The floor is the tree's own count, not a round number: a round floor stays green while the walk shrinks.",
  );
});

test("every route file that emits a label is declared here, so a new one cannot arrive unwatched", () => {
  const emitting = filesEmittingLabels();
  const undeclared = emitting.filter((path) => !SURFACE_FILES.includes(path));
  assert.deepEqual(
    undeclared,
    [],
    "these route files spell `label:` but are not in SURFACE_FILES, so none of their English copy is checked. " +
      "Add them to SURFACE_FILES. This list is discovered from the token `label:`, not from how the value is " +
      "written, so a template literal or an arrow function cannot hide a file from it. The pattern allows " +
      "space, quotes and a computed key on purpose: prettier normalises `label :`, `'label':` and " +
      '`"label":` today, but not `["label"]:`, and a gate that leans on another gate goes quiet the ' +
      "moment that one moves. What this discovery depends on is not the word `label` but the punctuation " +
      "around it: quotes, backticks and brackets between the word and the colon. A computed key built " +
      'from an identifier (`const LABEL = "label"; { [LABEL]: … }`) holds no `label` at all and no ' +
      "character class can reach it. " +
      "Discovering by prose instead (any route file holding a capitalised sentence) would grow the " +
      "declared list from 6 files to 22, and the copy rule would then sweep in API validation strings no " +
      "operator reads. Counted 2026-09-25 over the 65 .ts files under src/api/routes: 0 quoted, computed or " +
      "backticked `label` keys, 0 lowercase-initial labels, 0 identifier-computed keys. Those zeros are the " +
      "route tree only: the same shapes do occur elsewhere under src, none of them on this surface. " +
      "A count is only re-countable with the expression that made it, so the expressions are " +
      String.raw`/\blabel\s*:\s*["'][a-z]/` +
      " for a lowercase label and " +
      String.raw`/\[\s*[A-Z_][A-Z0-9_]*\s*\]\s*:/` +
      " for an identifier-computed key, each run over every .ts file below the given root. " +
      "A zero is a place and an expression as much as a number.",
  );
});

test("the collector still finds the copy it was written for", () => {
  const copy = operatorCopy();
  assert.ok(
    copy.length >= COPY_FLOOR,
    `the collector found ${copy.length} operator string(s) across ${SURFACE_FILES.length} file(s), ` +
      `below the floor of ${COPY_FLOOR}. The rule is a place, not a spelling: every string literal in these ` +
      "files that starts uppercase and holds a lowercase letter, except a literal passed straight to t(). " +
      "Those are core's own catalog: src/util/i18n-ja.ts translates them on the pages core serves, and " +
      "test/i18n-surfaces.test.ts already requires an entry for every one. The admin dictionary never sees " +
      "them, so collecting them here forced six admin entries that nothing looks up and that disagreed with " +
      "core's wording. If the count fell, either the files moved " +
      "or the pattern stopped matching. What the sieve does not see: a label that starts lowercase. The " +
      "tree holds none today (measured: 17 uppercase, 0 lowercase), and admitting them would pull in 192 " +
      "API validation strings that no operator reads. Widen it when a lowercase label actually appears.",
  );
});

test("the dictionary this gate checks against is the one the admin surface renders through", () => {
  const keys = Object.keys(ja);
  assert.ok(
    keys.length >= 500 && keys.includes("Sign out"),
    `plugins/web-ui/src/admin/i18n-ja.ts exports ${keys.length} key(s) without "Sign out"; that is not the live dictionary. ` +
      "This gate imports the object the localizer ships rather than reading the file as text. Reading text meant " +
      "enumerating the shapes a key can take, and prettier decides the shape: an identifier loses its quotes, a key " +
      'holding a double quote gains single ones, and a computed key (`["…"]:`) is left computed. The first reader ' +
      "saw one shape and missed a quarter of the dictionary; the second saw three and still missed the fourth. The " +
      "object has no shapes.",
  );
});

test("a key counts as translated only where the localizer applies it everywhere", () => {
  const shortOnlyInChrome = chromeOnlyMaxLength();
  assert.ok(
    Number.isInteger(shortOnlyInChrome) && shortOnlyInChrome > 0,
    `CHROME_ONLY_MAX_LENGTH read as ${shortOnlyInChrome}; the gate below cannot tell which keys apply everywhere`,
  );
  const everywhere = translatedEverywhere();
  const chromeOnly = Object.keys(ja).filter((key) => !everywhere.has(key));
  assert.ok(
    chromeOnly.includes("Cron") && !everywhere.has("Cron"),
    `the localizer skips any text of ${shortOnlyInChrome} characters or fewer unless it sits inside a chrome element ` +
      "(th, dt, label, button, a heading, …), so a dictionary entry that short is not a translation of core copy " +
      "that lands in a span or a div. Cron is one: core hands it to span.dense-name in the history list and to " +
      "div.who in the transcript, both outside chrome, and it renders in English there although the dictionary " +
      "holds 定期実行. Treating every key as a translation made this gate call it translated and drop it from " +
      `UNTRANSLATED. ${chromeOnly.length} dictionary key(s) are chrome-only today; the threshold is read from ` +
      "the localizer rather than copied, so moving it moves this gate.",
  );
});

test("every English string these files hand the operator has a Japanese entry, or is recorded as untranslated", () => {
  const translated = translatedEverywhere();
  const missing = operatorCopy().filter((text) => !translated.has(text) && !UNTRANSLATED.includes(text));
  assert.deepEqual(
    missing,
    [],
    "core copy renders in English to a Japanese reader. These strings never pass through t(), so " +
      "test/i18n-surfaces.test.ts cannot see them, and plugins/web-ui/test/admin/i18n.test.ts only walks the admin " +
      "screens. Add the exact string as a key in plugins/web-ui/src/admin/i18n-ja.ts with its Japanese value, or, " +
      "if it must stay English for now, add it to UNTRANSLATED here and raise UNTRANSLATED_CEILING by one, which shows in review as a raised ceiling.",
  );
});

test("the untranslated list only shrinks, and every entry in it is still copy these files emit", () => {
  const copy = new Set(operatorCopy());
  assert.ok(new Set(UNTRANSLATED).size === UNTRANSLATED.length, "UNTRANSLATED names an entry more than once; keep one");
  assert.ok(
    UNTRANSLATED.length === UNTRANSLATED_CEILING,
    `UNTRANSLATED holds ${UNTRANSLATED.length} entries, but the ceiling is ${UNTRANSLATED_CEILING}. ` +
      "The ceiling is the list's own length, not a round number or the collected count: a ceiling set to the " +
      "collector's floor let this list nearly quintuple while staying green. Translate an entry, delete it, and " +
      "lower the ceiling in the same change; raising it is a reviewable act, not a quiet one. Of the entries left, " +
      "nine hold a ${…} or {…} placeholder and wait on interpolated lookup; one, Cron, has a dictionary entry " +
      "that the localizer applies only inside chrome elements, and core renders it outside them; one never " +
      "reaches the admin screen — Invalid app SOCKS port is thrown inside the proxy agent builder; one is not " +
      "operator copy at all — " +
      '`Basic realm="app git"` is the www-authenticate header value at src/api/routes/apps.ts:1184, ' +
      "which a Git client parses, so it stays English permanently and the collector cannot tell a " +
      "protocol value from a sentence; three are upstream wording not yet translated: Memory brain changed, " +
      "Memory brain access removed and the organization seeds setting description. " +
      "Turn ${state} … for … is the sibling of Change ${resource} for ${targetScope}: the feature-flag " +
      "sign-off summary in src/api/routes/admin-resources.ts, a template of the same shape that no dictionary " +
      "key can match, so it waits on interpolated lookup with it.",
  );
  const stale = UNTRANSLATED.filter((text) => !copy.has(text));
  assert.deepEqual(
    stale,
    [],
    "these entries are exempted but these files no longer emit them. A stale exemption hides the next reword: " +
      "core changed the wording, the translation stopped matching, and this list still says it is fine. " +
      "Delete them.",
  );
  const translated = UNTRANSLATED.filter((text) => translatedEverywhere().has(text));
  assert.deepEqual(
    translated,
    [],
    "these entries have a Japanese translation now — delete them from UNTRANSLATED so the list keeps shrinking",
  );
});
