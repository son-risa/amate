const REFERENCE = /&(?:#(x[0-9a-f]+|\d+);?|([a-z][a-z0-9]*);)/gi;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const STRING_TOKEN = /"(?:[^"\\]|\\.)*"/g;

function decodeOnce(text: string): string {
  return text.replace(REFERENCE, (whole, code: string | undefined, name: string | undefined) => {
    if (code === undefined) return NAMED[name!.toLowerCase()] ?? "";
    const point = code[0] === "x" || code[0] === "X" ? parseInt(code.slice(1), 16) : Number(code);
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

const tidy = (text: string): string =>
  decodeOnce(text)
    .replace(/\p{Cc}/gu, " ")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFKC");

export function plainText(text: string): string {
  let current = text;
  for (;;) {
    const next = tidy(current);
    if (next === current) return current;
    current = next;
  }
}

export const isPlain = (text: string): boolean => plainText(text) === text;

class NumberText {
  readonly source: string;
  constructor(source: string) {
    this.source = source;
  }
}

function walk(value: unknown, at: string, visit: (text: string, at: string) => void): number {
  if (typeof value === "string") {
    visit(value, at);
    return 1;
  }
  if (value instanceof NumberText) {
    visit(value.source, at);
    return 0;
  }
  if (Array.isArray(value)) return value.reduce((n: number, child, i) => n + walk(child, `${at}[${i}]`, visit), 0);
  if (value !== null && typeof value === "object")
    return Object.entries(value).reduce((n, [key, child], i) => {
      visit(key, `${at}.#${i} (key)`);
      return n + 1 + walk(child, `${at}.#${i}`, visit);
    }, 0);
  return 0;
}

export function walkJson(text: string, where: string, at: string, visit: (text: string, at: string) => void): void {
  let value: unknown;
  try {
    value = JSON.parse(text, (_key, parsed: unknown, context?: { source: string }) =>
      typeof parsed === "number" ? new NumberText(context!.source) : parsed,
    );
  } catch {
    throw new Error(`${where} is not JSON`);
  }
  if (walk(value, at, visit) !== (text.match(STRING_TOKEN) ?? []).length)
    throw new Error(`${where} repeats a key, so JSON.parse keeps one value and the count would miss the other`);
}
