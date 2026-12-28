import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

type Target = { id?: string; file: string; expect_red: string | string[] };

const ledger = ".vicara/ledger";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const read = <T>(name: string) => JSON.parse(readFileSync(`${ledger}/${name}.json`, "utf8")) as T;

function concernedBy(base: string): (target: Target) => boolean {
  const changed = new Set(git("diff", "--name-only", "--no-renames", "-z", base, "HEAD").split("\0"));
  const before = new Set(
    (JSON.parse(git("show", `${base}:${ledger}/mutations.json`)) as Target[]).map((row) => JSON.stringify(row)),
  );
  const tests = read<Record<string, { file?: string }>>("tests");
  return (target) =>
    changed.has(target.file) ||
    !before.has(JSON.stringify(target)) ||
    [target.expect_red].flat().some((test) => changed.has(tests[test]?.file ?? ""));
}

const base = process.argv[2];
const concerned = base ? concernedBy(base) : () => true;
for (const target of read<Target[]>("mutations")) if (target.id && concerned(target)) console.log(target.id);
