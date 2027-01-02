import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";

const { ja } = await import("../src/i18n-ja.ts");

const SRC = new URL("../src/", import.meta.url).pathname;
const CALL = /(?<!\\)\bt\(/g;
const STRING_ARG = /(?<!\\)\bt\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*[,)]/g;

function keysHandedToT(name: string, text: string): string[] {
  const keys: string[] = [];
  for (const call of text.matchAll(STRING_ARG)) {
    const [, doubled, singled] = call;
    const plain = doubled ?? (singled ?? "").replace(/\\'/g, "'");
    assert.doesNotMatch(
      plain,
      /(?:^|[^\\])(?:\\\\)*\\(?:[^"\\/bfnrtu]|u(?![0-9a-fA-F]{4}))/,
      `${name}: t("${plain}") uses an escape JS accepts and JSON does not — spell it plainly`,
    );
    const json = doubled ?? plain.replace(/"/g, '\\"');
    keys.push(JSON.parse(`"${json}"`) as string);
  }
  return keys;
}

const TRANSLATED_CALLS: Record<string, number> = {
  "account-label.ts": 1,
  "activity-presentation.ts": 74,
  "ambient-policy.ts": 24,
  "app-chat.ts": 5,
  "app-pins.ts": 12,
  "app-view.ts": 5,
  "approval-call.ts": 9,
  "approval-card.ts": 30,
  "approval-grants.ts": 12,
  "bot-route.ts": 6,
  "apps-page.ts": 98,
  "assistant-sidebar.ts": 18,
  "bot-detail.ts": 17,
  "bot-manage.ts": 61,
  "bot-new.ts": 43,
  "bot-pickers.ts": 29,
  "bot-presence.ts": 25,
  "bot-types.ts": 7,
  "browse.ts": 26,
  "channel-header.ts": 14,
  "chat-peek.ts": 4,
  "chat-row.ts": 4,
  "chat.ts": 164,
  "composer-slack.ts": 4,
  "composer.ts": 79,
  "connection-card.ts": 17,
  "connection-picker.ts": 10,
  "connector-link.ts": 9,
  "connector-widget.ts": 6,
  "context-model.ts": 8,
  "contexts.ts": 73,
  "core-bridge.ts": 18,
  "cron-delivery.ts": 25,
  "cron-format.ts": 41,
  "cron-schedule-picker.ts": 15,
  "crons.ts": 108,
  "desktop-history.ts": 4,
  "document-title.ts": 17,
  "draft-card.ts": 3,
  "emoji-completion.ts": 2,
  "ephemeral-chat.ts": 5,
  "file-list.ts": 6,
  "file-tile.ts": 10,
  "file-upload.ts": 3,
  "file-viewer.ts": 27,
  "files.ts": 28,
  "fire-and-forget.ts": 3,
  "folder-drop.ts": 4,
  "fork-origin.ts": 7,
  "goal-strip.ts": 10,
  "group-avatars.ts": 1,
  "html-preview.ts": 3,
  "inbox-chat.ts": 3,
  "inbox.ts": 155,
  "keychain-state.ts": 7,
  "keychain.ts": 80,
  "list-layout.ts": 3,
  "live-step.ts": 4,
  "loop-icon.ts": 15,
  "loop-name.ts": 1,
  "loops.ts": 101,
  "media.ts": 17,
  "meeting-note.ts": 48,
  "members.ts": 32,
  "memory.ts": 17,
  "mention-add.ts": 8,
  "mention-card.ts": 2,
  "mermaid-block.ts": 5,
  "model-connect.ts": 49,
  "model-picker.ts": 48,
  "notifications.ts": 6,
  "onboarding-slack.ts": 11,
  "onboarding-welcome.ts": 50,
  "paste-text.ts": 1,
  "personal-tokens.ts": 11,
  "people-results.ts": 4,
  "persona-slack.ts": 44,
  "personas.ts": 22,
  "pinned-app.ts": 30,
  "project-icon.ts": 23,
  "quick-fire.ts": 2,
  "readonly-session.ts": 1,
  "runtime-capabilities.ts": 8,
  "scope-labels.ts": 1,
  "search-resources.ts": 7,
  "search.ts": 25,
  "sent-mail.ts": 27,
  "session-list.ts": 34,
  "session-menu.ts": 17,
  "session-scope.ts": 5,
  "session-share.ts": 20,
  "sessions.ts": 112,
  "settings.ts": 58,
  "share-dialog.ts": 55,
  "shared-session.ts": 14,
  "shell-state.ts": 2,
  "shell.ts": 55,
  "side-chat.ts": 22,
  "skill-page.ts": 48,
  "skill-places.ts": 8,
  "skills.ts": 38,
  "slack-account.ts": 19,
  "slack-reply.ts": 6,
  "slack-setup.ts": 21,
  "slack-thread-view.ts": 3,
  "spend.ts": 46,
  "split-drop-preview.ts": 3,
  "split.ts": 32,
  "suggested-activities.ts": 4,
  "swarm-strip.ts": 19,
  "text-code.ts": 2,
  "theme-import.ts": 6,
  "timeline.ts": 4,
  "transcript-viewport.ts": 2,
  "ui-canvas.ts": 8,
  "ui.ts": 8,
  "viewer-shell.ts": 8,
  "webhooks.ts": 103,
  "welcome-about-scenes.ts": 32,
  "welcome-about-tiles.ts": 17,
  "welcome-about.ts": 6,
  "work-duration.ts": 4,
  "live-work-duration.ts": 1,
  "composer-voice.ts": 23,
  "core-fetch.ts": 2,
  "file-page.ts": 4,
  "bot-details.ts": 18,
  "bot-sidebar.ts": 11,
  "side-chat-preview.ts": 3,
};

function source(name: string): string {
  return readFileSync(join(SRC, name), "utf8");
}

const TRANSLATION_MACHINERY = new Set(["i18n.ts", "i18n-ja.ts"]);
const UNREAD_CODE = new Set([".js", ".mjs", ".cjs", ".tsx", ".jsx", ".mts", ".cts"]);

function everyFile(): string[] {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(SRC, join(entry.parentPath, entry.name)));
}

function screens(): string[] {
  return everyFile().filter((f) => f.endsWith(".ts") && !TRANSLATION_MACHINERY.has(basename(f)));
}

const TRANSLATED_ON_SCREEN_BY_THE_ADMIN_LOCALIZER = "admin/";

function screensThatTranslateThroughT(): string[] {
  return screens().filter((name) => !name.startsWith(TRANSLATED_ON_SCREEN_BY_THE_ADMIN_LOCALIZER));
}

test("the walk reaches every code file under src, whatever it is named or suffixed", () => {
  const strange = everyFile().filter((f) => UNREAD_CODE.has(extname(f)));
  assert.deepEqual(
    strange,
    [],
    `this file is code a reader can see copy from, and the walk only reads .ts, so every gate here is blind to it. Teach the walk its suffix rather than leaving the screen unwatched.\n${strange.join("\n")}`,
  );
  assert.ok(
    screens().length >= 126,
    `only ${screens().length} screens walked; the walk has lost them, and a walk that finds nothing satisfies every gate below`,
  );
});

test("the table names every screen that routes copy through t()", () => {
  const calling = screens().filter((name) => (source(name).match(CALL)?.length ?? 0) > 0);
  assert.ok(
    calling.length >= Object.keys(TRANSLATED_CALLS).length,
    `${calling.length} screens call t() but the table holds ${Object.keys(TRANSLATED_CALLS).length}; the walk has lost files the table still names`,
  );
  assert.deepEqual(
    calling.filter((name) => !(name in TRANSLATED_CALLS)).sort(),
    [],
    "a screen routes copy through t() but has no floor, so a merge can drop every one of its calls and this gate stays green. Give it the count it holds today",
  );
  assert.deepEqual(
    Object.keys(TRANSLATED_CALLS)
      .filter((name) => !calling.includes(name))
      .sort(),
    [],
    "a floor names a screen that no longer calls t() — it moved, was retired, or the walk stopped seeing it",
  );
});

test("every localized screen still routes its copy through t()", () => {
  for (const [name, floor] of Object.entries(TRANSLATED_CALLS)) {
    const found = source(name).match(CALL)?.length ?? 0;
    assert.equal(
      found,
      floor,
      `${name} calls t() ${found} times against a recorded ${floor}. Below it, an upstream merge dropped the localization. Above it, the floor has gone slack: a later merge could drop the difference and this gate would stay green. Either way the number here is the one to read and set.`,
    );
  }
});

test("every localized screen imports t from the extension-qualified path", () => {
  for (const name of Object.keys(TRANSLATED_CALLS)) {
    assert.match(source(name), /import \{[^}]*\bt\b[^}]*\} from "\.\/i18n\.ts";/, name);
  }
});

test("every date and number is formatted through the app's language, never the host locale", () => {
  const FORMATTER =
    /(?:\.toLocale(?:String|DateString|TimeString)|(?:new\s+)?Intl\.(?:DateTimeFormat|NumberFormat))\(\s*/g;
  for (const name of screens()) {
    const text = source(name);
    for (const call of text.matchAll(FORMATTER)) {
      const at = (call.index ?? 0) + call[0].length;
      const line = text.slice(text.lastIndexOf("\n", at) + 1, text.indexOf("\n", at)).trim();
      if (text.startsWith(").resolvedOptions()", at)) continue;
      assert.ok(
        text.startsWith("locale()", at),
        `${name}: a formatter takes the host locale, so the same screen renders differently on a developer's machine and in CI\n    ${line}`,
      );
    }
  }
});

const PROPER_NOUNS = new Set(["Claude", "Codex", "Gemini", "OpenAI", "OpenCode", "Pi"]);

const EXAMPLE_PLACEHOLDERS = new Set([
  "0 9 * * 1-5",
  "C0123456789, C9876543210",
  "Stripe",
  "STRIPE_API_KEY",
  "https://tools.example.com",
  "T0123456789",
  "action: opened, reopened",
  "watch-pipeline",
  "skill-name",
  "who@example.com",
  "you@org.com",
  "xoxb-…",
  "xoxe-1-…",
  "A0…",
]);

function bindingAt(text: string, start: number): string {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start + 2, i);
    }
  }
  return text.slice(start);
}

test("copy the reader sees is never a bare literal in an attribute", () => {
  const ATTR = /(?<![\w-])(title|aria-label|placeholder)=/g;
  for (const name of screensThatTranslateThroughT()) {
    const text = source(name);
    for (const attr of text.matchAll(ATTR)) {
      const at = (attr.index ?? 0) + attr[0].length;
      const line = text.slice(text.lastIndexOf("\n", at) + 1, text.indexOf("\n", at)).trim();
      if (text[at] === '"') {
        const literal = text.slice(at + 1, text.indexOf('"', at + 1));
        if (attr[1] === "placeholder" && EXAMPLE_PLACEHOLDERS.has(literal)) continue;
        if (PROPER_NOUNS.has(literal) || literal === "") continue;
        assert.fail(`${name}: ${attr[1]} holds a bare literal — it renders untranslated\n    ${line}`);
      }
      if (!text.startsWith("${", at)) continue;
      const binding = bindingAt(text, at);
      for (let i = 0; i < binding.length; i += 1) {
        if (binding[i] === "\\") {
          i += 1;
          continue;
        }
        if (binding[i] !== '"') continue;
        const end = binding.indexOf('"', i + 1);
        const literal = end === -1 ? binding.slice(i + 1) : binding.slice(i + 1, end);
        const isCopy = /[A-Za-z]/.test(literal) && (/\s/.test(literal) || /^[A-Z]/.test(literal));
        assert.ok(
          !isCopy ||
            binding.startsWith('t("', i - 2) ||
            (attr[1] === "placeholder" && EXAMPLE_PLACEHOLDERS.has(literal)),
          `${name}: ${attr[1]} binds copy that never reaches t()\n    ${line}`,
        );
        if (end === -1) break;
        i = end;
      }
    }
  }
});

const CHASSIS = new URL("../../chassis/src/", import.meta.url).pathname;

function chassisKeys(): Array<[string, string]> {
  return readdirSync(CHASSIS, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => relative(CHASSIS, join(entry.parentPath, entry.name)))
    .flatMap((name) =>
      keysHandedToT(`chassis/${name}`, readFileSync(join(CHASSIS, name), "utf8")).map((key): [string, string] => [
        `chassis/${name}`,
        key,
      ]),
    );
}

test("every string handed to t() has a Japanese translation", () => {
  const fromChassis = chassisKeys();
  assert.ok(fromChassis.length > 0, "the walk lost the chassis helpers whose t() keys web-ui renders");
  const handed = [
    ...screens().flatMap((name) => keysHandedToT(name, source(name)).map((key): [string, string] => [name, key])),
    ...fromChassis,
  ];
  for (const [name, literal] of handed) {
    assert.ok(Object.hasOwn(ja, literal), `${name}: t(${JSON.stringify(literal)}) has no entry in i18n-ja.ts`);
  }
});

test("wrapping a phrase never swallows the space before an inline tag", () => {
  for (const name of screens()) {
    assert.doesNotMatch(
      source(name),
      /(?<!\\)\bt\("(?:[^"\\]|\\.)*"\)\}<(?:b|em|i|code|strong)>/,
      `${name}: a t() call sits flush against an inline tag — the separating space was lost`,
    );
  }
});

test("DataTransfer type probes compare against the DOM constant, not a translated label", () => {
  for (const name of screens()) {
    const text = source(name);
    if (!text.includes("dataTransfer")) continue;
    assert.doesNotMatch(
      text,
      /includes\(t\(/,
      `${name}: a drag-and-drop type probe was localized — "Files" here is a DOM constant`,
    );
  }
});

test("a t() inside a lit template is always bound through an interpolation", () => {
  for (const name of screens()) {
    const text = source(name);
    for (const match of text.matchAll(/(?<!\\)\bt\("/g)) {
      const at = match.index ?? 0;
      const lineStart = text.lastIndexOf("\n", at) + 1;
      const prefix = text.slice(lineStart, at);
      assert.doesNotMatch(
        prefix,
        /[a-zA-Z-]+=$/,
        `${name}: an attribute binds t() without an interpolation — lit renders the call as literal text`,
      );
    }
  }
});

test("a translated string is never compared, indexed, or used as a selector", () => {
  const SINKS = [
    /===\s*t\("/,
    /!==\s*t\("/,
    /(?<!\\)\bt\("(?:[^"\\]|\\.)*"\)\s*===/,
    /(?<!\\)\bt\("(?:[^"\\]|\\.)*"\)\s*!==/,
    /\.includes\(\s*t\("/,
    /\.startsWith\(\s*t\("/,
    /\.endsWith\(\s*t\("/,
    /\.indexOf\(\s*t\("/,
    /querySelector(?:All)?\(\s*t\("/,
    /\[\s*t\("(?:[^"\\]|\\.)*"\)\s*\]/,
    /\bcase\s+t\("/,
  ];
  for (const name of screens()) {
    const text = source(name);
    for (const sink of SINKS) {
      assert.doesNotMatch(
        text,
        sink,
        `${name}: a translated string reaches ${sink} — display text must never be the value the code tests against`,
      );
    }
  }
});

test("a t() call never sits inside a type declaration", () => {
  for (const name of screens()) {
    const text = source(name);
    for (const decl of text.matchAll(/^(?:export )?(?:interface|type)\s+\w+[^{;]*\{/gm)) {
      const open = (decl.index ?? 0) + decl[0].length;
      let depth = 1;
      let i = open;
      while (i < text.length && depth > 0) {
        if (text[i] === "{") depth += 1;
        else if (text[i] === "}") depth -= 1;
        i += 1;
      }
      assert.doesNotMatch(
        text.slice(open, i),
        /(?<!\\)\bt\("/,
        `${name}: t() inside ${decl[0].trim()} — a literal type is a compile-time value, not display text`,
      );
    }
  }
});

test("copy that reaches browser JS is interpolated, never left as a live t() call", () => {
  for (const name of screens()) {
    for (const script of source(name).matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.doesNotMatch(
        (script[1] ?? "").replace(/\$\{[^}]*\}/g, ""),
        /(?<!\\)\bt\(/,
        `${name}: a t() call survived into browser JS, where t is undefined`,
      );
    }
  }
});

test("an already-escaped value is never escaped a second time around t()", () => {
  for (const name of screens()) {
    assert.doesNotMatch(
      source(name),
      /escapeHtml\(\s*t\(\s*escapeHtml\(/,
      `${name}: double escaping renders & as &amp;`,
    );
  }
});

test("t() is never called with a computed key", () => {
  for (const name of screens()) {
    const text = source(name);
    for (const call of text.matchAll(/(?<!\\)\bt\(\s*([^"'\s)])/g)) {
      const at = call.index ?? 0;
      const line = text.slice(text.lastIndexOf("\n", at) + 1, text.indexOf("\n", at));
      assert.fail(
        `${name}: t() called with a computed key — the dictionary silently maps it elsewhere\n    ${line.trim()}`,
      );
    }
  }
});

function templateTextRuns(text: string): Array<{ start: number; text: string }> {
  const runs: Array<{ start: number; text: string }> = [];
  const stack: Array<{ kind: "template" } | { kind: "substitution"; depth: number }> = [];
  const top = (): (typeof stack)[number] | undefined => stack[stack.length - 1];
  let run: { start: number; text: string } | null = null;
  const close = (): void => {
    if (run) runs.push(run);
    run = null;
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "\\") {
      i += 1;
      continue;
    }
    const frame = top();
    const inText = frame?.kind === "template";
    if (c === "`") {
      if (inText) {
        close();
        stack.pop();
      } else stack.push({ kind: "template" });
      continue;
    }
    if (inText) {
      if (c === "$" && text[i + 1] === "{") {
        close();
        stack.push({ kind: "substitution", depth: 0 });
        i += 1;
        continue;
      }
      if (!run) run = { start: i, text: "" };
      run.text += c;
      continue;
    }
    if (c === '"' || c === "'") {
      i += 1;
      while (i < text.length && text[i] !== c) i += text[i] === "\\" ? 2 : 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i);
      if (i === -1) break;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i) + 1;
      if (i === 0) break;
      continue;
    }
    if (c === "/") {
      const prev = text.slice(0, i).replace(/\s+$/, "").slice(-1);
      if (prev === "" || "(,=:[!&|?{};+-*%~^".includes(prev)) {
        i += 1;
        let inClass = false;
        while (i < text.length) {
          const r = text[i];
          if (r === "\\") i += 1;
          else if (r === "[") inClass = true;
          else if (r === "]") inClass = false;
          else if (r === "/" && !inClass) break;
          else if (r === "\n") break;
          i += 1;
        }
        continue;
      }
    }
    if (frame?.kind === "substitution") {
      if (c === "{") frame.depth += 1;
      else if (c === "}") {
        if (frame.depth === 0) stack.pop();
        else frame.depth -= 1;
      }
    }
  }
  return runs;
}

function tCallsInTemplateText(text: string): number[] {
  const lines: number[] = [];
  const stack: Array<{ kind: "template" } | { kind: "substitution"; depth: number }> = [];
  const top = (): (typeof stack)[number] | undefined => stack[stack.length - 1];
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "\\") {
      i += 1;
      continue;
    }
    const frame = top();
    const inText = frame?.kind === "template";
    if (c === "`") {
      if (inText) stack.pop();
      else stack.push({ kind: "template" });
      continue;
    }
    if (inText) {
      if (c === "$" && text[i + 1] === "{") {
        stack.push({ kind: "substitution", depth: 0 });
        i += 1;
        continue;
      }
      if (text.startsWith('t("', i) && !/[\w$.]/.test(text[i - 1] ?? "")) {
        lines.push(text.slice(0, i).split("\n").length);
      }
      continue;
    }
    if (c === '"' || c === "'") {
      i += 1;
      while (i < text.length && text[i] !== c) i += text[i] === "\\" ? 2 : 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i);
      if (i === -1) break;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i) + 1;
      if (i === 0) break;
      continue;
    }
    if (c === "/") {
      const prev = text.slice(0, i).replace(/\s+$/, "").slice(-1);
      if (prev === "" || "(,=:[!&|?{};+-*%~^".includes(prev)) {
        i += 1;
        let inClass = false;
        while (i < text.length) {
          const r = text[i];
          if (r === "\\") i += 1;
          else if (r === "[") inClass = true;
          else if (r === "]") inClass = false;
          else if (r === "/" && !inClass) break;
          else if (r === "\n") break;
          i += 1;
        }
        continue;
      }
    }
    if (frame?.kind === "substitution") {
      if (c === "{") frame.depth += 1;
      else if (c === "}") {
        if (frame.depth === 0) stack.pop();
        else frame.depth -= 1;
      }
    }
  }
  return lines;
}

test("a t() call outside an interpolation never reaches a string the agent reads", () => {
  for (const name of screens()) {
    const hits = tCallsInTemplateText(source(name));
    assert.deepEqual(
      hits,
      [],
      `${name}: t() sits in template text at line(s) ${hits.join(", ")} — it is sent verbatim, not translated`,
    );
  }
});

function elementTextIn(run: string): string[] {
  const found: string[] = [];
  for (const between of run.matchAll(/>([^<>]*)</g)) found.push(between[1] ?? "");
  const head = /^([^<>]*)</.exec(run);
  if (head) found.push(head[1] ?? "");
  const tail = />([^<>]*)$/.exec(run);
  if (tail) found.push(tail[1] ?? "");
  return found;
}

test("a phrase the dictionary already translates is never left bare in element text", () => {
  for (const name of screensThatTranslateThroughT()) {
    const text = source(name);
    for (const run of templateTextRuns(text)) {
      for (const between of elementTextIn(run.text)) {
        const phrase = between.trim();
        if (!Object.hasOwn(ja, phrase)) continue;
        const line = text.slice(0, run.start).split("\n").length;
        assert.fail(
          `${name}:${line}: ${JSON.stringify(phrase)} sits bare in element text, but the catalog ` +
            `translates it to ${JSON.stringify(ja[phrase])} — a Japanese reader sees the English. ` +
            `Wrap it as \${t(${JSON.stringify(phrase)})}. A substitution ends the run it sits in, so ` +
            `text touching one is read from the run edge, not from a tag. This gate walks every ` +
            `screen, so a file upstream adds is covered the moment its copy enters the catalog.`,
        );
      }
    }
  }
});
