import ts from "typescript";
import { execFileSync } from "node:child_process";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export type Verdict =
  | "the branch did not touch it"
  | "the branch touched it"
  | "it is not in the mainline"
  | "the gate is gone from the branch";

export type Failure = { message: string; assertion: boolean };

export type Triage = {
  gate: string;
  verdict: Verdict;
  numbers: number[];
  message: string;
  assertion: boolean;
};

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function readsAt(repo: string, head: string, path: string): string | undefined {
  try {
    return git(repo, "show", `${head}:${path}`);
  } catch {
    return undefined;
  }
}

function relativeSpecifiers(name: string, source: string): string[] {
  const found: string[] = [];
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const walk = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
      found.push((node.moduleSpecifier as ts.StringLiteral).text);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      found.push((node.argument.literal as ts.StringLiteral).text);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    )
      found.push(node.arguments[0].text);
    ts.forEachChild(node, walk);
  };
  walk(tree);
  return found.filter((specifier) => specifier.startsWith("."));
}

export function importClosure(head: string, entry: string, repo = REPO): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const path = queue.pop()!;
    if (seen.has(path)) continue;
    const source = readsAt(repo, head, path);
    if (source === undefined) continue;
    seen.add(path);
    for (const specifier of relativeSpecifiers(path, source)) queue.push(normalize(join(dirname(path), specifier)));
  }
  return [...seen].sort();
}

export function whatMoved(base: string, head: string, gate: string, repo = REPO): string[] {
  const reachable = importClosure(head, gate, repo);
  if (!reachable.length) return [];
  const moved = git(repo, "diff", "--name-only", `${base}...${head}`, "--", ...reachable);
  return moved === "" ? [] : moved.split("\n");
}

export function touchedByBranch(base: string, head: string, gate: string, repo = REPO): Verdict {
  try {
    git(repo, "cat-file", "-e", `${base}:${gate}`);
  } catch {
    return "it is not in the mainline";
  }
  try {
    git(repo, "cat-file", "-e", `${head}:${gate}`);
  } catch {
    return "the gate is gone from the branch";
  }
  return whatMoved(base, head, gate, repo).length === 0 ? "the branch did not touch it" : "the branch touched it";
}

export function numbersIn(message: string): number[] {
  return [...message.matchAll(/(?<![\w.])(\d[\d_]*)(?!\w|\.\d)/g)].map((m) => Number(m[1]!.replace(/_/g, "")));
}

function outsideAnyTestRunner(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  delete env["NODE_OPTIONS"];
  return env;
}

export function failuresOf(gate: string): Failure[] {
  let output: string;
  try {
    execFileSync(process.execPath, ["--test", "--test-reporter=spec", gate], {
      cwd: REPO,
      encoding: "utf8",
      env: outsideAnyTestRunner(),
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return [];
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    output = `${String(failure.stdout ?? "")}\n${String(failure.stderr ?? "")}`;
    const named = [...output.matchAll(/AssertionError \[ERR_ASSERTION\]: ([^\n]+)/g)].map((m) => ({
      message: m[1]!.trim(),
      assertion: true,
    }));
    if (named.length) return named;
    return [
      { message: `the gate ended with status ${failure.status ?? "unknown"} and named no assertion`, assertion: false },
    ];
  }
}

export function triage(base: string, gates: string[], head = "HEAD"): Triage[] {
  const rows: Triage[] = [];
  for (const gate of gates) {
    const verdict = touchedByBranch(base, head, gate);
    for (const { message, assertion } of failuresOf(gate))
      rows.push({ gate, verdict, numbers: assertion ? numbersIn(message) : [], message, assertion });
  }
  return rows;
}

export function readingOf(row: Triage): string {
  if (!row.assertion) return "do not move the number: this gate did not reach an assertion, so it counted nothing";
  if (!row.numbers.length) return "do not move the number: this gate named no number, so it is not a count that moved";
  if (row.verdict === "the branch touched it")
    return "do not move the number: this branch edits the gate, so the predicate may have moved with it";
  if (row.verdict === "it is not in the mainline")
    return "do not move the number: this gate is new here, so there is nothing to compare the predicate against";
  if (row.verdict === "the gate is gone from the branch")
    return "do not move the number: the branch deleted this gate, so it stood still only in the sense of being absent";
  return "the number may move: the gate is byte-identical to the mainline, so only its input moved";
}

function main(): number {
  const args = process.argv.slice(2);
  const at = args.indexOf("--base");
  const base = at === -1 ? "refs/remotes/origin/amate/v1" : args[at + 1]!;
  const gates = args.filter((arg, i) => arg !== "--base" && i !== at + 1);
  if (!gates.length) {
    process.stderr.write("usage: sync-triage.ts [--base <ref>] <test file>...\n");
    return 2;
  }
  const rows = triage(base, gates);
  if (!rows.length) {
    process.stdout.write(`${gates.length} gate(s) ran, none red\n`);
    return 0;
  }
  for (const row of rows) {
    process.stdout.write(`${row.gate}\n`);
    process.stdout.write(`  ${row.verdict}\n`);
    process.stdout.write(`  numbers in the message: ${row.numbers.join(" ") || "none"}\n`);
    process.stdout.write(`  reading: ${readingOf(row)}\n`);
    process.stdout.write(`  ${row.message}\n\n`);
  }
  return 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
