import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inheritedEnv } from "./fixture.ts";
import { REPO } from "./route-tables.ts";
import { countLayer, ledgerFiles, main, matchText, placeLine, readWordList, report } from "../private-words.ts";

const LAYER = join(dirname(fileURLToPath(import.meta.url)), "..");

const listOf = (words: Record<string, string>, literals?: string[]): string =>
  JSON.stringify({ words: Object.entries(words).map(([name, pattern]) => ({ name, pattern })), literals });
const list = readWordList(
  listOf({ hoge: "ほげ", tag: "TAG(?:-|\\s*\\d)", long: "ほげ株 会社" }, ["ほげほげ", "ほげ株"]),
);

const matched = (text: string): string[] => {
  const names: string[] = [];
  matchText(text, list, (name) => names.push(name));
  return names;
};

function withLayer(files: Record<string, string>, body: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "private-words-"));
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const minimal = { "deploy/layers/amate/six-lists/a.json": '{"a":"x"}', ".vicara/ledger/b.json": '["y"]' };

const stops = (files: Record<string, string>, expected: RegExp): void =>
  withLayer(files, (root) =>
    assert.throws(
      () => countLayer(root, list),
      (e: Error) => expected.test(e.message) && !e.message.includes("ほげ"),
    ),
  );

function places(root: string): string {
  let out = "";
  const counts = countLayer(root, list, (ledger, at, name) => (out += placeLine(ledger, at, name)));
  return out + report(counts, list);
}

test("the count walks every tracked file under deploy/layers/amate/six-lists/ and .vicara/ledger/", () => {
  const tracked = execFileSync("git", ["ls-files", "deploy/layers/amate/six-lists", ".vicara/ledger"], {
    cwd: REPO,
    encoding: "utf8",
  })
    .trim()
    .split("\n");
  assert.deepEqual(ledgerFiles(REPO), [...tracked].sort());
});

test("a file that is not JSON is counted as one whole text", () => {
  withLayer({ ...minimal, "deploy/layers/amate/six-lists/page.html": "<p>ほ&#x3052;</p>\n<p>ほげ</p>" }, (root) =>
    assert.ok(places(root).includes("deploy/layers/amate/six-lists/page.html\t1\t2\t0\t0\n")),
  );
});

test("a link under the ledger dirs, or dirs with no files at all, stop the count", () => {
  withLayer({ ...minimal, "deploy/layers/amate/six-lists/d/c.json": '["x"]' }, (root) => {
    symlinkSync("a.json", join(root, "deploy/layers/amate/six-lists/b.json"));
    assert.throws(
      () => countLayer(root, list),
      /deploy\/layers\/amate\/six-lists\/b\.json is neither a file nor a dir/,
    );
  });
  withLayer({ ...minimal }, (root) => {
    symlinkSync("missing.json", join(root, ".vicara/ledger/dangling.json"));
    assert.throws(() => countLayer(root, list), /\.vicara\/ledger\/dangling\.json is neither a file nor a dir/);
  });
  withLayer({}, (root) => {
    mkdirSync(join(root, "deploy/layers/amate/six-lists/empty"), { recursive: true });
    mkdirSync(join(root, ".vicara/ledger"), { recursive: true });
    assert.throws(() => countLayer(root, list), /deploy\/layers\/amate\/six-lists and \.vicara\/ledger hold no files/);
  });
});

test("a word is counted in a value, a key, a number and at every occurrence, and each place names keys by position only", () => {
  withLayer(
    {
      "deploy/layers/amate/six-lists/a.json": JSON.stringify({
        a: [{ b: "ほげとほげ" }],
        ほげ: "x",
        c: "TAG-1・TAG 2・TAGS",
      }),
      ".vicara/ledger/n.json": '{"t":[7,"ほげ"]}',
    },
    (root) => {
      const out = places(root);
      assert.deepEqual(out.split("\n").slice(0, 5), [
        ".vicara/ledger/n.json.#0[1]\thoge",
        "deploy/layers/amate/six-lists/a.json.#0[0].#0\thoge",
        "deploy/layers/amate/six-lists/a.json.#1 (key)\thoge",
        "deploy/layers/amate/six-lists/a.json.#2\ttag",
        "ledger\tstrings\thoge\ttag\tlong",
      ]);
      assert.ok(
        out.endsWith(
          ".vicara/ledger/n.json\t3\t1\t0\t0\ndeploy/layers/amate/six-lists/a.json\t7\t3\t2\t0\ntotal\t10\t4\t2\t0\n",
        ),
        "each place is one line, while the count keeps every match per ledger and in total",
      );
      assert.equal(out.includes("ほげ"), false, "the output must not repeat the text it matched");
    },
  );
  const digits = readWordList(listOf({ seven: "^7$", price: "^1\\.50$", one: "^1\\.0$" }));
  withLayer(
    { "deploy/layers/amate/six-lists/a.json": '{"t":[7, 1.50, 1.0]}', ".vicara/ledger/b.json": '["y"]' },
    (root) => {
      const counts = countLayer(root, digits)[1]!.counts;
      assert.deepEqual([counts.get("seven"), counts.get("price"), counts.get("one")], [1, 1, 1]);
    },
  );
});

test("a jsonl ledger is read line by line and names the line of each place", () => {
  withLayer({ ...minimal, ".vicara/ledger/c.jsonl": '{"a":"x"}\n\n{"a":"ほげ"}\n' }, (root) => {
    assert.ok(places(root).includes(".vicara/ledger/c.jsonl:3.#0\thoge"));
  });
});

test("each hit names the key that holds the string, and none for an array item outside a key or a whole text", () => {
  const dates = readWordList(listOf({ date: "20\\d\\d-\\d\\d-\\d\\d|\\d\\d-\\d\\d" }));
  withLayer(
    {
      "deploy/layers/amate/six-lists/a.json": '{"by":"hand, 2026-01-01","note":"10-08 に","x":{"at":["2026-01-01"]}}',
      "deploy/layers/amate/six-lists/page.html": "<p>2026-01-01</p>",
      ".vicara/ledger/c.jsonl": '["2026-01-01"]\n',
    },
    (root) => {
      const hits: [string, string, string | undefined][] = [];
      countLayer(root, dates, (ledger, at, _name, field) => hits.push([ledger, at, field]));
      assert.deepEqual(hits, [
        [".vicara/ledger/c.jsonl", ":1[0]", undefined],
        ["deploy/layers/amate/six-lists/a.json", ".#0", "by"],
        ["deploy/layers/amate/six-lists/a.json", ".#1", "note"],
        ["deploy/layers/amate/six-lists/a.json", ".#2.#0[0]", "at"],
        ["deploy/layers/amate/six-lists/page.html", "", undefined],
      ]);
    },
  );
});

test("a word in full width,behind an invisible character, or behind character references however often encoded is counted", () => {
  assert.deepEqual(matched("ＴＡＧ－７"), ["tag"]);
  assert.deepEqual(matched("ほ\u200bげ"), ["hoge"]);
  assert.deepEqual(matched("ほ\u034fげ・ほ\u115fげ"), ["hoge", "hoge"]);
  assert.deepEqual(matched("ほ&#12370;・ほ&#x3052;"), ["hoge", "hoge"]);
  assert.deepEqual(matched("ほ&amp;#12370;・ほ&amp;amp;#x3052;"), ["hoge", "hoge"]);
  assert.deepEqual(matched("ほ\u0000げ"), []);
  assert.deepEqual(matched("ほけ\u200b\u3099・ほけ&#x200b;&#x3099;"), ["hoge", "hoge"]);
});

test("a listed literal drops only the matches that lie inside it, so a longer word through it still counts", () => {
  assert.deepEqual(matched("ほげほげ"), []);
  assert.deepEqual(matched("ほげほげほげ"), ["hoge", "hoge", "hoge"]);
  assert.deepEqual(matched("ほげ株 会社"), ["long"]);
  assert.deepEqual(matched("ほげ株式"), ["hoge"]);
  assert.deepEqual(matched("ほげほげ_"), ["hoge", "hoge"]);
  const overlapping = readWordList(listOf({ kabu: "株" }, ["ほげ 株", "株 会社", "tag株"]));
  const kabu = (text: string): number => {
    let n = 0;
    matchText(text, overlapping, () => (n += 1));
    return n;
  };
  assert.deepEqual([kabu("ほげ 株 会社"), kabu("TAG株"), kabu("株")], [0, 0, 1]);
});

test("a pattern that matches an empty stretch stops the count", () => {
  for (const pattern of ["x*", "\\b", "(?=x)"]) {
    const empty = readWordList(listOf({ e: pattern }));
    assert.throws(() => matchText("a x", empty, () => undefined), /the pattern of e matched an empty stretch/);
  }
});

test("a missing ledger dir, a ledger that is not JSON, or one with no strings stops the count without quoting it", () => {
  stops({ "deploy/layers/amate/six-lists/a.json": '{"a":"x"}' }, /ENOENT/);
  stops({ ...minimal, ".vicara/ledger/bad.json": "{ほげ" }, /^\.vicara\/ledger\/bad\.json is not JSON$/);
  stops({ ...minimal, ".vicara/ledger/empty.json": "[]" }, /\.vicara\/ledger\/empty\.json holds no strings/);
  stops(
    { ...minimal, ".vicara/ledger/twice.json": '{"a":"ほげ","a":"x"}' },
    /^\.vicara\/ledger\/twice\.json repeats a key/,
  );
  stops(
    { ...minimal, ".vicara/ledger/twice.jsonl": '{"a":"x"}\n{"b":{"a":"x","a":"ほげ"}}\n' },
    /^\.vicara\/ledger\/twice\.jsonl:2 repeats/,
  );
});

test("a word list that would count wrongly is refused, and the refusal never quotes the list", () => {
  const refused = (value: unknown, expected: RegExp): void =>
    assert.throws(
      () => readWordList(typeof value === "string" ? value : JSON.stringify(value)),
      (e: Error) => expected.test(e.message) && !e.message.includes("ほげ"),
    );
  refused("{ほげ", /is not JSON/);
  refused("null", /is not a JSON object/);
  refused(
    '{"words":[{"name":"a","pattern":"ほげ"}],"words":[{"name":"b","pattern":"ぴよ"}]}',
    /^the word list repeats a key/,
  );
  refused('{"words":[{"name":"a","pattern":"ほげ","pattern":"ぴよ"}]}', /^the word list repeats a key/);
  refused({ words: [null] }, /word 0 needs a name and a pattern/);
  refused({}, /names no words/);
  refused({ words: [] }, /names no words/);
  refused({ words: [{ name: "a" }] }, /word 0 needs a name and a pattern/);
  refused({ words: [{ name: "a", pattern: "ほげ(" }] }, /word 0 has a pattern that does not compile/);
  refused('{"words":[{"name":"a","pattern":"x"},{"name":"a","pattern":"y"}]}', /word 1 repeats the name/);
  refused({ words: [{ name: "a", pattern: "ＴＡＧ" }] }, /word 0 holds text that the scan rewrites/);
  refused({ words: [{ name: "a", pattern: "ほ\u200bげ" }] }, /word 0 holds text that the scan rewrites/);
  refused({ words: [{ name: "a", pattern: "x" }], literals: ["ほ\u00adげ"] }, /literal 0 must be/);
  refused({ words: [{ name: "a", pattern: "x" }], literals: [""] }, /literal 0 must be/);
  refused({ words: [{ name: "a", pattern: "x" }], literals: "ほげ" }, /literals must be a list/);
});

test("the command without a list ends 2, and run through a pipe writes every place line and the report before it ends 0", () => {
  assert.equal(main([]), 2);
  const dir = mkdtempSync(join(tmpdir(), "private-words-pipe-"));
  try {
    const file = join(dir, "words.json");
    writeFileSync(file, JSON.stringify({ words: [{ name: "id", pattern: "[A-Z]+-\\d+" }] }));
    const words = readWordList(readFileSync(file, "utf8"));
    let streamed = "";
    const counts = countLayer(REPO, words, (ledger, at, name) => (streamed += placeLine(ledger, at, name)));
    const whole = streamed + report(counts, words);
    assert.ok(whole.length > 1 << 20, `the output is ${whole.length} characters, too short to fill a pipe`);
    const written = execFileSync(process.execPath, [join(LAYER, "private-words.ts"), "--words", file, "--places"], {
      encoding: "utf8",
      env: inheritedEnv(),
      maxBuffer: Buffer.byteLength(whole) + 1,
    });
    assert.equal(written, whole);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
