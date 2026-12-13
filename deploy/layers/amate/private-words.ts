import { readdirSync, readFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isPlain, plainText, walkJson } from "./scan-text.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DIRS = ["deploy/layers/amate/six-lists", ".vicara/ledger"];

type Word = { name: string; pattern: RegExp };
export type WordList = { words: Word[]; literals: RegExp[] };
export type LedgerCount = { ledger: string; strings: number; counts: Map<string, number> };
type OnHit = (ledger: string, at: string, name: string, field: string | undefined) => void;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EDGE = "[\\p{L}\\p{N}\\p{M}_]";

export function readWordList(text: string): WordList {
  walkJson(text, "the word list", "", () => {});
  const raw = JSON.parse(text) as { words?: unknown; literals?: unknown } | null;
  if (typeof raw !== "object" || raw === null) throw new Error("the word list is not a JSON object");
  if (!Array.isArray(raw.words) || raw.words.length === 0) throw new Error("the word list names no words");
  const names = new Set<string>();
  const words = raw.words.map((entry: { name?: unknown; pattern?: unknown } | null, i: number) => {
    if (
      typeof entry !== "object" ||
      entry === null ||
      typeof entry.name !== "string" ||
      entry.name === "" ||
      typeof entry.pattern !== "string"
    )
      throw new Error(`word ${i} needs a name and a pattern`);
    if (!isPlain(entry.pattern) || !isPlain(entry.name))
      throw new Error(`word ${i} holds text that the scan rewrites before matching, so it could never match`);
    if (names.has(entry.name)) throw new Error(`word ${i} repeats the name of an earlier word`);
    names.add(entry.name);
    try {
      return { name: entry.name, pattern: new RegExp(entry.pattern, "giu") };
    } catch {
      throw new Error(`word ${i} has a pattern that does not compile`);
    }
  });
  const literals = raw.literals ?? [];
  if (!Array.isArray(literals)) throw new Error("literals must be a list");
  literals.forEach((literal: unknown, i: number) => {
    if (typeof literal !== "string" || literal === "" || !isPlain(literal))
      throw new Error(`literal ${i} must be non-empty text the scan leaves as it is`);
  });
  return {
    words,
    literals: (literals as string[]).map((literal) => new RegExp(`(?<!${EDGE})${escape(literal)}(?!${EDGE})`, "giu")),
  };
}

export function matchText(text: string, list: WordList, onMatch: (name: string) => void): void {
  const plain = plainText(text);
  const literals = list.literals.flatMap((literal) =>
    Array.from(plain.matchAll(literal), (m): [number, number] => [m.index, m.index + m[0].length]),
  );
  for (const word of list.words)
    for (const m of plain.matchAll(word.pattern)) {
      if (m[0].length === 0) throw new Error(`the pattern of ${word.name} matched an empty stretch of text`);
      const end = m.index + m[0].length;
      if (!literals.some(([from, to]) => from <= m.index && end <= to)) onMatch(word.name);
    }
}

export function ledgerFiles(root: string): string[] {
  const files = DIRS.flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).flatMap((e) => {
      const file = join(e.parentPath, e.name).slice(root.length + 1);
      if (e.isDirectory()) return [];
      if (!e.isFile()) throw new Error(`${file} is neither a file nor a dir, and the count does not follow it`);
      return [file];
    }),
  ).sort();
  if (files.length === 0) throw new Error(`${DIRS.join(" and ")} hold no files; the count would read nothing`);
  return files;
}

export function countLayer(root: string, list: WordList, onHit?: OnHit): LedgerCount[] {
  return ledgerFiles(root).map((ledger) => {
    const counts = new Map<string, number>(list.words.map((w) => [w.name, 0]));
    let strings = 0;
    const keys = new Map<string, string>();
    const visit = (text: string, at: string): void => {
      strings += 1;
      if (at.endsWith(" (key)")) keys.set(at.slice(0, -" (key)".length), text);
      const field = keys.get(at.replace(/(\[\d+\])+$/, ""));
      const named = new Set<string>();
      matchText(text, list, (name) => {
        counts.set(name, counts.get(name)! + 1);
        named.add(name);
      });
      for (const name of named) onHit?.(ledger, at, name, field);
    };
    const text = readFileSync(join(root, ledger), "utf8");
    if (ledger.endsWith(".jsonl"))
      text.split("\n").forEach((line, i) => {
        if (line.trim() !== "") walkJson(line, `${ledger}:${i + 1}`, `:${i + 1}`, visit);
      });
    else if (ledger.endsWith(".json")) walkJson(text, ledger, "", visit);
    else visit(text, "");
    if (strings === 0) throw new Error(`${ledger} holds no strings; the count would read nothing`);
    return { ledger, strings, counts };
  });
}

export function report(counts: LedgerCount[], list: WordList): string {
  const names = list.words.map((w) => w.name);
  const total = new Map(names.map((n) => [n, counts.reduce((sum, c) => sum + c.counts.get(n)!, 0)]));
  const lines = [
    ["ledger", "strings", ...names],
    ...counts.map((c) => [c.ledger, String(c.strings), ...names.map((n) => String(c.counts.get(n)))]),
    ["total", String(counts.reduce((n, c) => n + c.strings, 0)), ...names.map((n) => String(total.get(n)))],
  ];
  return `${lines.map((l) => l.join("\t")).join("\n")}\n`;
}

export const placeLine = (ledger: string, at: string, name: string): string => `${ledger}${at}\t${name}\n`;

export function main(argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    options: { words: { type: "string" }, places: { type: "boolean", default: false } },
  });
  if (values.words === undefined) {
    writeSync(2, "usage: node deploy/layers/amate/private-words.ts --words <word list outside this repo> [--places]\n");
    return 2;
  }
  const list = readWordList(readFileSync(values.words, "utf8"));
  const counts = countLayer(
    REPO,
    list,
    values.places ? (ledger, at, name) => writeSync(1, placeLine(ledger, at, name)) : undefined,
  );
  writeSync(1, report(counts, list));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
