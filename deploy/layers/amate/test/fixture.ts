import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LAYER = dirname(fileURLToPath(new URL("./", import.meta.url)));
const REPO = join(LAYER, "..", "..", "..");
const SCRIPTS = ["base.sh", "check-all.sh"];

export type Gate = { code: number; out: string };

const INHERITED = new Set([
  "NODE_TEST_CONTEXT",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CEILING_DIRECTORIES",
  "GIT_NAMESPACE",
  "GIT_COMMON_DIR",
  "QM_CHECK_SCOPE",
  "QM_ALLOW_OVERLAP",
  "CHECK_ALL",
  "GATE_ALLOW_PARTIAL",
  "GATE_TREE",
  "CI",
  "NPM_CI_FAILS",
  "NPM_SLOW",
  "PREPATH",
  "PLACE",
  "AT",
  "SYNC_BRANCH",
]);

export function inheritedEnv(parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(parent).filter(([name]) => !name.startsWith("MYQM_") && !INHERITED.has(name)),
  );
}

export function hostEnv(): NodeJS.ProcessEnv {
  return {
    ...inheritedEnv(),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    LC_ALL: "C",
    LANG: "C",
    TZ: "UTC",
    RATCHET_STATE_DIR: mkdtempSync(join(tmpdir(), "ratchet-state-")),
  };
}

export const ENV: NodeJS.ProcessEnv = hostEnv();

export function shellFunction(source: string, name: string): string {
  const lines = source.split("\n");
  const opens = lines.filter((line) => line.startsWith(`${name}() `));
  if (opens.length !== 1) return "";
  const at = lines.indexOf(opens[0]!);
  if (lines[at]!.trimEnd().endsWith("}")) return lines[at]!;
  const end = lines.indexOf("}", at + 1);
  return end === -1 ? "" : lines.slice(at, end + 1).join("\n");
}

export function definedShellFunction(source: string, name: string): string {
  const body = shellFunction(source, name);
  assert.notEqual(body, "", `${name}() is not defined exactly once with a closing brace`);
  return body;
}

export function shellAssignment(source: string, name: string): string {
  const line = new RegExp(`^${name}=.*$`, "m").exec(source)?.[0];
  assert.ok(line, `${name}= is not assigned`);
  return line;
}

export function withFixture<T>(fn: (f: Fixture) => T): T {
  const f = new Fixture();
  try {
    return fn(f);
  } finally {
    f.dispose();
  }
}

export class Fixture {
  readonly root: string;

  constructor() {
    this.root = mkdtempSync(join(tmpdir(), "qm-layer-gate-"));
    this.git("init", "-q", "-b", "main");
    this.git("config", "user.email", "fixture@example.test");
    this.git("config", "user.name", "fixture");
    this.write("src/a.ts", "export const a = 1;\n");
    this.write("src/b.ts", "export const b = 2;\n");
    this.write("deploy/layers/README.md", "upstream owns this file\n");
    mkdirSync(join(this.root, "deploy/layers/amate/patches"), { recursive: true });
    this.write("deploy/layers/amate/patches/.ledger", "");
    this.write("deploy/layers/amate/patches/.uncovered", "");
    this.write("deploy/layers/amate/patches/README.md", "| patch | files | what |\n| --- | --- | --- |\n");
    this.copyScripts();
    const modules = join(REPO, "node_modules");
    if (existsSync(modules)) symlinkSync(modules, join(this.root, "node_modules"));
    this.write(".gitignore", "node_modules\n");
    this.git("add", "-A");
    this.git("commit", "-qm", "upstream");
    this.git("branch", "upstream/main");
  }

  copyScripts(): void {
    for (const name of SCRIPTS) cpSync(join(LAYER, name), join(this.root, "deploy/layers/amate", name));
  }

  git(...args: string[]): string {
    return execFileSync("git", args, { cwd: this.root, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  }

  write(path: string, body: string): void {
    mkdirSync(dirname(join(this.root, path)), { recursive: true });
    writeFileSync(join(this.root, path), body);
  }

  commit(message: string): string {
    this.git("add", "-A");
    this.git("commit", "-qm", message);
    return this.git("rev-parse", "HEAD").trim();
  }

  clearRows(): void {
    this.write("deploy/layers/amate/patches/README.md", "| patch | files | what |\n| --- | --- | --- |\n");
  }

  filesIn(patch: string): string[] {
    return execFileSync("git", ["apply", "--numstat", "-z", patch], { cwd: this.root, env: ENV, encoding: "utf8" })
      .split("\0")
      .filter(Boolean)
      .map((field) => field.split("\t")[2])
      .filter((path): path is string => Boolean(path));
  }

  row(name: string, targets: readonly string[] = []): void {
    const readme = join(this.root, "deploy/layers/amate/patches/README.md");
    const named = targets.length ? targets.map((t) => `\`${t}\``).join(", ") : "`src/a.ts`";
    writeFileSync(readme, `${readFileSync(readme, "utf8")}| ${name} | ${named} | a change |\n`);
  }

  patchFrom(sha: string, number: number, targets?: readonly string[]): void {
    const out = execFileSync(
      "git",
      [
        "format-patch",
        "-1",
        "--no-signature",
        "--zero-commit",
        "--start-number",
        String(number),
        "-o",
        "deploy/layers/amate/patches",
        sha,
      ],
      { cwd: this.root, env: ENV, encoding: "utf8" },
    );
    for (const line of out.split("\n")) {
      const file = line.trim();
      const name = /([^/\s]+)\.patch$/.exec(file)?.[1];
      if (!name) continue;
      this.row(name, targets ?? this.filesIn(file));
    }
  }

  run(name: string, ...args: string[]): Gate {
    return this.runWith({}, name, ...args);
  }

  runWith(extra: NodeJS.ProcessEnv, name: string, ...args: string[]): Gate {
    try {
      const out = execFileSync("bash", [join("deploy/layers/amate", name), ...args], {
        cwd: this.root,
        env: { ...ENV, ...extra },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { code: 0, out };
    } catch (e) {
      const err = e as { status?: number; stdout?: string; stderr?: string };
      return { code: err.status ?? 1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
    }
  }

  dispose(): void {
    rmSync(this.root, { recursive: true, force: true });
  }
}

export function span(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  const end = to === "" ? source.length : source.indexOf(to, start);
  assert.ok(start >= 0, `check-all.sh no longer contains ${JSON.stringify(from)}`);
  assert.ok(end > start, `check-all.sh no longer contains ${JSON.stringify(to)} after ${JSON.stringify(from)}`);
  return source.slice(start, end);
}

export function driver(f: Fixture, from: string, to: string, tail: string): string {
  const source = readFileSync(join(f.root, "deploy/layers/amate/check-all.sh"), "utf8");
  const head = span(source, source.slice(0, 1), "run typecheck npm run").replace('cd "$(dirname "$0")/../../.."\n', "");
  const path = join(f.root, "driver.sh");
  writeFileSync(path, `#!/usr/bin/env bash\nset -uo pipefail\n${head}${span(source, from, to)}\n${tail}\n`);
  return path;
}

export function runDriver(f: Fixture, path: string, ...args: string[]): Gate {
  try {
    return {
      code: 0,
      out: execFileSync("bash", [path, ...args], {
        cwd: f.root,
        env: ENV,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? 1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
  }
}
