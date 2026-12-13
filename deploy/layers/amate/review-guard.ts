const PLAIN = new Set([
  "grep",
  "rg",
  "cat",
  "head",
  "tail",
  "ls",
  "wc",
  "uniq",
  "diff",
  "comm",
  "jq",
  "echo",
  "printf",
  "basename",
  "dirname",
  "realpath",
  "stat",
  "file",
  "cut",
  "tr",
  "pwd",
  "true",
  "false",
  "date",
  "seq",
  "column",
  "expr",
  "nl",
  "od",
  "md5",
  "shasum",
  "xxd",
]);

const READ_ONLY_GIT = new Set([
  "diff",
  "log",
  "show",
  "status",
  "rev-parse",
  "rev-list",
  "ls-files",
  "ls-tree",
  "cat-file",
  "merge-base",
  "describe",
  "blame",
  "grep",
  "shortlog",
  "archive",
  "for-each-ref",
  "show-ref",
  "name-rev",
  "count-objects",
  "var",
  "check-ignore",
]);

const READ_ONLY_GH = new Set(["pr", "issue", "run", "repo", "release", "search", "api"]);
const READ_ONLY_GH_SUB = new Set(["view", "list", "diff", "checks", "status"]);
const READ_ONLY_SCRIPTS = new Set(["lint", "lint:knip", "lint:ox", "typecheck", "format:check", "test"]);
const LAYER_GATES = /^(deploy\/layers\/amate\/)?check-(all|fork-drift|patch-ledger|upstream-sync)\.sh$/;
const ENV_PREFIX = /^[A-Za-z_][A-Za-z0-9_]*=/;
const LONG_OUTPUT = /^--output(=|$)/;
const SHORT_OUTPUT = /^-o/;
const PRINT_SCRIPT = /^(\d+(,(\d+|\$))?|\$|\/[^/]*\/)p$/;
const GH_FIELDS = /^(-f|-F|--field|--raw-field|--input)(=|$)/;
const GH_METHOD = /^(--method|-X)(=(.*))?$/;

interface Scan {
  segments: string[];
  redirectTargets: string[];
  substitutions: string[];
}

function scan(command: string): Scan | undefined {
  const segments: string[] = [];
  const redirectTargets: string[] = [];
  const substitutions: string[] = [];
  let current = "";
  let quote: string | undefined;

  const takeBalanced = (from: number, open: string, close: string): number | undefined => {
    let depth = 0;
    for (let i = from; i < command.length; i++) {
      const c = command[i]!;
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === open) depth++;
      else if (c === close && --depth === 0) return i;
    }
    return undefined;
  };
  const takeWord = (from: number): { word: string; next: number } => {
    let i = from;
    while (i < command.length && /\s/.test(command[i]!)) i++;
    let word = "";
    let q: string | undefined;
    for (; i < command.length; i++) {
      const c = command[i]!;
      if (q) {
        if (c === q) q = undefined;
        else word += c;
        continue;
      }
      if (c === '"' || c === "'") {
        q = c;
        continue;
      }
      if (/[\s;|&<>]/.test(c)) break;
      word += c;
    }
    return { word, next: i };
  };

  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (quote) {
      if (c === "\\" && quote === '"') {
        current += c + (command[i + 1] ?? "");
        i++;
        continue;
      }
      if (c === quote) quote = undefined;
      current += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      current += c;
      continue;
    }
    if (c === "\\") {
      current += c + (command[i + 1] ?? "");
      i++;
      continue;
    }

    if (c === "`") {
      const end = command.indexOf("`", i + 1);
      if (end === -1) return undefined;
      substitutions.push(command.slice(i + 1, end));
      i = end;
      current += " SUBSTITUTION ";
      continue;
    }
    if (c === "$" && command[i + 1] === "(") {
      const end = takeBalanced(i + 1, "(", ")");
      if (end === undefined) return undefined;
      substitutions.push(command.slice(i + 2, end));
      i = end;
      current += " SUBSTITUTION ";
      continue;
    }
    if ((c === "<" || c === ">") && command[i + 1] === "(") {
      const end = takeBalanced(i + 1, "(", ")");
      if (end === undefined) return undefined;
      substitutions.push(command.slice(i + 2, end));
      i = end;
      current += " SUBSTITUTION ";
      continue;
    }
    if (c === ">") {
      let j = i + 1;
      if (command[j] === ">" || command[j] === "|") j++;
      if (command[j] === "&") {
        const { word, next } = takeWord(j + 1);
        redirectTargets.push(`&${word}`);
        i = next - 1;
        continue;
      }
      const { word, next } = takeWord(j);
      redirectTargets.push(word);
      i = next - 1;
      continue;
    }
    if (c === ";" || c === "\n" || c === "&" || c === "|") {
      if (command[i + 1] === c) i++;
      segments.push(current);
      current = "";
      continue;
    }
    current += c;
  }
  if (quote) return undefined;
  segments.push(current);
  return { segments: segments.map((s) => s.trim()).filter(Boolean), redirectTargets, substitutions };
}

function words(segment: string): string[] {
  const out: string[] = [];
  let word = "";
  let quote: string | undefined;
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i]!;
    if (quote) {
      if (c === quote) quote = undefined;
      else word += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "\\") {
      word += segment[i + 1] ?? "";
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      if (word) out.push(word);
      word = "";
      continue;
    }
    word += c;
  }
  if (word) out.push(word);
  return out.filter((w) => w !== "SUBSTITUTION");
}

function gitReadsOnly(rest: string[]): boolean {
  if (rest.some((w) => w === "-c" || w.startsWith("-c=") || w.startsWith("--config-env"))) return false;
  const args = rest.filter((w, i) => w !== "-C" && rest[i - 1] !== "-C");
  if (args.includes("--version") || args.includes("--help")) return true;
  const sub = args.find((w) => !w.startsWith("-"));
  if (sub === undefined) return false;
  if (sub === "config") return args.some((w) => /^(--get|--get-all|--get-regexp|--list|-l)$/.test(w));
  if (sub === "remote") return args.every((w) => w === "remote" || w === "-v" || w === "show" || w === "get-url");
  if (!READ_ONLY_GIT.has(sub)) return false;
  if (args.some((w) => LONG_OUTPUT.test(w))) return false;
  return sub !== "archive" || !args.some((w) => SHORT_OUTPUT.test(w));
}

function verbReadsOnly(all: string[]): boolean {
  const verb = all[0];
  const rest = all.slice(1);
  if (verb === undefined) return true;
  if (ENV_PREFIX.test(verb)) return false;
  if (PLAIN.has(verb)) return true;
  switch (verb) {
    case "git":
      return gitReadsOnly(rest);
    case "sort":
      return !rest.some((w) => SHORT_OUTPUT.test(w) || LONG_OUTPUT.test(w));
    case "sed": {
      if (rest.some((w) => w.startsWith("-") && w !== "-n")) return false;
      const script = rest.find((w) => !w.startsWith("-"));
      return script !== undefined && PRINT_SCRIPT.test(script);
    }
    case "find":
      return !rest.some((w) => /^-(delete|exec|execdir|ok|okdir|fprint|fprintf|fls)$/.test(w));
    case "npm":
      return rest[0] === "test" || (rest[0] === "run" && rest[1] !== undefined && READ_ONLY_SCRIPTS.has(rest[1]));
    case "npx":
      if (rest[0] === "prettier") return rest.includes("--check") || rest.includes("-c");
      if (rest[0] === "tsc") return rest.includes("--noEmit");
      if (rest[0] === "tsx") return rest.includes("--test");
      if (rest[0] === "eslint") return !rest.some((w) => w === "--fix" || LONG_OUTPUT.test(w) || SHORT_OUTPUT.test(w));
      if (rest[0] === "knip") return !rest.includes("--fix");
      return false;
    case "node":
      if (rest.some((w) => ["-e", "-p", "--eval", "--print"].includes(w))) return false;
      return rest.includes("--test") || rest.includes("--version") || rest.includes("-v");
    case "bash":
      return rest.length > 0 && LAYER_GATES.test(rest[0]!) && !rest.some((w) => LONG_OUTPUT.test(w));
    case "gh": {
      if (!READ_ONLY_GH.has(rest[0] ?? "")) return false;
      if (rest.some((w) => GH_FIELDS.test(w))) return false;
      for (const [i, w] of rest.entries()) {
        const method = GH_METHOD.exec(w);
        if (method && (method[3] ?? rest[i + 1]) !== "GET") return false;
      }
      if (rest[0] === "api" || rest[0] === "search") return true;
      return READ_ONLY_GH_SUB.has(rest[1] ?? "");
    }
    default:
      return false;
  }
}

export function readsOnly(command: string): boolean {
  const text = command.trim();
  if (text === "") return true;
  const parsed = scan(text);
  if (parsed === undefined) return false;
  if (parsed.redirectTargets.some((t) => t !== "/dev/null" && !/^&\d*$/.test(t))) return false;
  if (!parsed.substitutions.every((inner) => readsOnly(inner))) return false;
  return parsed.segments.every((segment) => verbReadsOnly(words(segment)));
}
