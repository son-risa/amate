import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SLICE_PATTERN = ".ratchet-slice-pattern";

const PATTERN_SPECIALS = "\\^$.*+?()[]{}|\"'`";
const WRITE_PATTERN = `require('node:fs').writeFileSync('${SLICE_PATTERN}', Array.from(process.argv[1], (c) => ${JSON.stringify(PATTERN_SPECIALS)}.includes(c) ? '.' : c).join(''))`;

type Row = {
  name: string;
  command: string[];
  cwd: string;
  env?: Record<string, string>;
  whole_s?: number;
  slice?: Slice;
} & Record<string, unknown>;
export type Slice = { cmd: string[]; run: string[]; files: string[] };

export const SLICE_COST_S = { node: 2.72, pg: 7.33 };

function shellQuote(arg: string): string {
  return `'${arg.replaceAll("'", `'"'"'`)}'`;
}

export function sliceFor(row: Row): Slice | undefined {
  const c = row.command;
  const narrowed = [...c, row.env?.NODE_OPTIONS ?? ""].some((a) => a.includes("--test-name-pattern"));
  const pg = c[0] === "node" && c[1] === "scripts/run-pg-tests.mjs";
  if (narrowed || !(pg || (c[0] === "node" && c.includes("--test")))) return undefined;
  if (!(row.whole_s !== undefined && row.whole_s > SLICE_COST_S[pg ? "pg" : "node"])) return undefined;
  const source = row.cwd === "." ? SLICE_PATTERN : join(relative(row.cwd, "."), SLICE_PATTERN);
  const run = pg
    ? `p=$(cat ${source}) && NODE_OPTIONS="$NODE_OPTIONS --test-name-pattern=\\"$p\\"" exec ${c.map(shellQuote).join(" ")}`
    : `p=$(cat ${source}) && exec ${c.slice(0, -1).map(shellQuote).join(" ")} --test-name-pattern="$p" ${shellQuote(c.at(-1)!)}`;
  return { cmd: ["node", "-e", WRITE_PATTERN, "--", "{{name}}"], run: ["bash", "-c", run], files: [SLICE_PATTERN] };
}

function withSlices(rows: Row[]): Row[] {
  return rows.map(({ slice: _old, ...row }) => {
    const slice = sliceFor(row);
    return slice ? { ...row, slice } : row;
  });
}

if (import.meta.main) {
  const file = join(dirname(fileURLToPath(import.meta.url)), "../../../.vicara/ledger/runners.json");
  writeFileSync(file, JSON.stringify(withSlices(JSON.parse(readFileSync(file, "utf8")) as Row[]), null, 2) + "\n");
}
