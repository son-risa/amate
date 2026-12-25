import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const BARE = /\$(?!\{)[A-Za-z_][A-Za-z0-9_]*(?=[^\x00-\x7f])/;

const SHEBANG = /^#!.*\b(ba|z)?sh\b/;
const EMBEDS_SHELL = /\.(ya?ml)$/;

function tracked(): string[] {
  return execFileSync("git", ["-C", REPO, "ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line !== "");
}

function shellFiles(): string[] {
  const out: string[] = [];
  for (const file of tracked()) {
    if (file.endsWith(".sh") || EMBEDS_SHELL.test(file) || file.endsWith("package.json")) {
      out.push(file);
      continue;
    }
    let first: string;
    try {
      first = readFileSync(join(REPO, file), "utf8").split("\n", 1)[0] ?? "";
    } catch {
      continue;
    }
    if (SHEBANG.test(first)) out.push(file);
  }
  return out;
}

test("no shell anywhere expands a bare $var straight into non-ASCII text", () => {
  const files = shellFiles();
  assert.notEqual(files.length, 0, "git ls-files matched no shell script, so this gate judges nothing");
  for (const must of ["deploy/layers/amate/start-all.sh", "fly/tools/x-api", ".github/workflows/cicd.yml"])
    assert.ok(
      files.includes(must),
      `${must} fell out of the gate's reach; a shell script without a .sh name, or shell embedded in a workflow, carries the same hazard`,
    );

  const hits: string[] = [];
  let judged = 0;
  for (const file of files) {
    const lines = readFileSync(join(REPO, file), "utf8").split("\n");
    judged += lines.length;
    for (const [index, line] of lines.entries()) {
      const scanned = line.replace(/\$\{\{[^}]*\}\}/g, "");
      if (BARE.test(scanned)) hits.push(`${file}:${index + 1}: ${line.trim()}`);
    }
  }

  assert.notEqual(judged, 0, "every shell script was empty, so nothing was judged");
  assert.deepEqual(
    hits,
    [],
    `a bare $var runs straight into non-ASCII text, so the shell reads the whole run as one name and dies at runtime with "unbound variable" — measured on bash 3.2.57 under en_US.UTF-8 and ja_JP.UTF-8 (LANG=C is the one locale that survives), and bash has no compile step that catches it. Write \${var}:\n${hits.join("\n")}`,
  );
});

test("the bare-$var scanner catches the shapes it is meant to catch", () => {
  const mustCatch = ['echo "$code、失敗"', "say $rc。", 'run: echo "${{ matrix.os }} $code、"'];
  const mustPass = [
    'echo "${code}、失敗"',
    "say ${rc}。",
    'echo "$code failed"',
    "run: echo ${{ matrix.os }}",
    'echo "$ 日本語"',
    'printf "%s" $名前',
  ];
  const scan = (line: string): boolean => BARE.test(line.replace(/\$\{\{[^}]*\}\}/g, ""));
  for (const line of mustCatch) assert.ok(scan(line), `the scanner missed a bare $var running into non-ASCII: ${line}`);
  for (const line of mustPass) assert.ok(!scan(line), `the scanner fired on a line that is already safe: ${line}`);
});
