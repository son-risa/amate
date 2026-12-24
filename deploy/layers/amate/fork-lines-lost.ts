import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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

function talliesAt(repo: string, ref: string, files: string[]): Map<string, Map<string, number>> {
  const out = execFileSync("git", ["cat-file", "--batch"], {
    cwd: repo,
    input: files.map((file) => `${ref}:${file}\n`).join(""),
    maxBuffer: 1024 * 1024 * 1024,
  });
  const tallies = new Map<string, Map<string, number>>();
  let at = 0;
  for (const file of files) {
    const end = out.indexOf("\n", at);
    const header = out.toString("utf8", at, end);
    at = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ").at(-1));
    tallies.set(file, tally(out.toString("utf8", at, at + size).split("\n")));
    at += size + 1;
  }
  return tallies;
}

type Copies = (file: string, line: string) => number;
export type LostLine = { file: string; line: string; movedTo?: string };

export function forkLinesLost(repo: string, base: string, fork: string, upstream: string): LostLine[] {
  const changed = git(repo, "diff", "--name-only", "--no-renames", "-z", fork).split("\0").filter(Boolean);
  const now = new Map(changed.map((file) => [file, tally(linesOf(join(repo, file)))]));
  const [inBase, inFork, inUpstream] = [base, fork, upstream].map((ref) => {
    const tallies = talliesAt(repo, ref, changed);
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

function main(): number {
  const [base, fork, upstream] = process.argv.slice(2);
  if (!base || !fork || !upstream) {
    process.stderr.write("usage: fork-lines-lost.ts <old upstream> <our mainline before the merge> <new upstream>\n");
    return 2;
  }
  const lost = forkLinesLost(REPO, base, fork, upstream);
  for (const { file, line, movedTo } of lost)
    process.stdout.write(`${movedTo ? `moved\t${file}\t${movedTo}` : `lost\t${file}\t`}\t${line}\n`);
  const gone = lost.filter((row) => !row.movedTo);
  process.stderr.write(
    `${gone.length} line(s) we had added in ${new Set(gone.map((row) => row.file)).size} file(s) are no longer there, ${lost.length - gone.length} moved to another file\n`,
  );
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
