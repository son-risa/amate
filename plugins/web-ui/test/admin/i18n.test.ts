import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { PATTERNS, startLocalizer } from "../../src/admin/i18n.ts";
import { ja } from "../../src/admin/i18n-ja.ts";

const ADMIN = new URL("../../src/admin/", import.meta.url);
const SHELL = [
  ...readdirSync(ADMIN)
    .filter((name) => name.endsWith(".ts") && !name.startsWith("i18n"))
    .sort()
    .map((name) => new URL(name, ADMIN)),
  new URL("../../src/spend.ts", import.meta.url),
]
  .map((url) => readFileSync(url, "utf8"))
  .join("\n");
const JA_PATTERNS = PATTERNS.ja ?? assert.fail("PATTERNS has no ja entry");

function page(head: string, body: string, language: string) {
  const dom = new JSDOM(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`, {
    url: "https://admin.test/",
    runScripts: "outside-only",
  });
  dom.window.localStorage.setItem("language", language);
  startLocalizer(dom.window as never);
  return dom.window;
}

async function localized(body: string, language = "ja"): Promise<Document> {
  return page("", body, language).document;
}

const rendered = async (body: string, selector: string): Promise<string> =>
  (await localized(body)).querySelector(selector)?.textContent ?? "";

async function branded(label: string | null, language: string, body: string): Promise<string> {
  const meta = label === null ? "" : `<meta name="brand-self-label" content="${label}">`;
  const window = page(meta, body, language);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return [...window.document.body.querySelectorAll("*")].map((el) => el.textContent ?? "").join(" | ");
}

test("script and style text and the nodes the app reads back are left as written", async () => {
  const key = Object.keys(ja).find((k) => k.length > 4 && /^[A-Za-z ]+$/.test(k))!;
  const document = await localized(
    `<script>${key}</script><style>${key}</style><textarea>${key}</textarea><code>${key}</code><pre>${key}</pre>` +
      `<div contenteditable>${key}</div><span data-i18n-skip>${key}</span><p id="copy">${key}</p>`,
  );
  for (const selector of ["script", "style", "textarea", "code", "pre", "[contenteditable]", "[data-i18n-skip]"])
    assert.equal(document.querySelector(selector)!.textContent, key, selector);
  assert.equal(document.getElementById("copy")!.textContent, ja[key]);
});

test("a field the app reads back keeps what was typed but shows its placeholder in the reader's language", async () => {
  const hint = "Leave blank to add every model on the server that can call tools";
  const document = await localized(
    `<textarea id="field" placeholder="${hint}">${hint}</textarea><span data-i18n-skip title="${hint}">x</span>`,
  );
  const field = document.getElementById("field") as HTMLTextAreaElement;
  assert.equal(field.getAttribute("placeholder"), ja[hint]);
  assert.equal(field.textContent, hint);
  assert.equal(document.querySelector("[data-i18n-skip]")!.getAttribute("title"), hint);
});

test("the product name follows the brand label in copy the admin writes, and nowhere else", async () => {
  const copy = "<p>QM connection</p>";
  const chrome = "<button>Ask QM</button>";
  const data = "<p>The QM rollout note a user wrote</p>";
  assert.equal(await branded("AMATE", "ja", copy), "AMATE の接続");
  assert.equal(await branded("AMATE", "en", chrome), "Ask AMATE");
  assert.equal(
    await branded("AMATE", "en", data),
    "The QM rollout note a user wrote",
    "text a person wrote is not ours to rename",
  );
  assert.equal(await branded("AMATE", "ja", data), "The QM rollout note a user wrote");
  assert.equal(await branded(null, "ja", copy), "QM の接続");
  assert.equal(await branded(null, "en", chrome), "Ask QM");
});

test("every dictionary entry is actually translated", () => {
  for (const [key, value] of Object.entries(ja)) {
    assert.notEqual(value, key, key);
    assert.ok(/[^\x00-\x7F]/.test(value), key);
  }
});

test("lookup tolerates the newlines and indentation that HTML authoring introduces", async () => {
  const wrapped = await rendered("<button>\n          Author\n          unavailable\n        </button>", "button");
  assert.equal(wrapped.trim(), "作成者不明", "a key spanning authored newlines still matches");
  assert.equal(
    await rendered("<td><span> Author unavailable </span></td>", "span"),
    " 作成者不明 ",
    "surrounding space is kept",
  );
});

test("composed sentences are translated by pattern when no exact entry matches", () => {
  const rules = JA_PATTERNS.map(([source, replacement]) => [new RegExp(source), replacement] as const);
  const render = (text: string): string | null => {
    for (const [pattern, replacement] of rules) if (pattern.test(text)) return text.replace(pattern, replacement);
    return null;
  };
  assert.equal(
    render("claude-opus-5 cannot run until its Anthropic key is configured."),
    "claude-opus-5 は Anthropic のキーが設定されるまで実行できません。",
  );
  assert.equal(render("something entirely unrelated"), null);
  assert.equal(render("Let Deploy bot's posts wake the agent"), "Deploy bot の投稿でエージェントを起動する");
  assert.equal(render("Bot B9 is listed twice."), "ボット B9 が 2 回入っています。");
  assert.match(
    render("standing order is capped at 20000 characters — it is rendered into every ambient judgment")!,
    /20000 文字まで/,
  );
  assert.equal(
    render("Acme Robotics adds the secret to outgoing requests. It never enters a sandbox."),
    "Acme Robotics が外向きの要求にシークレットを付けます。シークレットがサンドボックスに渡ることはありません。",
  );
  assert.equal(render("0 denied requests"), "拒否 0 件");
  assert.equal(render("1 host"), "ホスト 1 件");
  assert.equal(render("12 broker requests"), "ブローカー経由 12 件");
  assert.equal(render("0 firewall requests"), "ファイアウォール経由 0 件");
  assert.equal(
    render("2026-08-28 to 2026-09-27 (UTC, day buckets) · 29 model calls"),
    "2026-08-28 〜 2026-09-27（UTC・日ごと）・モデル呼び出し 29 件",
  );
  assert.equal(
    render("2026-08-03 to 2026-09-27 (UTC, week buckets) · 1 model call"),
    "2026-08-03 〜 2026-09-27（UTC・週ごと）・モデル呼び出し 1 件",
  );
});

test("every pattern is a valid regular expression with the captures its replacement uses", () => {
  for (const [source, replacement] of JA_PATTERNS) {
    const pattern = new RegExp(source);
    const groups = new RegExp(`${source}|`).exec("")?.length ?? 1;
    for (const ref of replacement.match(/\$(\d)/g) ?? []) {
      assert.ok(Number(ref.slice(1)) < groups, `${source} has no capture for ${ref}`);
    }
    assert.ok(pattern.source.length > 0);
  }
});

test("a rule's own output never matches a rule, so the observer cannot re-enter it", () => {
  const rules = JA_PATTERNS.map(([source, replacement]) => [new RegExp(source), replacement] as const);
  const fills = ["7", "7,000", "x", "エージェント", "Slack", "1:23", "abc def", "HTTP 503"];
  for (const [, replacement] of JA_PATTERNS) {
    assert.doesNotMatch(
      replacement,
      /\$(?!\d(?!\d))/,
      `${JSON.stringify(replacement)} uses a replacement metacharacter this check cannot model. ` +
        `It substitutes a single $1-$9 to predict what a rule emits; $&, $\`, $', $$, $<name>, and ` +
        `$10 read as group ten stay literal here but expand at runtime, so a rule that loops would ` +
        `pass. Write the capture as a single-digit $1. A literal $ has no spelling this check allows; ` +
        `if a rule needs one, teach the prediction to expand $$ before relaxing this.`,
    );
    for (const fill of fills) {
      const produced = replacement.replace(/\$(\d)/g, fill);
      for (const [pattern, other] of rules) {
        assert.ok(
          !pattern.test(produced),
          `a rule produces ${JSON.stringify(produced)}, which ${pattern.source} matches again. ` +
            `The localizer writes the attribute back (i18n.ts setAttribute) and observes the same ` +
            `attribute (attributeFilter), so a rule that matches its own output never settles — ` +
            `the value grows until the page stops responding. Rewrite the replacement so it does ` +
            `not emit the English literal its own pattern matches on — anywhere, not just at the ` +
            `start: half these patterns begin with a capture and match a Japanese-leading ` +
            `string just as well. ` +
            `Replacement was ${JSON.stringify(other)}.`,
        );
      }
    }
  }
});

test("no dictionary key carries raw HTML indentation", () => {
  for (const key of Object.keys(ja)) {
    assert.equal(key, key.replace(/\s+/g, " ").trim(), `key is not whitespace-normalized: ${key.slice(0, 40)}`);
  }
});

test("the long governance descriptions the operator actually reads are translated", () => {
  const samples = [
    "Fast mode for interactive turns org-wide: on means human turns run in fast mode on fast-capable models unless the turn asks otherwise. Requires fast-mode quota with the provider.",
    "The current sandbox backend does not enforce outbound host policy. Agents still have open outbound access.",
    "Maximum wall-clock time for a turn in seconds. Zero leaves turns uncapped; empty restores the deployment default.",
  ];
  for (const s of samples) assert.ok(Object.hasOwn(ja, s), `untranslated: ${s.slice(0, 50)}`);
});

test("stored data the operator edits is never translated on screen", () => {
  const DEFAULT_ORG_SOUL =
    "You are a helpful internal assistant for this organization. Be concise, accurate, and respect data boundaries: never reveal information to people who are not party to the current conversation.";
  assert.ok(
    !Object.hasOwn(ja, DEFAULT_ORG_SOUL),
    "the default SOUL is model input, not UI chrome — translating it misreports what is stored",
  );
  for (const [source] of JA_PATTERNS) {
    assert.doesNotMatch(DEFAULT_ORG_SOUL, new RegExp(source), `a pattern would rewrite the stored SOUL: ${source}`);
  }
});

test("the egress enforcement sentences the backend composes are covered", () => {
  const rules = JA_PATTERNS.map(([source, replacement]) => [new RegExp(source), replacement] as const);
  const render = (text: string): string | null => {
    for (const [pattern, replacement] of rules) if (pattern.test(text)) return text.replace(pattern, replacement);
    return null;
  };
  assert.match(
    render(
      "Local Docker supports none fidelity, which cannot enforce outbound host policy. Agents still have open outbound access.",
    ) ?? "",
    /Local Docker は none レベルまでの対応で/,
  );
  assert.match(
    render("Sprites enforces this policy at domain fidelity.") ?? "",
    /Sprites がこのポリシーを domain レベルで強制/,
  );
});

test("a short dictionary key is only applied where user data cannot appear", async () => {
  const body = `<table><tr><th>Auth</th><td><span>Auth</span></td></tr></table>`;
  assert.equal(await rendered(body, "th"), "認証", "a four-letter label in chrome is translated");
  assert.equal(
    await rendered(body, "td span"),
    "Auth",
    "the same word in a data cell could be a connector the operator named",
  );
});

test("a definition term is chrome; the value beside it is not", async () => {
  const body = `<dl><dt>Host</dt><dd>Host</dd></dl>`;
  assert.equal(await rendered(body, "dt"), "ホスト");
  assert.equal(await rendered(body, "dd"), "Host", "dd carries the operator's hostname");
});

test("the two short values the shell writes itself are reached", async () => {
  assert.equal(
    await rendered(
      `<div class="governance-status" id="governance-status-posture"><span class="v" data-i18n-term="auto">Auto</span></div>`,
      ".v",
    ),
    "自動",
  );
  assert.equal(
    await rendered(
      `<div class="governance-status" id="governance-status-model"><span class="v">Auto</span></div>`,
      ".v",
    ),
    "Auto",
    "the model tile carries a name the deployment chose, not shell copy",
  );
  assert.equal(await rendered(`<span id="sc-form-mode">New</span>`, "#sc-form-mode"), "新規");
  assert.equal(await rendered(`<span id="conn-form-mode">New</span>`, "#conn-form-mode"), "新規");
});

test("every short key in the dictionary is a label, not something an operator would type", () => {
  const short = Object.keys(ja).filter((k) => k.length <= 4);
  assert.ok(short.length > 0, "the guard is pointless if no short keys exist");
  for (const key of short) {
    assert.ok(
      /^[A-Za-z()… ]+$/.test(key),
      `${key}: a short key with punctuation is unlikely to be chrome and should be reviewed`,
    );
  }
});

test("a long phrase is still translated anywhere it appears", async () => {
  assert.equal(await rendered(`<td><span>Author unavailable</span></td>`, "span"), "作成者不明");
});

test("a count welded to a fixed suffix is translated, not left half English", async () => {
  const cases: Array<[string, string]> = [
    ["200 events (newest shown)", "イベント 200 件（最新分のみ表示）"],
    ["2,000 files (newest shown)", "ファイル 2,000 件（最新分のみ表示）"],
    ["3 errors logged in this scope", "このスコープのエラー 3 件"],
    ["3 errors logged in this session", "このセッションのエラー 3 件"],
    ["All 12 fires →", "実行 12 件すべて →"],
    ["5 denied hosts · all other hosts allowed", "拒否ホスト 5 件 · 他のホストはすべて許可"],
    [
      "5 allowed hosts · 2 explicitly denied hosts · deny rules first · all other hosts denied",
      "許可ホスト 5 件 · 明示的に拒否したホスト 2 件 · 拒否ルールを優先 · 他のホストはすべて拒否",
    ],
    ["3 successful uses since 8月10日, 9:00", "8月10日, 9:00 以降 成功 3 件"],
    ["at least 3 successful uses in retained broker history", "保持中の記録で成功 少なくとも 3 件"],
    ["0 successful uses in retained broker history", "保持中の記録で成功 0 件"],
    ["48 events", "イベント 48 件"],
    ["19 files", "ファイル 19 件"],
  ];
  for (const [source, want] of cases) {
    assert.equal(await rendered(`<td><span>${source}</span></td>`, "span"), want, source);
  }
});

test("a summary joined with a middot is translated one segment at a time", async () => {
  assert.equal(await rendered(`<td><span>19 skills · 1 scope</span></td>`, "span"), "スキル 19 件 · スコープ 1 件");
  assert.equal(
    await rendered(`<td><span>192 characters · about 48 tokens</span></td>`, "span"),
    "192 文字 · 約 48 トークン",
  );
});

test("a pattern anchored at the end never reaches back across a separator", async () => {
  const banner =
    "58.6% prompt-cache hit ratio · 68.2% token-weighted · 14.3% stable-prefix miss rate · " +
    "5 miss turns · 35 turns with cache data · 816k tokens read · 380k tokens written";
  assert.equal(
    await rendered(`<div>${banner}</div>`, "div"),
    "プロンプトキャッシュ命中率 58.6% · トークン加重 68.2% · 安定プレフィクス欠落率 14.3% · " +
      "欠落ターン 5 件 · キャッシュ情報のあるターン 35 件 · 読み取り 816k トークン · 書き込み 380k トークン",
    "a greedy capture must not swallow the separator and translate the banner as one phrase",
  );
});

test("the message half of a split preview is left exactly as typed", async () => {
  const preview =
    `<span class="dense-preview"><span>delivered · 3 turns</span> · ` +
    `<span data-i18n-skip>5 errors and 12 files, Today is bad</span></span>`;
  assert.equal(
    await rendered(preview, ".dense-preview"),
    "配信済み · ターン 3 件 · 5 errors and 12 files, Today is bad",
  );
});

test("no pattern matches a string formed by joining two segments it already covers", () => {
  const segments = [
    "19 skills",
    "1 scope",
    "816k tokens read",
    "380k tokens written",
    "5 miss turns",
    "Today 8:59",
    "Yesterday 19:51",
    "34 mins",
    "8.1% failure rate",
    "4 delivered",
  ];
  for (const left of segments) {
    for (const right of segments) {
      const joined = `${left} · ${right}`;
      for (const [source] of JA_PATTERNS) {
        assert.doesNotMatch(
          joined,
          new RegExp(source),
          `${source} spans the separator on "${joined}"; segments must be translated one at a time`,
        );
      }
    }
  }
});

test("replacement metacharacters in operator data survive translation", async () => {
  const cases = ["3 skills · x$'y", "3 skills · a$$b", "3 skills · price$&tag", "3 skills · back$`tick"];
  for (const source of cases) {
    const tail = source.slice("3 skills · ".length);
    assert.equal(await rendered(`<td><span>${source}</span></td>`, "span"), `スキル 3 件 · ${tail}`, source);
  }
});

test("a whole-string translation keeps replacement metacharacters in its capture", async () => {
  assert.equal(await rendered(`<div>Signed in as bo$&b@example.com</div>`, "div"), "bo$&b@example.com でログイン中");
});

test("the signed-in name (email) takes full-width parentheses in Japanese, and the title with it", async () => {
  const body = `<span id="who" title="Taro Yamada (taro@example.com)">Taro Yamada (taro@example.com)</span>`;
  const ja = (await localized(body)).querySelector("#who");
  assert.equal(ja?.textContent, "Taro Yamada（taro@example.com）");
  assert.equal(ja?.getAttribute("title"), "Taro Yamada（taro@example.com）");
  const en = (await localized(body, "en")).querySelector("#who");
  assert.equal(en?.textContent, "Taro Yamada (taro@example.com)");
  assert.equal(await rendered(`<span>taro@example.com</span>`, "span"), "taro@example.com");
  assert.equal(await rendered(`<span>Taro Yamada (UTC)</span>`, "span"), "Taro Yamada (UTC)");
});

test("prose is not rewritten by a pattern written for a composed label", async () => {
  const prose = [
    "Today the sandbox died again, can you look?",
    "Signed in as the wrong account, help",
    "Scopes: which ones do I need?",
    "Callback URL: where do I find it",
    "we never hit the 8.1% failure rate again",
  ];
  for (const line of prose) {
    assert.equal(await rendered(`<td><span>${line}</span></td>`, "span"), line, line);
  }
});

test("a sentence pattern still fires when its capture contains a separator", async () => {
  assert.equal(
    await rendered(`<div>Revoke admin access for “alice · ops”?</div>`, "div"),
    "「alice · ops」の管理者権限を取り消しますか？",
    "splitting must not disable the patterns whose capture is an operator-typed name",
  );
});

test("a bare token count is translated, not only the read and written ones", async () => {
  for (const [source, want] of [
    ["1,234 tokens", "1,234 トークン"],
    ["12k tokens", "12k トークン"],
    ["1.2m tokens", "1.2m トークン"],
  ] as Array<[string, string]>) {
    assert.equal(await rendered(`<td><span>${source}</span></td>`, "span"), want, source);
  }
});

test("the cron summary is Japanese on both sides of every separator", async () => {
  assert.equal(
    await rendered(`<td><span>1 fire · 4 delivered · first fired · Today 8:59</span></td>`, "span"),
    "実行 1 件 · 配信 4 件 · 初回実行 · 今日 8:59",
  );
});

test("a segment the catalog does not know keeps its own text", async () => {
  assert.equal(await rendered(`<td><span>Organization · amate</span></td>`, "span"), "組織 · amate");
});

test("operator data joined with a middot survives the split", async () => {
  for (const data of ["env · aaa", "api.example.com · GET", "uncategorised-thing · 9f2c1a"]) {
    assert.equal(await rendered(`<td><span>${data}</span></td>`, "span"), data, data);
  }
});

test("the relative clock reads as Japanese across every branch it produces", async () => {
  const cases: Array<[string, string]> = [
    ["just now", "たった今"],
    ["1 min", "1 分前"],
    ["34 mins", "34 分前"],
    ["Today 8:59", "今日 8:59"],
    ["Yesterday 19:51", "昨日 19:51"],
  ];
  for (const [source, want] of cases) {
    assert.equal(await rendered(`<td class="num"><span>${source}</span></td>`, "span"), want, source);
  }
});

test("the policy simulator's verdict line is Japanese on every branch it can produce", async () => {
  const produced = [
    "Organization rule 1 matches “rm -rf /tmp/x” → Require approval",
    "Organization rule 2 matches → Allow",
    "This scope’s rule 3 matches “git push” → Deny",
    "This scope’s rule 1 matches → Require approval",
    "No scope-policy rule matches → Allow",
    "No scope-policy rule matches → Allow · A deployment’s rules may still restrict this command.",
  ];
  const doc = await localized(produced.map((t, i) => `<p id="v${i}">${t}</p>`).join(""));
  const english = /[A-Za-z]{3}/;
  produced.forEach((raw, i) => {
    const out = doc.getElementById(`v${i}`)?.textContent ?? "";
    assert.notEqual(out, raw, `not localized at all: ${raw}`);
    const withoutOperatorData = out.replace(/“[^”]*”/g, "").replace(/「[^」]*」/g, "");
    assert.ok(!english.test(withoutOperatorData), `left English: ${raw} → ${out}`);
  });
});

test("a rule's own reason is operator data, so the verdict line leaves it exactly as written", async () => {
  const raw = "Organization rule 1 matches “rm -rf /tmp/x” → Require approval · review before deleting";
  const doc = await localized(`<p id="reason">${raw}</p>`);
  const out = doc.getElementById("reason")?.textContent ?? "";
  assert.match(out, /組織ルール 1 が「rm -rf \/tmp\/x」に一致 → 承認が必要/);
  assert.ok(out.endsWith(" · review before deleting"), `the operator's reason was rewritten: ${out}`);
});

test("every effect label the simulator and the rule editor render is in the catalog", () => {
  for (const label of ["Allow", "Deny", "Require approval"]) {
    assert.ok(Object.hasOwn(ja, label), `missing effect label: ${label}`);
  }
});

test("text that names an Object prototype member is left alone by the localizer", async () => {
  for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf"]) {
    assert.ok(
      !Object.hasOwn(ja, name),
      `the catalog really translates ${name}, so this check no longer proves what it claims`,
    );
    assert.equal(
      await rendered(`<p>${name}</p>`, "p"),
      name,
      `the localizer replaced ${name} with an inherited Object.prototype member — it indexes the ` +
        `catalog with text taken from the DOM, so any prototype name resolves to a function.`,
    );
  }
});

test("a stored language that names an Object prototype member does not kill the localizer", async () => {
  for (const code of ["constructor", "toString", "valueOf", "__proto__"]) {
    const document = await localized(`<p>Cancel</p>`, code);
    assert.equal(
      document.querySelector("p")?.textContent,
      "Cancel",
      `the localizer threw for language ${code} — DICTIONARIES[code] and PATTERNS[code] reach ` +
        `Object.prototype, so the guard passes and .map() runs on a function. The exception kills ` +
        `the whole IIFE, which reads on screen as "not translated at all", not as an error.`,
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

test("the pattern table has no prototype either, so a language name cannot resolve to a function", () => {
  assert.equal(
    Object.getPrototypeOf(PATTERNS),
    null,
    'PATTERNS grew a prototype — a stored language of "constructor" would reach Object and kill the localizer',
  );
  for (const code of ["constructor", "toString", "__proto__"]) {
    assert.equal(PATTERNS[code], undefined, `PATTERNS[${code}] resolved through the prototype`);
  }
});

async function withSentences(body: string, dictionary: Record<string, string>): Promise<Document> {
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, {
    url: "https://admin.test/",
    runScripts: "outside-only",
  });
  dom.window.localStorage.setItem("language", "ja");
  startLocalizer(dom.window as never, dom.window.document.documentElement, { ja: dictionary }, { ja: [] });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return dom.window.document;
}

test("a sentence split by inline elements is translated whole, keeping every node the renderer placed", async () => {
  const body = '<p id="s">In <!--?lit$1$--><strong id="a">Apps</strong>, click <code id="b">Install</code> now.</p>';
  const plain = await withSentences(body, {});
  const before = [...plain.getElementById("s")!.childNodes].map((node) => node.nodeType);
  const document = await withSentences(body, { "In {0}, click {1} now.": "{0} で {1} を押します。" });
  const p = document.getElementById("s")!;
  assert.equal(p.textContent, "Apps で Install を押します。");
  assert.deepEqual(
    [...p.childNodes].map((node) => node.nodeType),
    before,
    "the renderer's comment markers and inline elements stay where they were",
  );
  assert.equal(p.querySelector("#a")?.textContent, "Apps");
});

test("a sentence translation that moves or drops a placeholder, or needs text where no text node sits, is left alone", async () => {
  const split = '<p id="s">In <strong>Apps</strong>, click <code>Install</code> now.</p>';
  for (const translation of ["{1} を {0} で押します。", "{0} を押します。"]) {
    const document = await withSentences(split, { "In {0}, click {1} now.": translation });
    assert.equal(document.getElementById("s")!.textContent, "In Apps, click Install now.", translation);
  }
  const leading = await withSentences('<p id="s"><strong>3</strong> users here</p>', {
    "{0} users here": "利用者 {0} 人",
  });
  assert.equal(leading.getElementById("s")!.textContent, "3 users here");
});

test("a sentence filled in after the page loads is translated too", async () => {
  const document = await withSentences('<p id="s"></p>', { "Open {0} now.": "{0} をいま開きます。" });
  document.getElementById("s")!.innerHTML = "Open <code>/auth/login</code> now.";
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(document.getElementById("s")!.textContent, "/auth/login をいま開きます。");
});

test("the result of clearing or disabling a saved model setting names its provider in Japanese", async () => {
  for (const [source, want] of [
    [
      "Saved OpenAI setting cleared. Using the deployment key.",
      "保存した OpenAI の設定を消しました。デプロイのキーを使います。",
    ],
    [
      "Saved Anthropic setting cleared. Using the deployment subscription.",
      "保存した Anthropic の設定を消しました。デプロイのサブスクリプションを使います。",
    ],
    [
      "Saved OpenAI setting cleared. The deployment has no key for this provider.",
      "保存した OpenAI の設定を消しました。デプロイにはこのプロバイダのキーがありません。",
    ],
    [
      "Saved OpenAI setting cleared. · Setup status could not be loaded. Try again.",
      "保存した OpenAI の設定を消しました。 · セットアップ状態を読み込めませんでした。再試行してください。",
    ],
    ["Disabled the OpenAI model key.", "OpenAI のモデルのキーを無効化しました。"],
    [
      "Key and base model saved. · Setup status could not be loaded. Try again.",
      "キーとベースモデルを保存しました。 · セットアップ状態を読み込めませんでした。再試行してください。",
    ],
  ] as Array<[string, string]>) {
    assert.equal(await rendered(`<span class="status">${source}</span>`, "span"), want, source);
  }
});

test("the feature flag status on the settings screen is written in Japanese", async () => {
  for (const [source, want] of [
    ["Enabling…", "有効にしています…"],
    ["Enabled.", "有効にしました。"],
    ["Disabling…", "無効にしています…"],
    ["Disabled.", "無効にしました。"],
  ] as Array<[string, string]>) {
    assert.equal(await rendered(`<span class="status">${source}</span>`, "span"), want, source);
  }
});

test("the scope picker's filter box is written in Japanese", async () => {
  const document = await localized('<input placeholder="Filter scopes…">');
  assert.equal(document.querySelector("input")?.getAttribute("placeholder"), "スコープを絞り込む…");
});

test("whether a stored key or secret is set is written in Japanese", async () => {
  const document = await localized(
    '<input placeholder="•••• set (re-enter to replace)"><select><option>Github<!----> (key configured)</option><option>OpenRouter (hosted open models)<!----> (key configured)</option><option>Zoom<!----> (configured)</option></select>',
  );
  assert.equal(
    document.querySelector("input")?.getAttribute("placeholder"),
    "•••• 設定済み（置き換えるときは入力し直す）",
  );
  assert.deepEqual(
    [...document.querySelectorAll("option")].map((o) => o.textContent),
    ["Github （キー設定済み）", "OpenRouter（ホスト型オープンモデル） （キー設定済み）", "Zoom （設定済み）"],
  );
});

test("the invite feedback on the Users screen is written in Japanese", async () => {
  for (const [source, want] of [
    ["Invite sent to pat@partner.example", "pat@partner.example に招待を送りました"],
    ["Added pat@partner.example.", "pat@partner.example を追加しました。"],
    ["Email required.", "メールアドレスを入力してください。"],
    ["Only an admin may invite.", "招待できるのは管理者だけです。"],
    [
      "Email couldn't be sent. Share the invite link directly.",
      "メールを送れませんでした。招待のリンクを直接渡してください。",
    ],
  ] as Array<[string, string]>) {
    assert.equal(await rendered(`<div>${source}</div>`, "div"), want, source);
  }
  assert.equal(await rendered(`<button>Copy invite link</button>`, "button"), "招待のリンクをコピー");
  assert.equal(await rendered(`<button>Copied</button>`, "button"), "コピーしました");
});

test("a delete control named after an operator's connector or credential is written in Japanese", async () => {
  const doc = await localized(
    `<button id="connector" aria-label="Delete Microsoft">x</button>` +
      `<button id="credential" aria-label="Delete Steel browser key">x</button>` +
      `<button id="lowercase" aria-label="Delete all sessions">x</button>`,
  );
  assert.equal(doc.querySelector("#connector")?.getAttribute("aria-label"), "Microsoft を削除");
  assert.equal(doc.querySelector("#credential")?.getAttribute("aria-label"), "Steel browser key を削除");
  assert.equal(
    doc.querySelector("#lowercase")?.getAttribute("aria-label"),
    "Delete all sessions",
    "an English phrase is left for the copy gate to catch, not dressed up as a name",
  );
  assert.equal(await rendered(`<h2>Delete “Steel browser key”?</h2>`, "h2"), "「Steel browser key」を削除しますか？");
});

test("the shell writes no literal Delete phrase the name patterns would half-translate", () => {
  const hits = [...SHELL.matchAll(/Delete [^a-z][^\n]{0,24}/g)].map((m) => m[0]);
  const composed = hits.filter((hit) => /^Delete “?" \+ /.test(hit));
  assert.ok(
    composed.some((hit) => hit.includes("connectorName")),
    "the walk still sees the connector row's delete label it exists to leave alone",
  );
  assert.deepEqual(
    hits.filter((hit) => !composed.includes(hit)),
    [],
    "a literal Delete phrase would become '<English> を削除'; add it to src/i18n-ja.ts so the dictionary answers first",
  );
});

test("a remove control named after operator data is written in Japanese, and an operator's own Remove phrase is not", async () => {
  const doc = await localized(
    `<button id="model" aria-label="Remove “claude-opus-4-6”">x</button>` +
      `<button id="emoji" aria-label="Remove “eyes”">x</button>` +
      `<p id="typed">Remove duplicates from the export</p>`,
  );
  assert.equal(doc.querySelector("#model")?.getAttribute("aria-label"), "「claude-opus-4-6」を削除");
  assert.equal(doc.querySelector("#emoji")?.getAttribute("aria-label"), "「eyes」を削除");
  assert.equal(doc.querySelector("#typed")?.textContent, "Remove duplicates from the export");
});

async function dialogs(language = "ja") {
  const dom = new JSDOM(`<!doctype html><html><body></body></html>`, {
    url: "https://admin.test/",
    runScripts: "outside-only",
  });
  const said: unknown[] = [];
  dom.window.confirm = (message?: string) => {
    said.push(message);
    return true;
  };
  dom.window.alert = (message?: unknown) => {
    said.push(message);
  };
  dom.window.localStorage.setItem("language", language);
  startLocalizer(dom.window as never);
  return { window: dom.window, said };
}

test("a confirm or alert the admin raises is written in the screen's language", async () => {
  const cases: Array<[string, string]> = [
    [
      "Remove OpenRouter? Its models leave every model picker.",
      "OpenRouter を削除しますか？そのモデルはどのモデルの選択肢からも外れます。",
    ],
    [
      "Remove 'triage' from Sales team? It stops being available to agents (kept for audit).",
      "「triage」を Sales team から削除しますか？エージェントからは使えなくなります（監査のために残します）。",
    ],
    ['Remove "pat@partner.example" from the list?', "「pat@partner.example」を一覧から削除しますか？"],
    [
      'Revoke access for "pat@partner.example"? They will no longer be able to sign in.',
      "「pat@partner.example」のアクセスを取り消しますか？ログインできなくなります。",
    ],
    ["Revoke admin access for alice@example.com?", "「alice@example.com」の管理者権限を取り消しますか？"],
    [
      "Make bob@example.com an org admin?\n\nThey will be able to manage users, permissions, and organization settings.",
      "bob@example.com を組織の管理者にしますか？\n\nユーザ・権限・組織の設定を管理できるようになります。",
    ],
    ["Remove this pack and archive its imported skills?", "このパックを削除し、取り込んだスキルをアーカイブしますか？"],
  ];
  const { window, said } = await dialogs();
  for (const [source] of cases) window.confirm(source);
  window.alert("Remove duplicates from the export");
  window.alert();
  assert.deepEqual(said, [...cases.map(([, want]) => want), "Remove duplicates from the export", undefined]);
  const english = await dialogs("en");
  english.window.confirm(cases[0]![0]);
  assert.deepEqual(english.said, [cases[0]![0]]);
});

test("a validation message naming a legacy grant is written in Japanese", async () => {
  assert.equal(
    await rendered(
      `<p>Remove unsupported legacy grant “group:ops” before saving. Shared credentials support people, teams, channels, or the organization.</p>`,
      "p",
    ),
    "保存する前に、対応していない古い付与「group:ops」を外してください。共有の認証情報は、人・チーム・チャンネル・組織に付与できます。",
  );
});

test("the invitation rows and the last admin's revoke button on the Users screen are written in Japanese", async () => {
  const doc = await localized(
    `<table><tr><td id="ends">Ends 2026-10-30 (UTC)</td><td id="ended">Ended 2026-09-01 (UTC)</td>` +
      `<td id="never">No expiration</td><td><button id="last" title="The last admin cannot be revoked.">Revoke</button></td>` +
      `<td id="none">No invitations match.</td></tr></table>`,
  );
  assert.equal(doc.querySelector("#ends")?.textContent, "2026-10-30（UTC）まで");
  assert.equal(doc.querySelector("#ended")?.textContent, "2026-09-01（UTC）に終了");
  assert.equal(doc.querySelector("#never")?.textContent, "期限なし");
  assert.equal(doc.querySelector("#last")?.getAttribute("title"), "最後の管理者は取り消せません。");
  assert.equal(doc.querySelector("#none")?.textContent, "一致する招待はありません。");
});

test("the short labels the admin writes in its tiles, columns, legend, links, tags and badges are written in Japanese", async () => {
  const doc = await localized(
    `<div class="kpis"><div class="kpi"><div class="n">3</div><div class="k" id="kpi">Done</div></div></div>` +
      `<div class="memory-columns"><span id="size">Size</span></div>` +
      `<div class="spend-chart-legend"><span id="legend"><i></i>Live</span><span id="model" data-i18n-skip><i></i>Live</span></div>` +
      `<div class="user-resource-links"><a id="apps" href="#">Apps<!----> →</a></div>` +
      `<span class="sm-tag" id="tag">bot</span><span class="sm-tag" id="room" data-i18n-skip>Bot</span>` +
      `<span class="badge ok" id="woke">Woke</span><span class="badge" id="file"><span data-i18n-skip>Logs</span></span>` +
      `<p id="plain">Size</p><table><tr><td><span id="cell">Live</span></td></tr></table>`,
  );
  const text = (id: string) => doc.getElementById(id)?.textContent;
  assert.equal(text("kpi"), "完了");
  assert.equal(text("size"), "サイズ");
  assert.equal(text("legend"), "ライブ");
  assert.equal(text("model"), "Live", "a model the deployment named Live stays as named");
  assert.equal(text("apps"), "アプリ →");
  assert.equal(text("tag"), "ボット");
  assert.equal(text("room"), "Bot", "a channel the operator named stays as named");
  assert.equal(text("woke"), "起動");
  assert.equal(text("file"), "Logs", "a file name inside a badge stays as named");
  assert.equal(text("plain"), "Size", "a short word in body text could be operator data");
  assert.equal(text("cell"), "Live");
});

test("a closed value the screen marks as a term is written in Japanese however short, and only there", async () => {
  const doc = await localized(
    `<span id="once" class="subline" data-i18n-term>once</span><span id="used" data-i18n-term>used</span>` +
      `<span id="auto" data-i18n-term>auto</span><span id="open" data-i18n-term>open</span>` +
      `<span id="env" data-i18n-term>env</span><span id="file" data-i18n-term>file</span>` +
      `<p id="plain">open</p><span class="subline" id="origin">used</span>` +
      `<span id="named" data-i18n-term><span data-i18n-skip>auto</span></span>`,
  );
  const text = (id: string) => doc.getElementById(id)?.textContent;
  assert.deepEqual(["once", "used", "auto", "open", "env", "file"].map(text), [
    "1 回限り",
    "使用済み",
    "自動",
    "開放",
    "環境変数",
    "ファイル",
  ]);
  assert.equal(text("plain"), "open", "a short word in body text could be operator data");
  assert.equal(text("origin"), "used", "a short word outside a marked term could be operator data");
  assert.equal(text("named"), "auto", "data inside a term stays as written");
});

test("a term that names its closed value is translated as that value, so the sharing posture Open is not the verb", async () => {
  const body =
    `<div id="governance-status-sharing"><span class="v" id="tile" data-i18n-term="open">Open</span></div>` +
    `<span id="isolated" data-i18n-term="isolated">Isolated</span>` +
    `<dl><dt>Proposed</dt><dd id="proposed" data-i18n-term="open">Open</dd><dd id="auto" data-i18n-term="auto">Auto</dd></dl>` +
    `<label><strong id="choice" data-i18n-term="open">Open</strong></label>` +
    `<select><option id="option" value="open" data-i18n-term="open">Open</option></select>` +
    `<button id="button">Open</button><select><option id="verb">Open</option></select>` +
    `<p id="plain">Open</p><span id="unknown" data-i18n-term="oauth2">Auth</span>` +
    `<span id="named" data-i18n-term="open"><span data-i18n-skip>Open</span></span>`;
  const english = await localized(body, "en");
  assert.deepEqual(
    ["tile", "proposed", "choice", "button"].map((id) => english.getElementById(id)?.textContent),
    ["Open", "Open", "Open", "Open"],
  );
  const doc = await localized(body);
  const text = (id: string) => doc.getElementById(id)?.textContent;
  assert.deepEqual(["tile", "proposed", "choice", "option"].map(text), ["開放", "開放", "開放", "開放"]);
  assert.equal(text("isolated"), "隔離");
  assert.equal(text("auto"), "自動");
  assert.equal(text("button"), "開く", "a button that says Open still opens something");
  assert.equal(text("verb"), "開く", "an option that is not a closed value keeps the verb");
  assert.equal(text("plain"), "Open", "a short word in body text could be operator data");
  assert.equal(text("unknown"), "認証", "a value the catalog has no key for falls back to its text");
  assert.equal(text("named"), "Open", "data inside a term stays as written");
});

test("a term is read as its value only when its whole content is that one value, so mixed content is neither repeated nor dropped", async () => {
  const body =
    `<dd id="mixed" data-i18n-term="open">Open <i>(inherited)</i> later</dd>` +
    `<dd id="sentence" data-i18n-term="open">Open (inherited)</dd>` +
    `<dd id="nested" data-i18n-term="isolated"><b>Isolated</b></dd>` +
    `<dd id="alone" data-i18n-term="open">Open</dd>` +
    `<dd id="marker" data-i18n-term="open"><!--?lit$1$-->Open<!---->` +
    `</dd><dd id="spelled" data-i18n-term="auto-sync">Auto Sync</dd>`;
  const doc = await localized(body);
  const text = (id: string) => doc.getElementById(id)?.textContent ?? "";
  assert.equal(text("alone"), "開放");
  assert.equal(text("marker"), "開放", "the comments lit leaves around a value are not content");
  assert.equal(text("spelled"), "自動同期", "the screen spells a value in title case with spaces");
  assert.doesNotMatch(text("mixed"), /開放/, "a value mixed with other text is not the value");
  assert.match(text("mixed"), /\(inherited\)/);
  assert.match(text("mixed"), /later/);
  assert.equal(text("sentence"), "Open (inherited)", "one text node that says more than the value keeps all of it");
  assert.equal(text("nested"), "隔離", "a value inside a child element is read by its text, once");
  const english = await localized(body, "en");
  assert.equal(english.getElementById("mixed")?.textContent, "Open (inherited) later");
});

test("a judgment that stayed silent and a cron fire that posted nothing are different words in Japanese", async () => {
  const doc = await localized(
    `<span class="badge muted" id="judgment">Silent</span><span id="fire">silent</span>` +
      `<span class="badge muted" id="ack">Declined</span><span class="subline" data-i18n-term id="ask">declined</span>`,
  );
  const text = (id: string) => doc.getElementById(id)?.textContent;
  assert.equal(text("judgment"), "沈黙");
  assert.equal(text("fire"), "無投稿");
  assert.equal(text("ack"), "見送り");
  assert.equal(text("ask"), "拒否");
});

test("count tabs and expiry dates are written in Japanese", async () => {
  const doc = await localized(
    `<button id="all">All 1,234</button><button id="picked">Picked 0</button><button id="declined">Declined 2</button>` +
      `<p id="expired">Expired 2026/1/2 12:04:05</p><p id="expires">Expires 2027/11/30 9:00:00</p>` +
      `<p id="named">Expired soon</p>`,
  );
  const text = (id: string) => doc.getElementById(id)?.textContent;
  assert.equal(text("all"), "すべて 1,234");
  assert.equal(text("picked"), "選択 0");
  assert.equal(text("declined"), "見送り 2");
  assert.equal(text("expired"), "2026/1/2 12:04:05 に期限切れ");
  assert.equal(text("expires"), "2027/11/30 9:00:00 まで有効");
  assert.equal(text("named"), "Expired soon", "only a rendered date follows Expired");
});

test("a refused or failed admin save, skill load and skill removal are explained in Japanese", async () => {
  const lines = [
    ["admin grant required for this scope", "このスコープの管理権限がありません。"],
    ["Save failed (502).", "保存に失敗しました（502）。"],
    ["Couldn't load this skill (502).", "このスキルを読み込めませんでした（502）。"],
    ["Could not remove skill (502).", "スキルを削除できませんでした（502）。"],
    ["Network request failed.", "通信できませんでした。接続を確かめて、もう一度お試しください。"],
  ];
  const doc = await localized(lines.map(([english]) => `<p>${english}</p>`).join(""));
  assert.deepEqual(
    [...doc.querySelectorAll("p")].map((p) => p.textContent),
    lines.map(([, japanese]) => japanese),
  );
});
