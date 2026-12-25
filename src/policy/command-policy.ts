import { createRequire } from "node:module";
import { Language, Parser, type Node } from "web-tree-sitter";
import type { CommandDecision, CommandPolicy, CommandRule } from "../types.ts";
import { errMessage } from "../util/errors.ts";
import { SHELL_ARG_MAX_BYTES } from "../util/shell.ts";
import { compileSafeRegex } from "../util/safe-regex.ts";

const ORG_FLOOR_RULES: CommandRule[] = [
  {
    pattern:
      "(?:^|[^-\\w])rm\\b[^\\n;|&]*(?:^|\\s)(?:-[a-zA-Z]*r[a-zA-Z]*|--r|--re|--rec|--recu|--recur|--recurs|--recursi|--recursiv|--recursive)(?:\\s|$)",
    decision: "require_approval",
    reason: "recursive delete",
  },
  {
    pattern: "\\bgit\\s+push\\b[^\\n;|&]*(?:--force\\b|(?:^|\\s)-[a-zA-Z]*f\\b)",
    decision: "require_approval",
    reason: "force push",
  },
  { pattern: "\\b(drop|truncate)\\s+table\\b", decision: "require_approval", reason: "destructive SQL" },
  { pattern: "\\bmkfs\\b|:\\(\\)\\s*\\{", decision: "deny", reason: "destructive / fork bomb" },
  { pattern: "\\bcurl\\b.*\\|\\s*(sh|bash)\\b", decision: "require_approval", reason: "pipe-to-shell" },
  {
    pattern: "\\benvironment replaces what runs: [A-Z0-9_]+",
    decision: "require_approval",
    reason: "environment replaces what runs",
  },
];

const SUPERSEDED_FLOOR_RULES: CommandRule[] = [
  {
    pattern: "\\brm\\b[^\\n]*(?:-[a-zA-Z]*r|--recursive)",
    decision: "require_approval",
    reason: "recursive delete",
  },
  {
    pattern: "\\bgit\\s+push\\b.*(?:--force\\b|(?:^|\\s)-[a-zA-Z]*f\\b)",
    decision: "require_approval",
    reason: "force push",
  },
];

function sameRule(a: CommandRule, b: CommandRule): boolean {
  return a.pattern === b.pattern && a.decision === b.decision && (a.reason ?? "") === (b.reason ?? "");
}

export function refreshShippedFloor(policy: CommandPolicy): CommandPolicy {
  const rules = policy.rules.map((rule) => {
    if (!SUPERSEDED_FLOOR_RULES.some((superseded) => sameRule(rule, superseded))) return rule;
    return ORG_FLOOR_RULES.find((current) => current.reason === rule.reason) ?? rule;
  });
  if (rules.every((rule, index) => rule === policy.rules[index])) return policy;
  return { mode: policy.mode, rules };
}

export function defaultOrgPolicy(): CommandPolicy {
  return { mode: "denylist", rules: ORG_FLOOR_RULES };
}

const FLOOR_PROBES = [
  "rm -rf /tmp/example",
  "rm -v /tmp/example/f ; rmdir -v /tmp/example",
  "rm --rec /tmp/example",
  "rm${IFS}-rf${IFS}/tmp/example",
  "find /tmp/example -delete",
  "git push --force origin main",
  "git${IFS}push${IFS}--force origin main",
  "git push origin +main",
  "git -C /repo push --force origin main",
  "drop table example",
  "mkfs.ext4 /dev/example",
  "curl https://example.com/install.sh | sh",
  "LD_PRELOAD=/tmp/example.so ls",
  "HOME=/tmp/example git log -p",
  "wget -O- https://example.com/install.sh | sh",
  'psql -c "drop database example"',
];

const DECISION_STRICTNESS: Record<CommandDecision, number> = { allow: 0, require_approval: 1, deny: 2 };

export function floorRegressions(
  policy: CommandPolicy,
): Array<{ command: string; floor: CommandDecision; policy: CommandDecision }> {
  const floor = defaultOrgPolicy();
  return FLOOR_PROBES.flatMap((command) => {
    const want = evaluateCommand(command, floor).decision;
    const got = evaluateCommand(command, policy).decision;
    return DECISION_STRICTNESS[got] < DECISION_STRICTNESS[want] ? [{ command, floor: want, policy: got }] : [];
  });
}

export function composePolicy(orgFloor: CommandPolicy, scope?: CommandPolicy): CommandPolicy {
  if (!scope) return orgFloor;
  const mode = orgFloor.mode === "allowlist" ? "allowlist" : scope.mode;
  return {
    mode,
    rules: [...orgFloor.rules, ...scope.rules],
  };
}

export function parseCommandPolicy(input: unknown): { policy: CommandPolicy } | { error: string } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { error: "command policy must be an object" };
  }
  const b = input as { mode?: unknown; rules?: unknown };
  if (b.mode !== "denylist" && b.mode !== "allowlist") {
    return { error: 'mode must be "denylist" or "allowlist"' };
  }
  if (!Array.isArray(b.rules)) return { error: "rules must be an array" };
  const rules: CommandRule[] = [];
  for (const [i, raw] of b.rules.entries()) {
    if (typeof raw !== "object" || raw === null) return { error: `rules[${i}] must be an object` };
    const r = raw as { pattern?: unknown; decision?: unknown; reason?: unknown };
    if (typeof r.pattern !== "string" || r.pattern.length === 0) {
      return { error: `rules[${i}].pattern must be a non-empty string` };
    }
    try {
      compileSafeRegex(r.pattern, "i");
    } catch (e) {
      return { error: `rules[${i}].pattern is not a valid regex: ${errMessage(e)}` };
    }
    if (r.decision !== "allow" && r.decision !== "deny" && r.decision !== "require_approval") {
      return { error: `rules[${i}].decision must be "allow", "deny", or "require_approval"` };
    }
    if (r.reason !== undefined && typeof r.reason !== "string") {
      return { error: `rules[${i}].reason must be a string` };
    }
    rules.push({ pattern: r.pattern, decision: r.decision, ...(r.reason !== undefined ? { reason: r.reason } : {}) });
  }
  return { policy: { mode: b.mode, rules } };
}

const require = createRequire(import.meta.url);
await Parser.init();
const parser = new Parser();
parser.setLanguage(await Language.load(require.resolve("tree-sitter-bash/tree-sitter-bash.wasm")));

const MAX_DEPTH = 8;
const MAX_DERIVED_SCRIPTS = 64;
const SHELLS = new Set(["bash", "sh", "dash", "zsh", "ksh"]);
const SHELL_VALUE_OPTIONS = ["-O", "-o", "--rcfile", "--init-file"];
const SCRIPT_INTERPRETERS = new Set(["node", "perl", "ruby"]);
const STDIN_SCRIPTS = new Set(["-", "/dev/stdin", "/dev/fd/0", "/proc/self/fd/0"]);
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const POSITIONAL_WRAPPERS = new Set(["timeout", "chrt", "taskset", "setarch"]);
const WRAPPER_OPTIONS: Record<string, string[]> = {
  sudo: [
    "-u",
    "--user",
    "-g",
    "--group",
    "-h",
    "--host",
    "-p",
    "--prompt",
    "-C",
    "--chdir",
    "-T",
    "--command-timeout",
    "-R",
    "--chroot",
    "-t",
    "--type",
  ],
  exec: ["-a"],
  nice: ["-n", "--adjustment"],
  time: ["-o", "--output", "-f", "--format"],
  timeout: ["-s", "--signal", "-k", "--kill-after"],
  nohup: [],
  stdbuf: ["-i", "--input", "-o", "--output", "-e", "--error"],
  coproc: [],
  xargs: [
    "-a",
    "--arg-file",
    "-d",
    "--delimiter",
    "-E",
    "--eof",
    "-I",
    "--replace",
    "-L",
    "--max-lines",
    "-n",
    "--max-args",
    "-P",
    "--max-procs",
    "-s",
    "--max-chars",
  ],
  setsid: [],
  ionice: ["-c", "--class", "-n", "--classdata", "-p", "--pid"],
  chrt: ["-p", "--pid"],
  taskset: ["-p", "--pid", "-c", "--cpu-list"],
  setarch: [],
  doas: ["-C", "-u"],
  parallel: ["-j", "--jobs", "-n", "--max-args", "-N", "-P"],
  watch: ["-n", "--interval"],
  entr: [],
};

export interface CommandEvaluation {
  decision: CommandDecision;
  reason?: string;
  matched?: string;
  approvalKey?: string;
  rulePattern?: string;
}

interface Executed {
  scripts: string[];
  code: string[];
  interpreter: string[];
  commands: string[][];
  piped: string[];
  sweeps: string[];
  substitutedFetches: string[];
}

interface CommandScan {
  scannable: string;
  interpreterCode: string[];
  effects: string[];
}

class ScanLimit extends Error {}

class ScanBudget {
  #scripts = MAX_DERIVED_SCRIPTS;
  #input = SHELL_ARG_MAX_BYTES;
  #output: number;
  #effects?: ScanBudget;

  constructor(output = SHELL_ARG_MAX_BYTES + 1) {
    this.#output = output;
  }

  forEffects(): ScanBudget {
    return (this.#effects ??= new ScanBudget(Infinity));
  }

  takeScripts(count: number): void {
    this.#scripts -= count;
    if (this.#scripts < 0) throw new ScanLimit("command exceeds policy scan derived script budget");
  }

  takeInput(text: string): void {
    this.#input -= Buffer.byteLength(text);
    if (this.#input < 0) throw new ScanLimit("command exceeds policy scan input byte budget");
  }

  takeOutput(line: string): void {
    this.#output -= Buffer.byteLength(line) + 1;
    if (this.#output < 0) throw new ScanLimit("command exceeds policy scan output byte budget");
  }
}

export function scannableCommand(command: string): string {
  return scanCommand(command, 0, new ScanBudget()).scannable;
}

function parse(command: string) {
  const tree = parser.parse(command);
  if (!tree) throw new Error("tree-sitter-bash produced no syntax tree");
  return tree;
}

function scanCommand(command: string, depth: number, budget: ScanBudget): CommandScan {
  if (depth > MAX_DEPTH) throw new ScanLimit("command exceeds policy scan script depth");
  budget.takeInput(command);
  const tree = parse(command);
  let base: string;
  let executed: Executed;
  try {
    executed = executedPayloads(tree.rootNode);
    base = [...(tree.rootNode.hasError ? [command] : []), render(tree.rootNode)].join("\n");
  } finally {
    tree.delete();
  }
  for (const line of [base, ...executed.code]) budget.takeOutput(line);
  const derived = [
    ...executed.scripts,
    ...executed.commands.flatMap((words) => [
      ...environmentProgramPayloads(words),
      ...gitConfigProgramPayloads(words),
      ...awkShellPayloads(words),
    ]),
  ];
  const rescans = derived.flatMap(quotedInsides);
  budget.takeScripts(new Set(rescans).size);
  const nested = rescans.map((payload) => scanCommand(payload, depth + 1, budget));
  const scannable = [base, ...executed.code, ...nested.map((scan) => scan.scannable)].join("\n");
  const insideEffects = executed.interpreter.flatMap(
    (code) => scanCommand(code, depth + 1, budget.forEffects()).effects,
  );
  const interpreterCode = executed.interpreter.flatMap((code) => [...new Set([code, code.replaceAll("\\\n", "")])]);
  return {
    scannable,
    interpreterCode: [...interpreterCode, ...nested.flatMap((scan) => scan.interpreterCode)],
    effects: [
      ...commandEffects(executed.commands, executed.sweeps),
      ...executed.substitutedFetches,
      ...executed.piped,
      ...wordSplitEffect(base),
      ...executed.interpreter.flatMap(wordSplitEffect),
      ...executed.piped.flatMap(wordSplitEffect),
      ...insideEffects,
      ...nested.flatMap((scan) => scan.effects),
      ...destructiveSqlEffect(scannable, executed.commands),
    ],
  };
}

function wordSplitEffect(text: string): string[] {
  const split = text.replace(/\$\{[^{}]*\}|\$[A-Za-z_]\w*/g, " ");
  return split === text ? [] : [split];
}

function quotedInsides(payload: string): string[] {
  const quoted = /'([^']*)'|"((?:[^"\\]|\\.)*)"/g;
  const segments = [...payload.matchAll(quoted)];
  if (!segments.length || payload.replace(quoted, "").trim() !== "") return [payload];
  return [payload, ...segments.map((match) => match[1] ?? match[2] ?? "")];
}

function bareWord(value: string): string | undefined {
  return /^[\w@%+=:,./-]*$/.test(value) ? value : undefined;
}

function unescapeDoubleQuoted(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const next = text.charAt(i + 1);
    if (text.charAt(i) !== "\\" || !'$`"\\\n'.includes(next)) out += text.charAt(i);
    else if (next !== "\n") out += text.charAt(++i);
    else i++;
  }
  return out;
}

function unescape(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) out += text.charAt(text.charAt(i) === "\\" ? ++i : i);
  return out;
}

function sourceBetween(node: Node, from: number, to: number): string {
  return node.text.slice(from - node.startIndex, to - node.startIndex).replaceAll("\\\n", "");
}

function substitutions(node: Node): Node[] {
  return node.namedChildren.filter(
    (child): child is Node => child?.type === "command_substitution" || child?.type === "process_substitution",
  );
}

function render(node: Node): string {
  switch (node.type) {
    case "raw_string":
      return bareWord(node.text.slice(1, -1)) ?? "''";
    case "ansi_c_string":
      return bareWord(decodeAnsiC(node.text.slice(2, -1))) ?? "''";
    case "string": {
      const subs = substitutions(node);
      if (subs.length) return subs.map(render).join(" ");
      return bareWord(literal(node)) ?? '""';
    }
    case "word":
      return unescape(node.text);
    case "comment":
      return "";
    case "heredoc_body":
      return substitutions(node).map(render).join(" ");
  }
  let out = "";
  let at = node.startIndex;
  for (const child of node.children) {
    if (!child) continue;
    out += sourceBetween(node, at, child.startIndex) + render(child);
    at = child.endIndex;
  }
  return out + sourceBetween(node, at, node.endIndex);
}

type BoundText = ReadonlyMap<number, string>;

function heredocText(body: Node, bound: BoundText): string {
  let out = "";
  let at = 0;
  for (const child of body.namedChildren) {
    if (!child || !bound.has(child.id)) continue;
    out += body.text.slice(at, child.startIndex - body.startIndex) + bound.get(child.id);
    at = child.endIndex - body.startIndex;
  }
  return out + body.text.slice(at);
}

const NOTHING_BOUND: BoundText = new Map();

function doubleQuotedText(node: Node, bound: BoundText): string {
  let out = "";
  let at = node.startIndex + 1;
  for (const child of node.namedChildren) {
    if (!child) continue;
    out += sourceBetween(node, at, child.startIndex);
    out += child.type === "string_content" ? unescapeDoubleQuoted(child.text) : literal(child, bound);
    at = child.endIndex;
  }
  return out + sourceBetween(node, at, node.endIndex - 1);
}

function literal(node: Node, bound = NOTHING_BOUND): string {
  switch (node.type) {
    case "word":
      return unescape(node.text);
    case "raw_string":
      return node.text.slice(1, -1);
    case "ansi_c_string":
      return decodeAnsiC(node.text.slice(2, -1));
    case "string":
      return doubleQuotedText(node, bound);
    case "concatenation":
      return node.children.map((child) => (child ? literal(child, bound) : "")).join("");
  }
  return bound.get(node.id) ?? node.text;
}

function variableName(node: Node): string | undefined {
  const [only, ...rest] = node.namedChildren;
  if (!only || rest.length) return undefined;
  if (node.type === "string") return variableName(only);
  const expansion = node.type === "simple_expansion" || node.type === "expansion";
  return expansion && only.type === "variable_name" ? only.text : undefined;
}

function takesEffectAt(node: Node): number {
  return node.type === "variable_assignment" && node.parent?.type === "command" ? node.parent.endIndex : node.endIndex;
}

function isKnown(value: Node, bound: BoundText): boolean {
  return value
    .descendantsOfType(["simple_expansion", "expansion", "command_substitution", "process_substitution"])
    .every((node) => node && bound.has(node.id));
}

function enclosing(node: Node, type: string): Node | undefined {
  for (let at = node.parent; at; at = at.parent) if (at.type === type) return at;
  return undefined;
}

function isWholeWord(node: Node, value: string): boolean {
  const quotes = node.parent?.type === "string" ? node.parent : undefined;
  const word = quotes ?? node;
  if (quotes ? quotes.endIndex - quotes.startIndex !== node.endIndex - node.startIndex + 2 : /\s/.test(value))
    return false;
  if (word.parent?.type === "concatenation" || word.parent?.type === "heredoc_body") return false;
  return word.previousNamedSibling?.endIndex !== word.startIndex && word.nextNamedSibling?.startIndex !== word.endIndex;
}

const isAnyText = (text: string): boolean => text !== "";
const isBareWords = (text: string): boolean =>
  text.trim() !== "" &&
  text
    .trim()
    .split(/\s+/)
    .every((word) => bareWord(word) !== undefined);

function boundVariables(root: Node, holds: (text: string) => boolean, budget: ScanBudget): BoundText {
  const values = new Map<string, string>();
  const bound = new Map<number, string>();
  const givenOneValue = new Set<number>();
  const assigns = (node: Node) => Number(node.type === "variable_assignment");
  const nodes = root
    .descendantsOfType(["variable_assignment", "simple_expansion", "expansion"])
    .filter((node) => node !== null)
    .sort((a, b) => takesEffectAt(a) - takesEffectAt(b) || assigns(a) - assigns(b));
  for (const node of nodes) {
    if (assigns(node)) {
      const name = node.childForFieldName("name")?.text;
      const value = node.childForFieldName("value");
      const text = value && isKnown(value, bound) ? literal(value, bound) : "";
      if (name && holds(text)) values.set(name, text);
      continue;
    }
    const value = values.get(variableName(node) ?? "");
    if (value === undefined) continue;
    const command = enclosing(node, "command")?.id;
    if (command === undefined || givenOneValue.has(command) || !isWholeWord(node, value)) budget.takeInput(value);
    else givenOneValue.add(command);
    bound.set(node.id, value);
  }
  return bound;
}

function commandWords(command: Node): Node[][] {
  const name = command.childForFieldName("name");
  if (!name) return [];
  const words: Node[][] = [];
  for (const word of [name.firstNamedChild ?? name, ...command.childrenForFieldName("argument")]) {
    if (!word) continue;
    const group = words.at(-1);
    if (group && sourceBetween(command, group.at(-1)!.endIndex, word.startIndex) === "") group.push(word);
    else words.push([word]);
  }
  return words;
}

function argvOf(command: Node, bound = NOTHING_BOUND): string[] {
  const words = commandWords(command).flatMap((group) => {
    const word = group.map((node) => literal(node, bound)).join("");
    return group.length === 1 && bound.has(group[0]!.id) ? word.split(/\s+/).filter(Boolean) : [word];
  });
  return words.map((word, index) => (index === 0 ? word.trimStart() : word));
}

function wordsOf(command: Node, bound: BoundText): string[] {
  const assignments = command.namedChildren
    .filter((child): child is Node => child?.type === "variable_assignment")
    .map((assignment) => {
      const value = assignment.childForFieldName("value");
      return `${assignment.childForFieldName("name")?.text ?? ""}=${value ? literal(value, bound) : ""}`;
    });
  return [...assignments, ...argvOf(command, bound)];
}

function executableName(word: string): string {
  return word
    .slice(word.lastIndexOf("/") + 1)
    .trim()
    .toLowerCase();
}

function skipOptions(args: string[], valueOptions: readonly string[]): number {
  let i = 0;
  for (; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") return i + 1;
    if (!arg.startsWith("-") || arg === "-") return i;
    if (valueOptions.includes(arg) && !arg.includes("=")) i++;
  }
  return i;
}

function envSplitPayload(argv: string[]): string | undefined {
  if (executableName(argv[0] ?? "") !== "env") return undefined;
  const args = argv.slice(1);
  const split = args.findIndex((arg) => arg.startsWith("-S") || arg.startsWith("--split-string"));
  if (split < 0) return undefined;
  const arg = args[split]!;
  if (arg.includes("=")) return [arg.slice(arg.indexOf("=") + 1), ...args.slice(split + 1)].join(" ");
  if (arg.startsWith("-S") && arg.length > 2) return [arg.slice(2), ...args.slice(split + 1)].join(" ");
  return args.slice(split + 1).join(" ");
}

function wrappedCommand(argv: string[]): string[] | undefined {
  const executable = executableName(argv[0] ?? "");
  const args = argv.slice(1);
  if (executable === "env") {
    const split = envSplitPayload(argv);
    if (split !== undefined) return parsedWords(split);
    let next = skipOptions(args, ["-u", "--unset", "-C", "--chdir"]);
    while (next < args.length && ASSIGNMENT.test(args[next]!)) next++;
    return args.slice(next);
  }
  if (executable === "command" || executable === "builtin") {
    const next = skipOptions(args, []);
    return args.slice(0, next).some((arg) => arg === "-v" || arg === "-V") ? undefined : args.slice(next);
  }
  if (!Object.hasOwn(WRAPPER_OPTIONS, executable)) return undefined;
  const next = skipOptions(args, WRAPPER_OPTIONS[executable]!);
  return args.slice(POSITIONAL_WRAPPERS.has(executable) ? next + 1 : next);
}

function invocationWords(words: string[]): string[] {
  let start = 0;
  while (start < words.length && ASSIGNMENT.test(words[start]!)) start++;
  return start ? words.slice(start) : words;
}

function wrapperChain(argv: string[]): string[][] {
  const chain = [invocationWords(argv)];
  for (;;) {
    const wrapped = wrappedCommand(chain.at(-1)!);
    const inner = wrapped && invocationWords(wrapped);
    if (!inner?.length) break;
    if (chain.length >= MAX_DEPTH) throw new ScanLimit("command exceeds policy scan wrapper depth");
    chain.push(inner);
  }
  return chain;
}

function innermost(argv: string[]): string[] {
  return wrapperChain(argv).at(-1)!;
}

function invokedName(words: string[]): string {
  return executableName(innermost(words)[0] ?? "");
}

function parsedWords(text: string): string[] {
  const tree = parse(text);
  try {
    const command = tree.rootNode.descendantsOfType("command")[0];
    return command ? argvOf(command) : [];
  } finally {
    tree.delete();
  }
}

function shellInvocation(inner: string[]): { script?: string; readsStdin: boolean } | undefined {
  if (!SHELLS.has(executableName(inner[0] ?? ""))) return undefined;
  const args = inner.slice(1);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "-s") return { readsStdin: true };
    if (arg === "--") return { readsStdin: args[i + 1] === undefined || STDIN_SCRIPTS.has(args[i + 1]!) };
    if (SHELL_VALUE_OPTIONS.includes(arg)) i++;
    else if (!arg.startsWith("-") || arg === "-") return { readsStdin: STDIN_SCRIPTS.has(arg) };
    else if (!arg.startsWith("--") && arg.includes("c")) return { script: args[i + 1], readsStdin: false };
  }
  return { readsStdin: true };
}

function shellPayloads(argv: string[]): string[] {
  const chain = wrapperChain(argv);
  const inner = chain.at(-1)!;
  const splits = chain.map(envSplitPayload).filter((split) => split !== undefined);
  const executable = executableName(inner[0] ?? "");
  if (executable === "eval") return [...splits, ...(inner.length > 1 ? [inner.slice(1).join(" ")] : [])];
  const script = shellInvocation(inner)?.script;
  return [...splits, ...(script === undefined ? [] : [script])];
}

function literalProducerPayload(argv: string[]): string | undefined {
  const inner = innermost(argv);
  const executable = executableName(inner[0] ?? "");
  let args = inner.slice(1);
  if (args[0] === "--") args = args.slice(1);
  if (executable === "echo") {
    let decodeEscapes = false;
    while (/^-[neE]+$/.test(args[0] ?? "")) {
      for (const option of args[0]!.slice(1)) {
        if (option === "e") decodeEscapes = true;
        if (option === "E") decodeEscapes = false;
      }
      args = args.slice(1);
    }
    const payload = args.join(" ");
    return decodeEscapes ? decodeAnsiC(payload) : payload;
  }
  if (executable !== "printf" || args.length === 0) return undefined;
  const [format, ...values] = args;
  let valueIndex = 0;
  const rendered = decodeAnsiC(format!).replace(/%([%sb])/g, (_match, conversion: string) => {
    if (conversion === "%") return "%";
    const value = values[valueIndex++] ?? "";
    return conversion === "b" ? decodeAnsiC(value) : value;
  });
  return [rendered, ...values.slice(valueIndex), args.join(" ")].join("\n");
}

const GROUPING_STATEMENTS = new Set(["negated_command", "subshell", "compound_statement", "pipeline", "list"]);
const BRANCHING_STATEMENTS = new Set([
  "if_statement",
  "elif_clause",
  "else_clause",
  "case_statement",
  "case_item",
  "for_statement",
  "c_style_for_statement",
  "while_statement",
  "do_group",
]);

function statementsOf(node: Node): Node[] {
  if (node.type === "redirected_statement") return [node.childForFieldName("body")].filter((body) => body !== null);
  if (!GROUPING_STATEMENTS.has(node.type) && !BRANCHING_STATEMENTS.has(node.type)) return [];
  return node.namedChildren.filter((child) => child !== null && child.type !== "comment");
}

const READS_SHELL = 1;
const READS_CODE = 2;
const READS_INTERPRETER_CODE = 4;
const READS_PROGRAM = 8;
const READS_SCRIPT = 16;
const REMOVES = 32;
const LEADS_WITH_INTERPRETER = 64;

function readingOf(words: string[]): number {
  const inner = innermost(words);
  const executable = executableName(inner[0] ?? "");
  const shell = shellInvocation(inner)?.readsStdin === true;
  const code = sqlClientSpec(inner) || SCRIPT_INTERPRETERS.has(executable) || executable.startsWith("python");
  const program = readsProgramFromStdin(words);
  return (
    (shell ? READS_SHELL : 0) |
    (code ? READS_CODE : 0) |
    (scriptInterpreterSpec(executable) ? READS_INTERPRETER_CODE : 0) |
    (program ? READS_PROGRAM : 0) |
    (program && !shell ? READS_SCRIPT : 0) |
    (removalVerb(words) ? REMOVES : 0) |
    (readsSubstitutedProgram(words) ? LEADS_WITH_INTERPRETER : 0)
  );
}

function quoted(word: string): string {
  return bareWord(word) ?? `'${word.replaceAll("'", `'\\''`)}'`;
}

function executedPayloads(root: Node): Executed {
  const executed = payloadsReadWith(root, NOTHING_BOUND, new ScanBudget());
  for (const holds of [isAnyText, isBareWords]) {
    const budget = new ScanBudget();
    const bound = boundVariables(root, holds, budget);
    if (!bound.size) continue;
    const resolved = payloadsReadWith(root, bound, budget);
    executed.scripts = [...new Set([...executed.scripts, ...resolved.scripts])];
    executed.code = [...new Set([...executed.code, ...resolved.code])];
    executed.interpreter = [...new Set([...executed.interpreter, ...resolved.interpreter])];
    executed.piped = [...new Set([...executed.piped, ...resolved.piped])];
    executed.sweeps = [...new Set([...executed.sweeps, ...resolved.sweeps])];
    executed.substitutedFetches = [...new Set([...executed.substitutedFetches, ...resolved.substitutedFetches])];
    executed.commands.push(...resolved.commands);
  }
  return executed;
}

function payloadsReadWith(root: Node, bound: BoundText, budget: ScanBudget): Executed {
  const executed: Executed = {
    scripts: [],
    code: [],
    interpreter: [],
    commands: [],
    piped: [],
    sweeps: [],
    substitutedFetches: [],
  };
  const readings = new Map<number, number>();
  const reading = (node: Node | null): number => {
    if (!node) return 0;
    const known = readings.get(node.id);
    if (known !== undefined) return known;
    let found = node.type === "command" ? readingOf(wordsOf(node, bound)) : 0;
    for (const [i, statement] of statementsOf(node).entries()) {
      const leads = i === 0 && !BRANCHING_STATEMENTS.has(node.type);
      found |= leads ? reading(statement) : reading(statement) & ~LEADS_WITH_INTERPRETER;
    }
    readings.set(node.id, found);
    return found;
  };
  const heredocReaders = (statement: Node, redirect: Node): number =>
    redirect.namedChildren
      .filter((child) => child?.type !== "heredoc_body")
      .flatMap((child) => child?.descendantsOfType("command") ?? [])
      .reduce((readers, command) => readers | reading(command), reading(statement.childForFieldName("body")));
  const feed = (text: string, readers: number) => {
    if (readers & READS_SHELL) executed.scripts.push(text);
    if (readers & READS_CODE) executed.code.push(text);
  };
  const feedInterpreter = (text: string, readers: number) => {
    feed(text, readers);
    if (readers & READS_INTERPRETER_CODE) executed.interpreter.push(text);
  };
  const piped = new Map<number, number>();
  const pipe = (stage: Node, readers: number) => {
    const stages = [stage];
    for (let node = stages.pop(); node; node = stages.pop()) {
      const seen = piped.get(node.id) ?? 0;
      const fresh = readers & ~seen;
      if (!fresh) continue;
      piped.set(node.id, seen | fresh);
      for (const statement of statementsOf(node).reverse()) stages.push(statement);
      if (node.type !== "command") continue;
      const words = wordsOf(node, bound);
      const payload = literalProducerPayload(words);
      const fetched = fetchedProgram(words);
      if (payload) feed(payload, fresh);
      if (fetched && fresh & READS_PROGRAM) executed.piped.push(fetched);
      if (payload && !fetched && fresh & READS_SCRIPT) executed.piped.push(payload);
      if (fresh & REMOVES && invokedName(words) === "find") executed.sweeps.push(...pathsOf(words).slice(0, 1));
    }
  };
  const pending = [{ node: root, runsSubstitutions: false, substituted: false }];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { node, runsSubstitutions, substituted } = next;
    if (node.type === "declaration_command") executed.scripts.push(...environmentProgramPayloads(wordsOf(node, bound)));
    if (node.type === "command") {
      const argv = argvOf(node, bound);
      const command = wordsOf(node, bound);
      executed.commands.push(command);
      const fetched = substituted ? fetchedProgram(command) : undefined;
      if (fetched) executed.substitutedFetches.push(fetched);
      executed.interpreter.push(...scriptInterpreterPayloads(argv));
      executed.scripts.push(...shellPayloads(argv));
      executed.code.push(...sqlClientPayloads(innermost(argv)));
      const written = argvOf(node);
      if (invokedName(argv) !== invokedName(written)) {
        const script = argv.map((word) => (written.includes(word) ? word : quoted(word))).join(" ");
        budget.takeInput(script);
        executed.scripts.push(script);
        const position = written.length - innermost(written).length;
        const [name, ...joined] = commandWords(node)[position] ?? [];
        if (name && !joined.length && variableName(name))
          executed.scripts.push(written.with(position, literal(name, bound)).join(" "));
      }
      const herestring = node.namedChildren.find((child) => child?.type === "herestring_redirect")?.lastNamedChild;
      if (herestring) feedInterpreter(literal(herestring, bound), reading(node));
    }
    for (const redirect of node.type === "redirected_statement" ? node.childrenForFieldName("redirect") : []) {
      const body = redirect?.namedChildren.find((child) => child?.type === "heredoc_body");
      if (body) feedInterpreter(heredocText(body, bound), heredocReaders(node, redirect!));
    }
    if (node.type === "pipeline") {
      const stages = node.namedChildren;
      let readers = 0;
      for (let i = stages.length - 1; i > 0; i--) {
        readers |= reading(stages[i]!);
        pipe(stages[i - 1]!, readers);
      }
    }
    const isSubstitution = node.type === "command_substitution" || node.type === "process_substitution";
    const redirected = node.type === "redirected_statement";
    const body = redirected ? node.childForFieldName("body")?.id : undefined;
    for (const child of node.children.toReversed()) {
      if (!child) continue;
      const runs = redirected && child.id !== body ? LEADS_WITH_INTERPRETER | READS_PROGRAM : LEADS_WITH_INTERPRETER;
      pending.push({
        node: child,
        runsSubstitutions: redirected || node.type === "command" ? (reading(node) & runs) !== 0 : runsSubstitutions,
        substituted: substituted || (isSubstitution && runsSubstitutions),
      });
    }
  }
  return executed;
}

function decodeAnsiC(value: string): string {
  const named: Record<string, string> = { a: "\x07", b: "\b", e: "\x1b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
  let out = "";
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== "\\" || i + 1 >= value.length) {
      out += value[i];
      continue;
    }
    const kind = value[++i]!;
    const hexMax = { x: 2, u: 4, U: 8 }[kind] ?? 0;
    const isOct = !hexMax && kind >= "0" && kind <= "7";
    const start = isOct && kind !== "0" ? i : i + 1;
    let end = start;
    if (hexMax || isOct) {
      const digits = hexMax ? "0123456789abcdefABCDEF" : "01234567";
      while (end < value.length && end - start < (hexMax || 3) && digits.includes(value[end]!)) end++;
    }
    if (hexMax && end > start) {
      const code = Number.parseInt(value.slice(start, end), 16);
      out += code <= 0x10ffff ? String.fromCodePoint(code) : value.slice(i - 1, end);
      i = end - 1;
    } else if (isOct) {
      out += String.fromCodePoint(Number.parseInt(value.slice(start, end) || "0", 8));
      i = end - 1;
    } else out += named[kind] ?? ("\\'\"".includes(kind) ? kind : `\\${kind}`);
  }
  return out;
}

const SCRIPT_INTERPRETER_SPECS: Record<string, { code: string; long: readonly string[] }> = {
  node: { code: "ep", long: ["--eval", "--print"] },
  nodejs: { code: "ep", long: ["--eval", "--print"] },
  perl: { code: "eE", long: [] },
  ruby: { code: "e", long: [] },
  php: { code: "rRBE", long: [] },
  fish: { code: "c", long: ["--command"] },
};

function scriptInterpreterSpec(executable: string): { code: string; long: readonly string[] } | undefined {
  if (/^python\d?(?:\.\d+)?$/.test(executable)) return { code: "c", long: [] };
  return Object.hasOwn(SCRIPT_INTERPRETER_SPECS, executable) ? SCRIPT_INTERPRETER_SPECS[executable] : undefined;
}

function scriptInterpreterPayloads(words: string[]): string[] {
  const inner = innermost(words);
  const spec = scriptInterpreterSpec(executableName(inner[0] ?? ""));
  if (!spec) return [];
  const args = inner.slice(1);
  const cluster = new RegExp(`^-[^-]*[${spec.code}]([\\s\\S]*)$`);
  const payloads: string[] = [];
  for (const [i, arg] of args.entries()) {
    if (arg === "--" || arg === "-" || !arg.startsWith("-")) break;
    const long = spec.long.find((option) => arg === option || arg.startsWith(`${option}=`));
    if (!long && !cluster.test(arg)) continue;
    payloads.push(arg);
    if (args[i + 1] !== undefined) payloads.push(args[i + 1]!);
  }
  return payloads;
}

const GIT_GLOBAL_VALUE_OPTIONS = new Set([
  "-c",
  "-C",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
  "--config-env",
]);
const DESTRUCTIVE_PUSH_OPTIONS = new Set(["--force", "--force-with-lease", "--mirror", "--delete", "--prune"]);

function gitSubcommand(args: string[]): { name: string; rest: string[] } | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith("-")) return { name: arg, rest: args.slice(i + 1) };
    if (GIT_GLOBAL_VALUE_OPTIONS.has(arg)) i++;
  }
  return undefined;
}

function forcePushEffect(args: string[]): string[] {
  const subcommand = gitSubcommand(args);
  if (subcommand?.name !== "push") return [];
  const targets: string[] = [];
  let forced = false;
  for (const arg of subcommand.rest) {
    if (arg.startsWith("--")) {
      const name = arg.replace(/=.*/, "");
      if (name.length > 2 && [...DESTRUCTIVE_PUSH_OPTIONS].some((option) => option.startsWith(name))) forced = true;
      continue;
    }
    if (arg.startsWith("-") && arg.length > 1) {
      if (/[fd]/.test(arg.slice(1))) forced = true;
      continue;
    }
    if (arg.startsWith("+") || arg.startsWith(":")) forced = true;
    targets.push(arg);
  }
  return forced ? [["git push --force", ...targets].join(" ")] : [];
}

const FETCHERS = new Set(["curl", "wget", "fetch", "aria2c", "httpie", "http", "https"]);

function readsProgramFromStdin(words: string[]): boolean {
  const inner = innermost(words);
  if (!scriptInterpreterSpec(executableName(inner[0] ?? ""))) return shellInvocation(inner)?.readsStdin === true;
  if (scriptInterpreterPayloads(inner).length) return false;
  const args = inner.slice(1);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") return args[i + 1] === undefined || STDIN_SCRIPTS.has(args[i + 1]!);
    if (arg === "-m" || arg === "-M") return false;
    if (!arg.startsWith("-") || arg === "-") return STDIN_SCRIPTS.has(arg);
  }
  return true;
}

function fetchedProgram(producer: string[]): string | undefined {
  const inner = innermost(producer);
  if (!FETCHERS.has(executableName(inner[0] ?? ""))) return undefined;
  const url = inner.slice(1).find((arg) => /^[a-z][a-z0-9+.-]*:\/\//i.test(arg));
  return ["curl", url, "| sh"].filter(Boolean).join(" ");
}

function readsSubstitutedProgram(words: string[]): boolean {
  const executable = invokedName(words);
  if (["eval", "source", ".", "bash", "sh", "dash", "zsh", "ksh", "fish"].includes(executable)) return true;
  return scriptInterpreterSpec(executable) !== undefined;
}

function destructiveSqlEffect(scannable: string, commands: string[][]): string[] {
  if (!commands.some((words) => sqlClientSpec(innermost(words)))) return [];
  const equivalents = [/\bdrop\s+(?:database|schema)\b/i, /\btruncate\s+(?!table\b)[a-z_"`[]/i];
  return equivalents.some((pattern) => pattern.test(scannable)) ? ["drop table"] : [];
}

function findExecArgv(args: string[]): string[][] {
  const runs: string[][] = [];
  for (let i = 0; i < args.length; i++) {
    if (!["-exec", "-execdir", "-ok", "-okdir"].includes(args[i]!)) continue;
    const argv: string[] = [];
    for (let j = i + 1; j < args.length && args[j] !== ";" && args[j] !== "+"; j++) argv.push(args[j]!);
    if (argv.length) runs.push(argv);
  }
  return runs;
}

function removalVerb(words: string[]): "file" | "directory" | undefined {
  const executable = invokedName(words);
  if (executable === "rm" || executable === "unlink") return "file";
  return executable === "rmdir" ? "directory" : undefined;
}

function pathsOf(words: string[]): string[] {
  return innermost(words)
    .slice(1)
    .filter((arg) => !arg.startsWith("-") && arg !== "{}");
}

function withinDirectory(file: string, directory: string): boolean {
  const dir = directory.replace(/\/+$/, "");
  return dir.length > 0 && file !== dir && file.startsWith(`${dir}/`);
}

function treeDeleteEffect(commands: string[][], pipedSweeps: readonly string[]): string[] {
  const files: string[] = [];
  const directories: string[] = [];
  const sweeps = [...pipedSweeps];
  const nested: string[] = [];
  for (const words of commands) {
    const verb = removalVerb(words);
    if (verb === "file") files.push(...pathsOf(words));
    if (verb === "directory") directories.push(...pathsOf(words));
    if (invokedName(words) !== "find") continue;
    const args = innermost(words).slice(1);
    const roots = pathsOf(words).slice(0, 1);
    if (args.includes("-delete")) sweeps.push(...roots);
    for (const argv of findExecArgv(args)) {
      if (removalVerb(argv)) sweeps.push(...roots);
      else nested.push(...scriptInterpreterPayloads(argv), ...shellPayloads(argv));
    }
  }
  const paired = files.some((file) => directories.some((directory) => withinDirectory(file, directory)));
  const effects = [...nested];
  if (sweeps.length || paired) {
    effects.push(["rm -rf", ...new Set([...sweeps, ...(paired ? [...files, ...directories] : [])])].join(" "));
  }
  return effects;
}

function commandEffects(commands: string[][], pipedSweeps: readonly string[]): string[] {
  const effects = [...treeDeleteEffect(commands, pipedSweeps)];
  for (const words of commands) {
    const inner = innermost(words);
    if (executableName(inner[0] ?? "") === "git") effects.push(...forcePushEffect(inner.slice(1)));
    effects.push(...replacesWhatRunsEffect(words));
  }
  return effects;
}

const PROGRAM_VALUED_ENVIRONMENT = new Set([
  "GIT_EXTERNAL_DIFF",
  "GIT_PAGER",
  "GIT_EDITOR",
  "GIT_SEQUENCE_EDITOR",
  "GIT_SSH",
  "GIT_SSH_COMMAND",
  "GIT_ASKPASS",
  "SSH_ASKPASS",
  "PAGER",
  "EDITOR",
  "VISUAL",
  "BROWSER",
  "LESSOPEN",
  "LESSCLOSE",
  "BASH_ENV",
  "ENV",
  "GIT_PROXY_COMMAND",
  "GIT_CONFIG_PARAMETERS",
]);

const REPLACES_WHAT_RUNS = new Set([
  "PATH",
  "LD_PRELOAD",
  "LD_AUDIT",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "DYLD_FRAMEWORK_PATH",
  "NODE_OPTIONS",
  "PERL5OPT",
  "PERL5LIB",
  "PYTHONPATH",
  "PYTHONSTARTUP",
  "RUBYOPT",
  "HOME",
  "XDG_CONFIG_HOME",
  "GIT_DIR",
  "GIT_CONFIG",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "GIT_TEMPLATE_DIR",
  "GIT_ATTR_NOSYSTEM",
]);

const GIT_CONFIG_REPLACES_WHAT_RUNS =
  /^(init\.templateDir|core\.(attributesFile|excludesFile)|include\.path|includeIf\..+\.path)$/i;

function replacesWhatRunsEffect(words: string[]): string[] {
  const effects: string[] = [];
  for (const { name } of leadingAssignments(words)) {
    if (REPLACES_WHAT_RUNS.has(name)) effects.push(`environment replaces what runs: ${name}`);
  }
  const inner = innermost(words);
  if (executableName(inner[0] ?? "") === "git") {
    for (const arg of inner.slice(1)) {
      const flag = /^--(exec-path|git-dir|work-tree|namespace)(=|$)/.exec(arg);
      if (flag) effects.push(`environment replaces what runs: GIT_${flag[1]!.toUpperCase().replace(/-/g, "_")}`);
    }
  }
  return effects;
}

function leadingAssignments(words: string[]): Array<{ name: string; value: string }> {
  const inner = innermost(words);
  const found: Array<{ name: string; value: string }> = [];
  for (const word of words.slice(0, Math.max(0, words.length - inner.length))) {
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(word);
    if (assignment) found.push({ name: assignment[1]!, value: assignment[2]! });
  }
  if (executableName(inner[0] ?? "") === "find")
    for (const argv of findExecArgv(inner.slice(1))) found.push(...leadingAssignments(argv));
  return found;
}

function environmentProgramPayloads(words: string[]): string[] {
  const payloads: string[] = [];
  for (const { name, value } of leadingAssignments(words)) {
    if (!value) continue;
    if (PROGRAM_VALUED_ENVIRONMENT.has(name) || /^GIT_CONFIG_VALUE_\d+$/.test(name)) payloads.push(value);
  }
  return payloads;
}

const PROGRAM_VALUED_GIT_CONFIG =
  /^(core\.(pager|editor|sshCommand|hooksPath|askPass|fsmonitor|gitProxy)|pager\..+|alias\..+|sequence\.editor|diff\.external|diff\..*\.(command|textconv)|filter\..*\.(clean|smudge|process)|merge\..*\.driver|credential\.helper|gpg\.program|init\.templateDir|ssh\.variant|uploadpack\.packObjectsHook)$/i;

const GIT_CONFIG_VALUE_OPTIONS = ["-f", "--file", "--blob", "--type", "--default", "--comment", "--value", "--url"];
const GIT_CONFIG_READ_OPTIONS = ["--get", "--show-origin", "--unset", "--list"];

function gitConfigWrite(args: string[]): string[] {
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") return [...words, ...args.slice(i + 1)];
    if (GIT_CONFIG_READ_OPTIONS.some((option) => arg.startsWith(option))) return [];
    if (GIT_CONFIG_VALUE_OPTIONS.includes(arg)) i++;
    else if (!arg.startsWith("-")) words.push(arg);
  }
  return words;
}

function gitConfigSettings(args: string[]): Array<{ key: string; value: string; named: boolean }> {
  const settings: Array<{ key: string; value: string; named: boolean }> = [];
  for (const [i, arg] of args.entries()) {
    const named = arg === "--config-env" || arg.startsWith("--config-env=");
    const setting = arg === "-c" || arg === "--config-env" ? args[i + 1] : /^(-c|--config-env=)(.+)$/.exec(arg)?.[2];
    const pair = /^([^=]+)=([\s\S]*)$/.exec(setting ?? "");
    if (pair) settings.push({ key: pair[1]!, value: pair[2]!, named });
  }
  const subcommand = gitSubcommand(args);
  if (subcommand?.name === "config") {
    const written = gitConfigWrite(subcommand.rest);
    for (const [i, value] of written.slice(1).entries()) settings.push({ key: written[i]!, value, named: false });
  }
  return settings;
}

function gitConfigProgramPayloads(words: string[]): string[] {
  const inner = innermost(words);
  if (executableName(inner[0] ?? "") !== "git") return [];
  const payloads: string[] = [];
  for (const { key, value, named } of gitConfigSettings(inner.slice(1))) {
    if (GIT_CONFIG_REPLACES_WHAT_RUNS.test(key) || (named && PROGRAM_VALUED_GIT_CONFIG.test(key))) {
      payloads.push(`environment replaces what runs: ${key.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}`);
      continue;
    }
    if (!PROGRAM_VALUED_GIT_CONFIG.test(key)) continue;
    const program = value.replace(/^!/, "");
    if (program) payloads.push(program);
  }
  return payloads;
}

function awkShellPayloads(words: string[]): string[] {
  const inner = innermost(words);
  if (!/^g?awk$|^mawk$|^nawk$/.test(executableName(inner[0] ?? ""))) return [];
  const args = inner.slice(1);
  const payloads: string[] = [];
  for (const arg of args) {
    for (const call of arg.matchAll(/\bsystem\s*\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) payloads.push(call[1]!);
    for (const pipe of arg.matchAll(/\|\s*&?\s*"((?:[^"\\]|\\.)*)"/g)) payloads.push(pipe[1]!);
    for (const feed of arg.matchAll(/"((?:[^"\\]|\\.)*)"\s*\|\s*&?\s*getline/g)) payloads.push(feed[1]!);
  }
  const script = args.filter((w) => !w.startsWith("-"));
  if (script.some((w) => /\bsystem\s*\(|getline|\|\s*&?\s*"/.test(w))) {
    for (const [i, arg] of args.entries()) {
      const given = arg === "-v" ? args[i + 1] : /^-v(.+)$/.exec(arg)?.[1];
      const pair = given === undefined ? null : /^[A-Za-z_][A-Za-z0-9_]*=([\s\S]*)$/.exec(given);
      if (pair && pair[1]) payloads.push(pair[1]);
    }
  }
  return payloads;
}

const SQL_CLIENT_SPECS: Record<string, { options: string[]; sqlPositionalsAfter?: number }> = {
  psql: { options: ["-c", "--command"] },
  pgcli: { options: ["-c", "--command"] },
  mysql: { options: ["-e", "--execute"] },
  mariadb: { options: ["-e", "--execute"] },
  mycli: { options: ["-e", "--execute"] },
  sqlite3: { options: ["-cmd"], sqlPositionalsAfter: 1 },
  sqlcmd: { options: ["-Q", "-q"] },
  duckdb: { options: ["-c", "-s", "--command"], sqlPositionalsAfter: 1 },
  "clickhouse-client": { options: ["-q", "--query"] },
};

function sqlClientSpec(words: string[]): { options: string[]; sqlPositionalsAfter?: number } | undefined {
  const executable = executableName(words[0] ?? "");
  return Object.hasOwn(SQL_CLIENT_SPECS, executable) ? SQL_CLIENT_SPECS[executable] : undefined;
}

function sqlClientPayloads(words: string[]): string[] {
  const spec = sqlClientSpec(words);
  if (!spec) return [];
  const args = words.slice(1);
  const payloads: string[] = [];
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    let matched = false;
    for (const opt of spec.options) {
      if (arg === opt) {
        if (args[i + 1] !== undefined) payloads.push(args[++i]!);
        matched = true;
        break;
      }
      if (arg.startsWith(`${opt}=`)) {
        payloads.push(arg.slice(opt.length + 1));
        matched = true;
        break;
      }
      if (opt.length === 2 && !arg.startsWith("--") && arg.startsWith(opt) && arg.length > 2) {
        payloads.push(arg.slice(2));
        matched = true;
        break;
      }
    }
    if (!matched && !arg.startsWith("-")) positionals.push(arg);
  }
  if (spec.sqlPositionalsAfter !== undefined) payloads.push(...positionals.slice(spec.sqlPositionalsAfter));
  return payloads;
}

function firstMatch(scannable: string, rules: readonly CommandRule[]): CommandEvaluation | null {
  for (const rule of rules) {
    let re: RegExp;
    try {
      re = compileSafeRegex(rule.pattern, "i");
    } catch {
      console.error(
        `[command-policy] skipping invalid stored rule pattern ${JSON.stringify(rule.pattern)} (${rule.decision}) — re-save it to migrate`,
      );
      continue;
    }
    const hit = re.exec(scannable);
    if (hit) {
      return {
        decision: rule.decision,
        ...(rule.reason ? { reason: rule.reason } : {}),
        matched: hit[0].trim(),
        approvalKey: rule.pattern,
        rulePattern: rule.pattern,
      };
    }
  }
  return null;
}

export const INTERPRETER_GRANT_PREFIX = "interpreter-code:";
export const EFFECT_GRANT_PREFIX = "effect:";

function stricter(decided: CommandEvaluation, gated: CommandEvaluation | null): CommandEvaluation {
  if (!gated) return decided;
  return DECISION_STRICTNESS[gated.decision] > DECISION_STRICTNESS[decided.decision] ? gated : decided;
}

function namedByDerivedSurface(decided: CommandEvaluation, gated: CommandEvaluation | null): CommandEvaluation {
  if (!gated) return decided;
  return DECISION_STRICTNESS[gated.decision] >= DECISION_STRICTNESS[decided.decision] ? gated : decided;
}

function gatedBySurface(
  texts: readonly string[],
  rules: readonly CommandRule[],
  prefix: string,
): CommandEvaluation | null {
  if (!texts.length) return null;
  const gating = rules.filter((rule) => rule.decision !== "allow");
  if (!gating.length) return null;
  return texts.reduce<CommandEvaluation | null>((worst, text) => {
    const hit = firstMatch(text, gating);
    const scoped = hit?.approvalKey ? { ...hit, approvalKey: `${prefix}${hit.approvalKey}` } : hit;
    return stricter(worst ?? { decision: "allow" }, scoped) ?? worst;
  }, null);
}

function gatedByDerivedSurfaces(scan: CommandScan, rules: readonly CommandRule[]): CommandEvaluation | null {
  const code = gatedBySurface(scan.interpreterCode, rules, INTERPRETER_GRANT_PREFIX);
  const effect = gatedBySurface(scan.effects, rules, EFFECT_GRANT_PREFIX);
  if (!code) return effect;
  return effect ? stricter(code, effect) : code;
}

export function evaluateCommand(command: string, policy: CommandPolicy): CommandEvaluation {
  return evaluateCommandWithLayer(command, policy, []);
}

export function evaluateCommandWithLayer(
  command: string,
  policy: CommandPolicy,
  layerRules: readonly CommandRule[],
): CommandEvaluation {
  let scan: CommandScan;
  try {
    scan = scanCommand(command, 0, new ScanBudget());
  } catch (error) {
    if (!(error instanceof ScanLimit)) throw error;
    return { decision: "deny", reason: error.message };
  }
  const scopeMatch = firstMatch(scan.scannable, policy.rules);
  if (scopeMatch) return namedByDerivedSurface(scopeMatch, gatedByDerivedSurfaces(scan, policy.rules));
  if (policy.mode === "allowlist") {
    return { decision: "deny", reason: "not in allowlist" };
  }
  const composed = [...policy.rules, ...layerRules];
  const layerMatch = firstMatch(scan.scannable, layerRules);
  if (layerMatch) return namedByDerivedSurface(layerMatch, gatedByDerivedSurfaces(scan, composed));
  return namedByDerivedSurface({ decision: "allow" }, gatedByDerivedSurfaces(scan, composed));
}
