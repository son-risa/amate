import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { entries, type Ledger } from "../requirements.ts";

type Census = { find: string; files: string[] };
type Clause = { en?: string; ja: string; held: string[]; census?: Census[]; unheld?: string; uncounted?: string };
type Said = { state: string; name: string; ja?: string };

const REPO = process.cwd();
const TABLE = "deploy/layers/amate/six-lists/clauses.json";
const LEDGER = ".vicara/ledger";
const CODE = ["src", "plugins", "cli/src", ":(exclude)*.md", ":(exclude)*.test.ts", ":(exclude)plugins/*/test/*"];
const BROAD_EN = new Set(["all", "always", "each", "every", "never", "only"]);
const BROAD_JA = ["だけ", "しか", "すべて", "全部", "必ず", "常に", "いつも"];

const read = <T>(file: string, text?: string) => entries<T>(join(REPO, file), text);
const git = (...args: string[]) => execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 28 });
const squeeze = (text: string) => text.split(/\s+/).join("");
const broad = (c: Clause) =>
  BROAD_JA.some((word) => c.ja.includes(word)) ||
  (c.en ?? "")
    .toLowerCase()
    .split(/[\s.,;:()]+/)
    .some((word) => BROAD_EN.has(word));

function filesHolding(find: string): string[] {
  const found = spawnSync("git", ["grep", "-lF", "-e", find, "--", ...CODE], { cwd: REPO, encoding: "utf8" });
  if (found.status !== 0 && found.status !== 1) throw new Error(found.stderr);
  return found.stdout.split("\n").filter(Boolean);
}

const explained = (reason = "") => reason.trim() !== "";

function censusFaults({ find, files }: Census): string[] {
  const found = filesHolding(find);
  if (found.length === 0) return [`no code holds ${JSON.stringify(find)}`];
  return [
    ...found.filter((f) => !files.includes(f)).map((f) => `${f} also holds ${JSON.stringify(find)}`),
    ...files.filter((f) => !found.includes(f)).map((f) => `${f} does not hold ${JSON.stringify(find)}`),
  ];
}

function clauseFaults(c: Clause, holders: string[]): string[] {
  const at = `"${c.en ?? c.ja}"`;
  return [
    ...(c.ja.trim() === "" ? ["a clause says nothing"] : []),
    ...c.held.filter((id) => !holders.includes(id)).map((id) => `${at} names ${id}, which does not hold it`),
    ...(c.held.length === 0 && !explained(c.unheld) ? [`${at} is held by nothing, and no "unheld" says why`] : []),
    ...(broad(c) && !c.census?.length && !explained(c.uncounted)
      ? [`${at} speaks of all or only, with neither a census of the code nor an "uncounted" that says why`]
      : []),
    ...(c.census ?? []).flatMap(censusFaults).map((fault) => `${at}: ${fault}`),
  ];
}

const requirements = read<Said>(`${LEDGER}/requirements.json`);
const promises = read<Said & { requirement: string }>(`${LEDGER}/promises.json`);
const mutations = JSON.parse(readFileSync(join(REPO, LEDGER, "mutations.json"), "utf8")) as Ledger["mutations"];
const table = read<Clause[]>(TABLE);
const said: Record<string, Said> = { ...requirements, ...promises };
const current = Object.keys(promises).filter((id) => promises[id]!.state === "current");

function faultsOf(id: string, clauses: Clause[]): string[] {
  const { name, ja, state } = said[id] ?? { name: "", state: "missing" };
  if (state === "retired" || state === "missing") return [`is ${state}; take its clauses out`];
  const promise = Object.hasOwn(promises, id);
  const own = promise
    ? mutations.filter((m) => m.promise === id).map((m) => m.id)
    : current.filter((p) => promises[p]!.requirement === id);
  const joined = (texts: (string | undefined)[]) => squeeze(texts.join(""));
  const named = new Set(clauses.flatMap((c) => c.held));
  return [
    ...(joined(clauses.map((c) => c.ja)) === squeeze(ja ?? name)
      ? []
      : ["the Japanese clauses do not add up to its text"]),
    ...(!promise || joined(clauses.map((c) => c.en)) === squeeze(name)
      ? []
      : ["the English clauses do not add up to its text"]),
    ...own.filter((held) => !named.has(held)).map((held) => `${held} belongs to it, and no clause names it`),
    ...clauses.flatMap((c) => clauseFaults(c, promise ? own : current)),
  ];
}

const rowsAt = (base: string): string[] =>
  git("ls-tree", base, TABLE) === "" ? [] : Object.keys(read<Clause[]>(TABLE, git("show", `${base}:${TABLE}`)));

function askedSince(base: string): string[] {
  const before = ["requirements", "promises"].reduce<Record<string, Said>>((all, file) => {
    const path = `${LEDGER}/${file}.json`;
    return Object.assign(all, read<Said>(path, git("show", `${base}:${path}`)));
  }, {});
  const rows = rowsAt(base);
  return Object.keys(said).filter((id) => {
    const [now, then] = [said[id]!, before[id]];
    return (
      now.state === "current" &&
      (rows.includes(id) || then?.state !== "current" || then.name !== now.name || then.ja !== now.ja)
    );
  });
}

const [base] = process.argv.slice(2);
if (!base) throw new Error("usage: node clauses.ts <the commit this change starts from>");
const asked = askedSince(base);
const faults = [
  ...asked.filter((id) => !Object.hasOwn(table, id)).map((id) => `${id}: ${TABLE} has no clauses for it`),
  ...Object.entries(table).flatMap(([id, clauses]) => faultsOf(id, clauses).map((fault) => `${id}: ${fault}`)),
];
for (const fault of faults) console.error(fault);
console.log(
  `clauses: ${asked.length} text(s) asked for, ${Object.keys(table).length} in the table, ${faults.length} fault(s)`,
);
if (faults.length > 0) process.exitCode = 1;
