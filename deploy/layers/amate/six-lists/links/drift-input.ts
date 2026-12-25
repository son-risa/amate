import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { loadLedger } from "../../requirements.ts";
import { promiseFrom } from "./build.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..", "..", "..");
const OUT = join(REPO, ".generated", "drift-input");
const [replacedFile, replacement] = process.argv.slice(2);

type Origin = "upstream" | "amate";
type Listing = { listed: Set<string>; ignored: Set<string>; unbound: Record<Origin, Set<string>> };
type Titles = { all: Set<string>; skipped: Set<string>; groups: Set<string>; literals: Set<string>; computed: boolean };

const json = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const sourceOf = (file: string) => readFileSync(file === replacedFile ? replacement! : join(REPO, file), "utf8");
const write = (name: string, value: unknown) => writeFileSync(join(OUT, name), `${JSON.stringify(value, null, 1)}\n`);

const literal = (node: ts.Node): string | undefined => {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = literal(node.left);
    const right = literal(node.right);
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (ts.isTemplateExpression(node))
    return node.head.text + node.templateSpans.map((span) => `\${…}${span.literal.text}`).join("");
  return undefined;
};

const DECLARES = new Set(["test", "it", "companyTest", "hostReturnTest", "pgTest"]);
const SKIPS = new Set(["skip", "todo"]);

function skippedByOption(call: ts.CallExpression): boolean {
  return call.arguments.some(
    (a) =>
      ts.isObjectLiteralExpression(a) &&
      a.properties.some(
        (p) =>
          ts.isPropertyAssignment(p) &&
          SKIPS.has(p.name.getText()) &&
          (p.initializer.kind === ts.SyntaxKind.TrueKeyword || ts.isStringLiteralLike(p.initializer)),
      ),
  );
}

function titlesOf(file: string, code: string): Titles {
  const out: Titles = { all: new Set(), skipped: new Set(), groups: new Set(), literals: new Set(), computed: false };
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    const text = literal(node);
    if (text !== undefined) out.literals.add(text);
    if (ts.isCallExpression(node) && node.arguments[0] !== undefined) {
      const callee = node.expression;
      const access = ts.isPropertyAccessExpression(callee) ? callee : undefined;
      const modifier = access?.name.text ?? "";
      const base = (access && (SKIPS.has(modifier) || modifier === "only") ? access.expression : callee)
        .getText()
        .replace(/^t\./, "");
      const title = literal(node.arguments[0]);
      if (base === "describe" && title !== undefined) out.groups.add(title);
      if (DECLARES.has(base) && title === undefined) out.computed = true;
      if (DECLARES.has(base) && title !== undefined) {
        out.all.add(title);
        if (SKIPS.has(modifier) || skippedByOption(node)) out.skipped.add(title);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

const ledger = loadLedger();
const runnerNames = new Set(
  json<Array<{ name: string }>>(join(REPO, ".vicara/ledger/runners.json")).map((r) => r.name),
);
const git = (...args: string[]) =>
  execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const lines = (text: string) => text.split("\n").filter(Boolean);
const tracked = lines(git("ls-files"));
const upstreamBase = execFileSync("bash", ["-c", ". deploy/layers/amate/base.sh && resolve_base"], {
  cwd: REPO,
  encoding: "utf8",
}).trim();
const upstreamFiles = new Set(lines(git("ls-tree", "-r", "--name-only", upstreamBase)));
const changedFiles = new Set(lines(git("diff", "--no-renames", "--name-only", upstreamBase)));
const upstreamTitles = new Map<string, Set<string>>();
function originOf(file: string, title?: string): Origin {
  if (!upstreamFiles.has(file)) return "amate";
  if (title === undefined || (file !== replacedFile && !changedFiles.has(file))) return "upstream";
  const known = upstreamTitles.get(file) ?? titlesOf(file, git("show", `${upstreamBase}:${file}`)).all;
  upstreamTitles.set(file, known);
  return known.has(title) ? "upstream" : "amate";
}
const isScript = (file: string) => file.endsWith(".sh");
const listingKind = (file: string) => (isScript(file) ? "shell" : "node");
const isTestFile = (file: string) => /(\.test\.(ts|tsx|mjs|js)|\/tests\/test_[^/]+\.sh)$/.test(file);

const byFile = new Map<string, Array<{ testId: string; name?: string; built_at_runtime?: true }>>();
for (const [testId, t] of Object.entries(ledger.tests))
  byFile.set(t.file, [...(byFile.get(t.file) ?? []), { testId, ...t }]);

const emptyListing = (): Listing => ({
  listed: new Set(),
  ignored: new Set(),
  unbound: { upstream: new Set(), amate: new Set() },
});
const listings: Record<string, Listing> = { node: emptyListing(), shell: emptyListing() };
const unverified: string[] = [];
const matched = { exact: 0, part: 0, several: 0, group: 0, computed: 0 };

for (const file of new Set([...tracked.filter(isTestFile), ...byFile.keys()])) {
  if (!existsSync(join(REPO, file))) continue;
  const { listed, ignored, unbound } = listings[listingKind(file)]!;
  const tests = byFile.get(file) ?? [];
  const whole = tests.some((t) => t.name === undefined);
  if (whole) listed.add(file);
  const titles = isScript(file) ? undefined : titlesOf(file, sourceOf(file));
  const text = isScript(file) ? sourceOf(file) : "";
  const bound = new Set<string>();
  for (const t of tests) {
    if (t.name === undefined) continue;
    const { testId } = t;
    const id = `${file}::${t.name}`;
    const exact = titles?.all.has(t.name) ?? false;
    const holders = exact ? [t.name] : [...(titles?.all ?? [])].filter((title) => title.includes(t.name!));
    for (const h of holders) bound.add(h);
    if (t.built_at_runtime) unverified.push(testId);
    else if (!titles) {
      if (!text.includes(t.name)) continue;
    } else if (exact) matched.exact++;
    else if (holders.length) matched[holders.length > 1 ? "several" : "part"]++;
    else if (titles.groups.has(t.name)) matched.group++;
    else if (titles.computed && [...titles.literals].some((l) => l.includes(t.name!))) matched.computed++;
    else continue;
    listed.add(id);
    if (holders.length && holders.every((h) => titles!.skipped.has(h))) ignored.add(id);
  }
  if (whole) continue;
  if (!tests.length && !titles?.all.size) {
    listed.add(file);
    unbound[originOf(file)].add(file);
  }
  if (!titles) continue;
  for (const title of titles.all) {
    if (bound.has(title)) continue;
    const id = `${file}::${title.replaceAll("\n", " ")}`;
    listed.add(id);
    if (titles.skipped.has(title)) ignored.add(id);
    else unbound[originOf(file, title)].add(id);
  }
}

const from = new Map(promiseFrom(ledger.promises).PRM.map((p) => [p.id, p.from]));
const promises = Object.fromEntries(
  Object.entries(ledger.promises).map(([id, p]) => [id, { state: p.state, detail: id, from: from.get(id) ?? [] }]),
);
const tests = Object.fromEntries(
  Object.entries(ledger.tests).map(([id, t]) => [
    id,
    {
      name: t.name === undefined ? t.file : `${t.file}::${t.name}`,
      runner: t.runner === undefined || runnerNames.has(t.runner) ? listingKind(t.file) : t.runner,
      promises: t.promises,
    },
  ]),
);

mkdirSync(OUT, { recursive: true });
write("promises.json", promises);
write("tests.json", tests);
write("mutations.json", ledger.mutations);
write("runners.json", Object.fromEntries(Object.keys(listings).map((k) => [k, {}])));
write("target.json", {});
const excused = json<{ tests: Record<string, string> }>(join(HERE, "unbound.json"));
for (const [name, reason] of Object.entries(excused.tests))
  if (typeof reason !== "string" || !reason.trim()) throw new Error(`unbound.json gives no reason for ${name}`);
write("unbound.json", excused);
for (const [kind, { listed, ignored, unbound }] of Object.entries(listings)) {
  for (const [origin, names] of Object.entries(unbound))
    writeFileSync(join(OUT, `unbound-${origin}-${kind}.txt`), [...names].map((n) => `${n}\n`).join(""));
  writeFileSync(join(OUT, `listed-${kind}.txt`), [...listed].map((n) => `${n}\n`).join(""));
  writeFileSync(join(OUT, `ignored-${kind}.txt`), [...ignored].map((n) => `${n}\n`).join(""));
}
console.log(
  [
    `promises ${Object.keys(promises).length}, tests ${Object.keys(tests).length}, mutations ${ledger.mutations.length}`,
    `TypeScript names matched ${JSON.stringify(matched)}, taken on trust (built_at_runtime) ${unverified.length}: ${unverified.join(", ")}`,
    "limit: (f) compares data derived from one ledger, so it shows only a stale prm-from.json or a stray number",
    "limit: for shell tests (b) only finds the name somewhere in the file",
    "limit: describe.skip, a skip option that is not a literal, and t.skip() in a test's body are not seen",
    "limit: a title that is only a variable is not seen, unless the file holds no other title",
  ].join("\n"),
);
