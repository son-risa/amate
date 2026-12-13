import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { matchText, readWordList, type WordList } from "../../private-words.ts";
import { plainText, walkJson } from "../../scan-text.ts";
import { GROUPS, RELS } from "../../six-lists-grid.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, "../../six-lists");
const MARKS = ["PA", "PV", "XPV"] as const;
type Json = Record<string, unknown>;
type PublicLists = { lists: Json; steps: unknown[]; config: Json };

function wordsIn(text: string, list: WordList): string[] {
  const counts = new Map<string, number>();
  const tagless = plainText(text.replace(/(?![\t\n\f\r])\p{Cc}/gu, ""))
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, "");
  for (const form of [text, tagless]) {
    const seen = new Map<string, number>();
    matchText(form, list, (name) => seen.set(name, (seen.get(name) ?? 0) + 1));
    for (const [name, n] of seen) counts.set(name, Math.max(counts.get(name) ?? 0, n));
  }
  return [...counts].flatMap(([name, n]) => Array<string>(n).fill(name));
}

export function leaks(value: unknown, list: WordList): string[] {
  const hits: string[] = [];
  walkJson(JSON.stringify(value), "the page data", "", (text, at) => {
    for (const name of wordsIn(text, list)) hits.push(`${at}: ${name}`);
  });
  return hits;
}

export function pageLeaks(file: string, list: WordList): string[] {
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  const hits = wordsIn(text, list);
  return [...new Set(hits)].flatMap((name) => {
    const at = lines.flatMap((line, i) => wordsIn(line, list).flatMap((hit) => (hit === name ? [String(i + 1)] : [])));
    return hits.filter((hit) => hit === name).map((_, n) => `${file}:${at[n] ?? "?"}: ${name}`);
  });
}

const withStatus = ({ label, status: _status, ...row }: Json): Json => ({ ...row, status: label ?? "" });

const keyOf = (legend: string): string => legend.replace(/^who-/, "");

export function publicLists(base: Json, steps: unknown[], texts: Json, list: WordList): PublicLists {
  const lists = Object.fromEntries(
    Object.entries(base)
      .filter(([key]) => !(MARKS as readonly string[]).includes(key))
      .map(([key, value]) => [key, key === "ROWS" ? (value as Json[]).map(withStatus) : value]),
  );
  const config = {
    ...texts,
    actors: GROUPS.map((group) => ({
      key: keyOf(group.legend),
      label: group.name,
      legend: group.note,
      relations: group.width > 1,
    })),
    relations: RELS.map(([k, name]) => ({ k, name })),
    steps: {
      ...(texts.steps as Json),
      who: Object.fromEntries(GROUPS.flatMap((group) => group.actors.map((actor) => [actor, keyOf(group.legend)]))),
    },
  };
  const hits = leaks({ lists, steps, config }, list);
  if (hits.length > 0) throw new Error(`公開の頁に出せない語がある（${hits.length} 件）\n${hits.join("\n")}`);
  return { lists, steps, config };
}

function read(file: string): unknown {
  const text = readFileSync(file, "utf8");
  walkJson(text, file, "", () => {});
  return JSON.parse(text);
}

export function loadPublicLists(list: WordList): PublicLists {
  return publicLists(
    read(join(SOURCE, "base.json")) as Json,
    read(join(SOURCE, "steps.json")) as unknown[],
    read(join(HERE, "config.json")) as Json,
    list,
  );
}

const USAGE =
  "usage: node deploy/layers/amate/site/requirements/export.ts --words <word list outside this repo> (--out <dir> | --page <index.html>)\n";

function main(): number {
  const { values } = parseArgs({
    options: { words: { type: "string" }, out: { type: "string" }, page: { type: "string" } },
  });
  if (values.words === undefined || (values.page === undefined) === (values.out === undefined)) {
    process.stderr.write(USAGE);
    return 2;
  }
  const list = readWordList(readFileSync(values.words, "utf8"));
  if (values.page !== undefined) {
    const hits = pageLeaks(values.page, list);
    for (const hit of hits) process.stderr.write(`${hit}\n`);
    process.stdout.write(`${values.page}: 公開の頁に出せない語 ${hits.length} 件\n`);
    return hits.length > 0 ? 1 : 0;
  }
  const out = values.out!;
  const { lists, steps, config } = loadPublicLists(list);
  mkdirSync(out, { recursive: true });
  for (const [name, value] of Object.entries({ lists, steps, config }))
    writeFileSync(join(out, `${name}.json`), `${JSON.stringify(value, null, 1)}\n`);
  process.stdout.write(`${out} に lists.json・steps.json・config.json を書いた\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
