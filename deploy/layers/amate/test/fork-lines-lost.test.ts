import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { forkLinesLost, testsLost } from "../fork-lines-lost.ts";

function history(t: { after(fn: () => void): void }) {
  const repo = mkdtempSync(join(tmpdir(), "fork-lines-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
      cwd: repo,
      encoding: "utf8",
    }).trim();
  const put = (files: Record<string, string>) => {
    for (const [file, body] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), body);
    }
    git("add", "-A");
  };
  const commit = (files: Record<string, string>) => {
    put(files);
    git("commit", "-qm", "step");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  git("config", "diff.noprefix", "true");
  return { repo, git, put, commit };
}

test("the lines our fork added and the merge dropped are listed, and the ones it kept, moved or never owned are told apart", (t) => {
  const { repo, put, commit } = history(t);
  const guard = "refuse the outsider\n";
  const upstream = commit({
    "src/a.ts": "upstream line one\nupstream line two\n",
    "src/guards.ts": guard.repeat(2),
    '日本 "語".ts': "base of the file\n",
  });
  const fork = commit({
    "src/guards.ts": guard.repeat(3),
    "src/a.ts": "upstream line one\naudit the refusal\naudit the refusal\ncheck the tenant\n  keep this one\n});\n",
    '日本 "語".ts': "base of the file\n++ counted as our line\n",
    "src/untouched.ts": "nobody touched this\n",
    "deploy/layers/ours/notes.md": "a folder only our fork has\n",
  });
  put({
    "src/a.ts": "    keep this one\n",
    "src/b.ts": "check the tenant\naudit the refusal\n",
    "src/guards.ts": guard.repeat(2),
    '日本 "語".ts': "base of the file\n",
    "deploy/layers/ours/notes.md": "reworded by hand\n",
  });
  assert.deepEqual(forkLinesLost(repo, upstream, fork, upstream), [
    { file: "src/a.ts", line: "audit the refusal", movedTo: "src/b.ts" },
    { file: "src/a.ts", line: "audit the refusal" },
    { file: "src/a.ts", line: "check the tenant", movedTo: "src/b.ts" },
    { file: "src/guards.ts", line: "refuse the outsider" },
    { file: '日本 "語".ts', line: "++ counted as our line" },
  ]);
});

test("a deleted file loses every line our fork added, and a line another file already had is not a move", (t) => {
  const { repo, git, put, commit } = history(t);
  const upstream = commit({ "src/a.ts": "base of the file\n", "src/b.ts": "upstream text\n" });
  const fork = commit({ "src/a.ts": "base of the file\nshared wording here\n", "src/b.ts": "shared wording here\n" });
  git("rm", "-q", "src/a.ts");
  put({ "src/b.ts": "shared wording here\nupstream grew this\n" });
  assert.deepEqual(forkLinesLost(repo, upstream, fork, upstream), [{ file: "src/a.ts", line: "shared wording here" }]);
});

test("a test our fork and upstream both had and the merge dropped is listed by name, and one that moved, was renamed on one side or left with upstream is not", (t) => {
  const { repo, git, put, commit } = history(t);
  const tests = (...names: string[]) => names.map((name) => `test(${JSON.stringify(name)}, () => {});\n`).join("");
  const base = commit({
    "test/a.test.ts": `${tests("dropped", "cut", "moves", "removed upstream", "renamed by us")}tenantTest(\n  \`multi \${line}\`,\n  run,\n);\n`,
    "cli/test/b.test.mjs": tests("same name", "cut", "cut"),
    "cli/test/c.test.ts": tests("same name", "upstream adds a copy"),
  });
  const fork = commit({
    "test/a.test.ts": `${tests("dropped", "cut", "moves", "removed upstream", "our name", "ours alone")}tenantTest(\`multi \${line}\`, run);\n`,
    "cli/test/b.test.mjs": tests("same name"),
  });
  git("checkout", "-q", base);
  const upstream = commit({
    "test/copy.test.ts": tests("upstream adds a copy"),
    "cli/test/b.test.mjs": tests("same name", "cut"),
    "test/a.test.ts": `${tests("dropped", "cut", "moves", "renamed by us")}tenantTest(\`multi \${line}\`, run);\n`,
  });
  git("checkout", "-q", fork);
  put({
    "test/copy.test.ts": tests("upstream adds a copy"),
    "test/a.test.ts": `/x/.test("dropped"); latest.set("dropped", 1);\n${tests("our name")}`,
    "test/new.test.ts": tests("moves"),
    "cli/test/c.test.ts": "",
  });
  assert.deepEqual(testsLost(repo, base, fork, upstream), [
    { file: "cli/test/c.test.ts", name: "same name" },
    { file: "cli/test/c.test.ts", name: "upstream adds a copy" },
    { file: "test/a.test.ts", name: "dropped" },
    { file: "test/a.test.ts", name: "cut" },
    { file: "test/a.test.ts", name: "`multi ${line}`" },
  ]);
});
