import { isUserItem, type Item } from "./items.ts";

export const SEARCH_HIT_LIMIT = 40;

const MAX_TERMS = 8;

export function searchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TERMS);
}

const MIN_PREFIX_LEN = 3;

function queryTerms(query: string): { term: string; prefix: boolean }[] {
  return searchTerms(query).map((term) => ({ term, prefix: term.length >= MIN_PREFIX_LEN }));
}

function tsQuery(query: string, operator: string): string | null {
  const terms = queryTerms(query);
  if (!terms.length) return null;
  return terms.map(({ term, prefix }) => (prefix ? `${term}:*` : term)).join(` ${operator} `);
}

export function tsPrefixQuery(query: string): string | null {
  return tsQuery(query, "&");
}

export function tsPhraseQuery(query: string): string | null {
  return tsQuery(query, "<->");
}

export function itemSearchAuthor(item: Pick<Item, "kind" | "body">): string | undefined {
  if (!isUserItem(item)) return undefined;
  const name = item.body.name;
  return typeof name === "string" && name.trim() ? name.trim() : undefined;
}

const UNSPACED = String.raw`\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}`;
const HAS_UNSPACED = new RegExp(`[${UNSPACED}]`, "u");
const WORD_BREAK = new RegExp(String.raw`[^\p{L}\p{N}]+|[${UNSPACED}]+`, "u");

export function matchesSearchTerms(text: string, terms: readonly string[]): boolean {
  if (!terms.length) return false;
  const lower = text.toLowerCase();
  const words = lower.split(WORD_BREAK);
  return terms.every((term) =>
    HAS_UNSPACED.test(term)
      ? lower.includes(term)
      : words.some((w) => (term.length >= MIN_PREFIX_LEN ? w.startsWith(term) : w === term)),
  );
}

function wordPrefixIndex(lower: string, term: string): number {
  for (let i = lower.indexOf(term); i >= 0; i = lower.indexOf(term, i + 1)) {
    if (i === 0 || WORD_BREAK.test(lower[i - 1]!)) return i;
  }
  return -1;
}

export function searchSnippet(text: string, terms: readonly string[], max = 240): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= max) return oneLine;
  const lower = oneLine.toLowerCase();
  const first = (find: (term: string) => number) => Math.min(...terms.map(find).filter((i) => i >= 0));
  const word = first((term) => wordPrefixIndex(lower, term));
  const anywhere = Number.isFinite(word) ? word : first((term) => lower.indexOf(term));
  const at = Number.isFinite(anywhere) ? anywhere : 0;
  const start = Math.max(0, Math.min(at - Math.floor(max / 3), oneLine.length - max));
  const clip = oneLine.slice(start, start + max);
  return `${start > 0 ? "…" : ""}${clip}${start + max < oneLine.length ? "…" : ""}`;
}
