import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { format, resolveConfig } from "prettier";
import { loadLedger, type Ledger } from "../requirements.ts";
import { promiseFrom } from "../six-lists/links/build.ts";
import { loadLinks, pick } from "../../../../.generated/req-tools/links.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "../../../..");
const LISTS = join(HERE, "../six-lists");
export const GENERATED = join(HERE, "generated");

type Row = { id: string; name?: string; kind?: string; dir?: string };
type ListName = { name: string; items: string };
type Nonfunctional = { id: string; kind: string; ja: string; verify: { how: string; ref: string }[] };
export type Sources = {
  lists: { XS: Row[]; [list: string]: unknown };
  listNames: ListName[];
  nonfunctional: Nonfunctional[];
  promises: Ledger["promises"];
};

const HEAD = "この頁は `docs/build.ts` が 7 覧・非機能・要件詳細から作ります。手で直さず、元を直して作り直します。";
const oneLine = (text: string): string => text.replace(/\s+/g, " ");
const detailId = (id: string): string => id.replace(/^[A-Z]+-/, "RD-");

const ARROW: Record<string, (id: string) => string> = {
  出る: (id) => `  AMATE --> ${id}`,
  受ける: (id) => `  ${id} --> AMATE`,
  両方: (id) => `  AMATE <--> ${id}`,
};
const GROUPS: [kind: string, title: string][] = [
  ["外部の相手", "相手"],
  ["基盤", "基盤"],
];

const NF_KIND: Record<string, string> = { level: "水準", list: "一覧", assurance: "保証" };
const VERIFY: Record<string, string> = { test: "試験", ci: "CI", manual: "手" };
function word(table: Record<string, string>, value: string, what: string): string {
  const found = table[value];
  if (found === undefined) throw new Error(`非機能の${what}「${value}」を文書に書けない`);
  return found;
}

function rowsOf(src: Sources, items: string): Row[] {
  return pick(src.lists, items).map(({ value }) => value as Row);
}

export function architecture(src: Sources): string {
  const node = (row: Row): string => `${row.id.replace("-", "_")}["${(row.name ?? row.id).replace(/"/g, "'")}"]`;
  const edge = (row: Row): string => {
    const arrow = ARROW[row.dir ?? ""];
    if (!arrow) throw new Error(`${row.id} の向き「${row.dir ?? ""}」を図に描けない`);
    return arrow(row.id.replace("-", "_"));
  };
  const unknownKind = src.lists.XS.filter((row) => !GROUPS.some(([kind]) => kind === row.kind));
  if (unknownKind.length)
    throw new Error(
      `図の枠に無い種類の外部システム: ${unknownKind.map((row) => `${row.id}（${row.kind ?? ""}）`).join("・")}`,
    );
  const group = (kind: string, title: string): string[] => {
    const rows = src.lists.XS.filter((row) => row.kind === kind);
    return [`  subgraph ${title}`, ...rows.map((row) => `    ${node(row)}`), "  end"];
  };
  return [
    "# 構成と外部システムの図",
    "",
    HEAD,
    "",
    "外部システムの覧の行から作った図です。矢印は呼ぶ向きで、AMATE から出るもの・AMATE が受けるもの・両方があります。",
    "",
    "```mermaid",
    "flowchart LR",
    '  AMATE(("AMATE"))',
    ...GROUPS.flatMap(([kind, title]) => group(kind, title)),
    ...src.lists.XS.map(edge),
    "```",
    "",
    ...src.lists.XS.map((row) => `- ${row.id} ${oneLine(row.name ?? "")}（${row.kind ?? ""}・${row.dir ?? ""}）`),
    "",
  ].join("\n");
}

function requirements(src: Sources): string {
  return [
    "# 要件",
    "",
    HEAD,
    "",
    "要件は 7 覧と非機能の 2 つです。この頁は 7 覧の行の数を数えます。行の中身は、要件 7 覧の頁で読めます（作り方は [site/requirements/README.md](../../site/requirements/README.md)）。",
    "",
    "## 7 覧の行の数",
    "",
    ...src.listNames.map(({ name, items }) => `- ${name}: ${rowsOf(src, items).length}`),
    "",
  ].join("\n");
}

export function nonfunctional(src: Sources): string {
  return [
    "# 非機能",
    "",
    HEAD,
    "",
    ...src.nonfunctional.map(
      (row) =>
        `- ${row.id}（${word(NF_KIND, row.kind, "種類")}）: ${oneLine(row.ja)}（確かめ方: ${row.verify.map((v) => `${word(VERIFY, v.how, "確かめ方")}（\`${v.ref}\`）`).join("・")}）`,
    ),
    "",
  ].join("\n");
}

export function details(src: Sources): string {
  const from = new Map(promiseFrom(src.promises).PRM.map((p) => [p.id, p.from]));
  const current = Object.entries(src.promises).filter(([id]) => from.has(id));
  const byRow = new Map<string, string[]>();
  for (const [id] of current) {
    for (const row of from.get(id) ?? []) byRow.set(row, [...(byRow.get(row) ?? []), detailId(id)]);
  }
  const perList = src.listNames.flatMap(({ name, items }) => {
    const rows = rowsOf(src, items).filter((row) => byRow.has(row.id));
    if (rows.length === 0) return [];
    return [`### ${name}`, "", ...rows.map((row) => `- ${row.id}: ${byRow.get(row.id)!.join("・")}`), ""];
  });
  return [
    "# 要件詳細",
    "",
    HEAD,
    "",
    "要件詳細は、AMATE が守ると決めた振る舞いを 1 文で書いたものです。7 覧の行を名指すものには、括弧の中にその行を並べました。",
    "",
    "## 要件詳細の一覧",
    "",
    ...current.map(([id, p]) => {
      const rows = from.get(id)!;
      return `- ${detailId(id)}: ${oneLine(p.ja ?? p.name)}${rows.length ? `（${rows.join("・")}）` : ""}`;
    }),
    "",
    "## 行ごとの要件詳細",
    "",
    ...perList,
  ].join("\n");
}

export async function documents(src: Sources): Promise<Record<string, string>> {
  const raw = {
    "architecture.md": architecture(src),
    "requirements.md": requirements(src),
    "nonfunctional.md": nonfunctional(src),
    "details.md": details(src),
  };
  const out: Record<string, string> = {};
  for (const [name, text] of Object.entries(raw)) {
    const file = join(GENERATED, name);
    out[name] = await format(text, { ...(await resolveConfig(file)), filepath: file });
  }
  return out;
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

export function loadSources(): Sources {
  const config = readJson<Parameters<typeof loadLinks>[1] & { lists: ListName[] }>(join(LISTS, "links/links.json"));
  const input = loadLinks(REPO, config);
  return {
    lists: input.lists as Sources["lists"],
    listNames: config.lists.map(({ name, items }) => ({ name, items })),
    nonfunctional: input.nonfunctional as Nonfunctional[],
    promises: loadLedger().promises,
  };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(GENERATED, { recursive: true });
  for (const [name, text] of Object.entries(await documents(loadSources()))) writeFileSync(join(GENERATED, name), text);
}
