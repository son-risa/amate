import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

type Target = { id?: string; file: string; expect_red: string | string[] };
type LedgerTest = { file?: string };

const ledger = ".vicara/ledger";
const base = process.argv[2];
if (!base) throw new Error("usage: mutations-concerned.ts <base commit>");
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const now = <T>(name: string) => JSON.parse(readFileSync(`${ledger}/${name}.json`, "utf8")) as T;

const changed = new Set(git("diff", "--name-only", "--no-renames", base, "HEAD").split("\n").filter(Boolean));
const before = new Set((JSON.parse(git("show", `${base}:${ledger}/mutations.json`)) as Target[]).map((row) => JSON.stringify(row)));
const tests = now<Record<string, LedgerTest>>("tests");
const inChangedTest = (id: string) => changed.has(tests[id]?.file ?? "");

for (const target of now<Target[]>("mutations")) {
  if (!target.id) continue;
  if (changed.has(target.file) || !before.has(JSON.stringify(target)) || [target.expect_red].flat().some(inChangedTest))
    console.log(target.id);
}
