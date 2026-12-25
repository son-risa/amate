import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { sourceOf, stringOf, visit } from "./program.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SHORTEST = 8;
const FORK_ONLY = /^(?:deploy\/layers|\.vicara)\//;

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function addedLines(repo: string, base: string, tip: string): Map<string, string[]> {
  const added = new Map<string, string[]>();
  let lines: string[] = [];
  let inHunk = 0;
  for (const line of git(
    repo,
    "diff",
    "--unified=0",
    "--no-color",
    "--no-ext-diff",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "-M",
    base,
    tip,
  ).split("\n")) {
    if (inHunk > 0) {
      if (line.startsWith("\\")) continue;
      inHunk -= 1;
      if (line.startsWith("+")) lines.push(line.slice(1));
      continue;
    }
    if (line.startsWith("+++ b/") || line.startsWith('+++ "b/')) {
      lines = [];
      const path = line.slice("+++ ".length).replace(/\t$/, "");
      added.set((path.startsWith('"') ? (JSON.parse(path) as string) : path).slice("b/".length), lines);
    }
    if (line.startsWith("@@ ")) {
      const [, removed, inserted] = line.split(" ");
      inHunk = [removed!, inserted!].reduce((sum, range) => sum + Number(range.split(",")[1] ?? 1), 0);
    }
  }
  for (const file of added.keys()) if (FORK_ONLY.test(file)) added.delete(file);
  return added;
}

function worthReading(line: string): boolean {
  return line.length >= SHORTEST && /[\p{L}\p{N}]/u.test(line);
}

function tally(lines: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line.trim(), (counts.get(line.trim()) ?? 0) + 1);
  return counts;
}

function linesOf(path: string): string[] {
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, "utf8").split("\n") : [];
}

function textsAt(repo: string, ref: string, files: string[]): Map<string, string> {
  const out = execFileSync("git", ["cat-file", "--batch"], {
    cwd: repo,
    input: files.map((file) => `${ref}:${file}\n`).join(""),
    maxBuffer: 1024 * 1024 * 1024,
  });
  const texts = new Map<string, string>();
  let at = 0;
  for (const file of files) {
    const end = out.indexOf("\n", at);
    const header = out.toString("utf8", at, end);
    at = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ").at(-1));
    texts.set(file, out.toString("utf8", at, at + size));
    at += size + 1;
  }
  return texts;
}

type Copies = (file: string, line: string) => number;
export type LostLine = { file: string; line: string; movedTo?: string };

export function forkLinesLost(repo: string, base: string, fork: string, upstream: string): LostLine[] {
  const changed = git(repo, "diff", "--name-only", "--no-renames", "-z", fork).split("\0").filter(Boolean);
  const now = new Map(changed.map((file) => [file, tally(linesOf(join(repo, file)))]));
  const [inBase, inFork, inUpstream] = [base, fork, upstream].map((ref) => {
    const tallies = new Map([...textsAt(repo, ref, changed)].map(([file, text]) => [file, tally(text.split("\n"))]));
    return (file: string, line: string) => tallies.get(file)?.get(line) ?? 0;
  }) as [Copies, Copies, Copies];
  const arrivals = new Map<string, string[]>();
  for (const [file, counts] of now)
    for (const [line, count] of counts)
      for (let i = inFork(file, line); i < count; i += 1) arrivals.set(line, [...(arrivals.get(line) ?? []), file]);
  const lost: LostLine[] = [];
  for (const [file, lines] of addedLines(repo, base, fork)) {
    const kept = now.get(file);
    if (!kept) continue;
    for (const [line, count] of tally(lines)) {
      if (!worthReading(line)) continue;
      const left = kept.get(line) ?? 0;
      const expected = inUpstream(file, line) + inFork(file, line) - inBase(file, line);
      const missing = Math.max(count - left, Math.min(count, expected - left));
      for (let i = 0; i < missing; i += 1) {
        const places = arrivals.get(line) ?? [];
        const place = places.findIndex((other) => other !== file);
        lost.push({ file, line, ...(place >= 0 ? { movedTo: places.splice(place, 1)[0]! } : {}) });
      }
    }
  }
  return lost;
}

function testNames(file: string, text: string): string[] {
  const names: string[] = [];
  visit(sourceOf(file, text), (node) => {
    if (!ts.isCallExpression(node) || node.arguments.length < 2) return;
    const callee = node.expression.getText().split(".");
    if (!callee.some((part) => part === "it" || part === "test" || part.endsWith("Test"))) return;
    names.push(stringOf(node.arguments[0]) ?? node.arguments[0]!.getText());
  });
  return names;
}

function testFiles(listing: string): string[] {
  return listing.split("\0").filter((file) => file.endsWith(".test.ts") || file.endsWith(".test.mjs"));
}

export type LostTest = { file: string; name: string };
type NamesByFile = Map<string, Map<string, number>>;

function count(tree: NamesByFile, file: string, name: string): number {
  return tree.get(file)?.get(name) ?? 0;
}

export function testsLost(repo: string, base: string, fork: string, upstream: string): LostTest[] {
  const named = (texts: Iterable<[string, string]>): NamesByFile =>
    new Map([...texts].map(([file, text]) => [file, tally(testNames(file, text))]));
  const [inBase, inFork, inUpstream] = [base, fork, upstream].map((ref) =>
    named(textsAt(repo, ref, testFiles(git(repo, "ls-tree", "-r", "-z", "--name-only", ref)))),
  ) as [NamesByFile, NamesByFile, NamesByFile];
  const now = named(
    testFiles(git(repo, "ls-files", "-z", "--cached", "--others", "--exclude-standard")).map((file) => [
      file,
      linesOf(join(repo, file)).join("\n"),
    ]),
  );
  const missing = new Map<string, number>();
  const add = (name: string, more: number) => missing.set(name, (missing.get(name) ?? 0) + more);
  for (const file of new Set([...inFork.keys(), ...inUpstream.keys()]))
    for (const name of new Set([...(inFork.get(file)?.keys() ?? []), ...(inUpstream.get(file)?.keys() ?? [])])) {
      const [ours, theirs] = [count(inFork, file, name), count(inUpstream, file, name)];
      add(name, ours === theirs ? ours : Math.max(0, ours + theirs - count(inBase, file, name)));
    }
  for (const names of now.values()) for (const [name, left] of names) add(name, -left);
  const upstreamNames = new Set([...inUpstream.values()].flatMap((names) => [...names.keys()]));
  const lost: LostTest[] = [];
  for (const [file, names] of inFork)
    for (const [name, ours] of names) {
      if (!upstreamNames.has(name)) continue;
      const gone = Math.min(ours - count(now, file, name), missing.get(name)!);
      for (let i = 0; i < gone; i += 1) lost.push({ file, name });
      if (gone > 0) add(name, -gone);
    }
  return lost;
}

function main(): number {
  const [base, fork, upstream] = process.argv.slice(2);
  if (!base || !fork || !upstream) {
    process.stderr.write("usage: fork-lines-lost.ts <old upstream> <our mainline before the merge> <new upstream>\n");
    return 2;
  }
  const lost = forkLinesLost(REPO, base, fork, upstream);
  for (const { file, line, movedTo } of lost)
    process.stdout.write(`${movedTo ? `moved\t${file}\t${movedTo}` : `lost\t${file}\t`}\t${line}\n`);
  const tests = testsLost(REPO, base, fork, upstream);
  for (const { file, name } of tests) process.stdout.write(`test\t${file}\t\t${name.replaceAll("\n", " ")}\n`);
  const gone = lost.filter((row) => !row.movedTo);
  process.stderr.write(
    `${gone.length} line(s) we had added in ${new Set(gone.map((row) => row.file)).size} file(s) are no longer there, ${lost.length - gone.length} moved to another file\n${tests.length} test(s) both we and upstream had are no longer there\n`,
  );
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
