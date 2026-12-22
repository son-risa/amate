import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseRedRows, type RedRow } from "./red-rows.ts";
import { loadLedger, type Ledger } from "./requirements.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export function redRowsIn(logs: string, repo = REPO): RedRow[] {
  return readdirSync(logs)
    .filter((name) => name.endsWith(".red"))
    .sort()
    .flatMap((name) => parseRedRows(readFileSync(join(logs, name), "utf8")))
    .map((row) => ({ ...row, file: relative(repo, row.file) }));
}

export function lostTargets<T extends { file: string; find: string }>(targets: T[], repo = REPO): T[] {
  return targets.filter(({ file, find }) => {
    const path = join(repo, file);
    return !existsSync(path) || readFileSync(path, "utf8").split(find).length !== 2;
  });
}

function section(title: string, body: string): string {
  return `## ${title}\n\n${body.trim() || "(none)"}\n`;
}

export function card(row: RedRow, range: string, paths: string[], ledger: Ledger, repo = REPO): string {
  const files = paths.map((path) => relative(repo, resolve(repo, path)));
  const newUpstream = range.split("..").at(-1)!;
  const wholeFile = row.file.endsWith(row.name);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const absent = (file: string) =>
    existsSync(join(repo, file)) ? "" : "(neither this tree nor the new upstream has this path)";
  const promises = Object.values(ledger.tests)
    .filter((check) => check.file === row.file && (wholeFile || row.name.includes(check.name ?? "")))
    .flatMap((check) => check.promises);
  const lost = lostTargets(ledger.mutations, repo);
  return [
    `# ${row.file} › ${row.name}\n`,
    section("Red", row.message),
    section(
      "Promises this test keeps",
      [...new Set(promises)].map((id) => `- ${id}: ${ledger.promises[id]!.name}`).join("\n"),
    ),
    ...files.flatMap((file) => [
      section(`Upstream commits: ${file}`, git("log", "--reverse", "--format=%h %B", range, "--", file)),
      section(`Upstream diff: ${file}`, git("diff", range, "--", file)),
      section(
        `Mutation targets that lost their text: ${file}`,
        lost
          .filter((target) => target.file === file)
          .map((target) =>
            JSON.stringify(
              { ...target, expect_red: target.expect_red.map((id) => ledger.tests[id]?.name ?? id) },
              null,
              2,
            ),
          )
          .join("\n"),
      ),
      section(`Our tree against the new upstream: ${file}`, git("diff", newUpstream, "--", file) || absent(file)),
    ]),
  ].join("\n");
}

function main(): number {
  const [logs, number, range, ...files] = process.argv.slice(2);
  const ends = range?.includes("...") ? [] : (range?.split("..").filter(Boolean) ?? []);
  if (logs === undefined || (number !== undefined && ends.length !== 2)) {
    process.stderr.write("usage: cut-card.ts <logs> [<row number> <old upstream>..<new upstream> <file>...]\n");
    return 2;
  }
  const rows = redRowsIn(logs);
  if (number === undefined) {
    if (rows.length === 0) process.stderr.write(`no \`node --test\` failure in ${logs}: read its .log files\n`);
    for (const [i, row] of rows.entries()) {
      const lines = row.message.trim().split("\n");
      const error = lines.find((line) => line.includes("Error: ") || line.includes("Error [")) ?? lines[0];
      process.stdout.write(`${i + 1}\t${row.file} › ${row.name}\t${[...new Set([lines[0], error])].join(" | ")}\n`);
    }
    return 0;
  }
  const row = rows[Number(number) - 1];
  if (row === undefined) {
    process.stderr.write(`there is no row ${number}: ${logs} holds ${rows.length}\n`);
    return 2;
  }
  process.stdout.write(card(row, range!, files, loadLedger()));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
