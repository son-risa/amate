import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ENV, withFixture, type Fixture } from "./fixture.ts";

const SCRIPT = resolve(import.meta.dirname, "../six-lists/clauses.ts");
const TABLE = "deploy/layers/amate/six-lists/clauses.json";
const census = (...files: string[]) => [{ find: "notes.save(", files }];
const RULE = [
  { ja: "ノートに書く。", held: ["PRM-1"] },
  { ja: "書くのは AI の道具だけ", held: ["PRM-2"], census: census("src/tool.ts") },
];
const WRITES = [
  { en: "A note is saved.", ja: "覚え書きを残す。", held: ["not-saved"] },
  { en: "The test replaces the store", ja: "試験は保存先を置き換える", held: [], unheld: "the store is a stand-in" },
];

const promise = (name: string, ja: string, requirement: string) => ({ name, ja, requirement, state: "current" });

const PROMISES: Record<string, ReturnType<typeof promise>> = {
  "PRM-1": promise("A note is saved. The test replaces the store", "覚え書きを残す。試験は保存先を置き換える", "REQ-1"),
  "PRM-2": promise("Old", "古い", "REQ-2"),
};

function put(
  f: Fixture,
  requirement: string,
  clauses: unknown,
  promises = PROMISES,
): { code: number | null; out: string } {
  const json = (file: string, value: unknown) => f.write(file, JSON.stringify(value));
  json(".vicara/ledger/requirements.json", { "REQ-1": { name: requirement, state: "current" } });
  json(".vicara/ledger/promises.json", promises);
  json(".vicara/ledger/mutations.json", [{ id: "not-saved", promise: "PRM-1" }]);
  json(TABLE, clauses);
  f.git("add", "-A");
  const ran = spawnSync(process.execPath, [SCRIPT, "HEAD"], {
    cwd: f.root,
    env: ENV,
    encoding: "utf8",
  });
  return { code: ran.status, out: `${ran.stdout}${ran.stderr}` };
}

const OLD = "ノートに書く";
const NEW = "ノートに書く。書くのは AI の道具だけ";

function withLedger(
  check: (
    run: (clauses: unknown, requirement?: string, promises?: typeof PROMISES) => ReturnType<typeof put>,
    f: Fixture,
  ) => void,
) {
  withFixture((f) => {
    f.write("src/tool.ts", "notes.save(1);\n");
    put(f, OLD, {});
    f.commit("the ledger before the change");
    check((clauses, requirement = NEW, promises = PROMISES) => put(f, requirement, clauses, promises), f);
  });
}

test("a new or reworded text needs clauses that add up to it, and a text nobody touched needs none", () => {
  withLedger((run) => {
    assert.equal(run({}, OLD).code, 0);
    assert.match(run({}).out, /^REQ-1: .* has no clauses for it/m);
    assert.equal(run({ "REQ-1": RULE }).code, 0);
    assert.match(run({ "REQ-1": RULE }, `${NEW}で、人は書けない`).out, /^REQ-1: the Japanese clauses do not add up/m);
    assert.equal(run({ "PRM-1": WRITES }, OLD).code, 0);
    const english = [{ ...WRITES[0], en: "A note is kept." }, WRITES[1]];
    assert.match(run({ "PRM-1": english }, OLD).out, /^PRM-1: the English clauses do not add up/m);
    const added = run({}, OLD, { ...PROMISES, "PRM-3": promise("New", "新しい", "REQ-2") });
    assert.match(added.out, /^PRM-3: .* has no clauses for it/m);
    const japanese = run({}, OLD, { ...PROMISES, "PRM-2": promise("Old", "古く", "REQ-2") });
    assert.match(japanese.out, /^PRM-2: .* has no clauses for it/m);
  });
});

test("a row stays in the table for as long as its text is in force", () => {
  withLedger((run, f) => {
    assert.equal(run({ "REQ-1": RULE }).code, 0);
    f.commit("the row lands");
    assert.match(run({}).out, /^REQ-1: .* has no clauses for it/m);
    assert.match(run({ "REQ-1": [...RULE, { ja: "", held: ["PRM-1"] }] }).out, /^REQ-1: a clause says nothing/m);
  });
});

test("each clause names what holds it or says why nothing does, and nothing that holds the text is left out", () => {
  withLedger((run) => {
    const unheld = run({ "PRM-1": [WRITES[0], { ...WRITES[1], unheld: "" }] }, OLD);
    assert.match(unheld.out, /"The test replaces the store" is held by nothing, and no/);
    const foreign = run({ "PRM-1": [{ ...WRITES[0], held: ["not-saved", "gone"] }, WRITES[1]] }, OLD);
    assert.match(foreign.out, /names gone, which does not hold it/);
    const left = run({ "REQ-1": [{ ...RULE[0], held: ["PRM-2"] }, RULE[1]] });
    assert.match(left.out, /^REQ-1: PRM-1 belongs to it, and no clause names it/m);
    assert.match(run({ "PRM-9": [] }, OLD).out, /^PRM-9: is missing/m);
  });
});

test("a clause that says only lists every file of the code that does the thing, and is red when another file starts to", () => {
  withLedger((run, f) => {
    const { census: _, ...bare } = RULE[1]!;
    assert.match(run({ "REQ-1": [RULE[0], bare] }).out, /speaks of all or only, with neither/);
    assert.equal(run({ "REQ-1": [RULE[0], { ...bare, uncounted: "the tool is the one caller" }] }).code, 0);
    const extra = { ...bare, census: census("src/tool.ts", "src/a.ts") };
    assert.match(run({ "REQ-1": [RULE[0], extra] }).out, /src\/a\.ts does not hold "notes\.save\("/);
    f.write("test/tool.test.ts", "notes.save(1);\n");
    f.write("src/INDEX.md", "notes.save(1);\n");
    assert.equal(run({ "REQ-1": RULE }).code, 0);
    f.write("src/admin.ts", "notes.save(2);\n");
    const second = run({ "REQ-1": RULE });
    assert.equal(second.code, 1);
    assert.match(second.out, /^REQ-1: .*src\/admin\.ts also holds "notes\.save\("/m);
  });
});
