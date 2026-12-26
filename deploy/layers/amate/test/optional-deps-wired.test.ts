import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { PROGRAM_ROOT, programOver } from "../program.ts";
import { REPO } from "./route-tables.ts";

const LIST = "deploy/layers/amate/optional-deps-unwired.txt";
const WIRING = "src/wiring.ts";
const WIRINGS = [WIRING, "src/start.ts"];
const WIRED_IN = WIRINGS.join(" and ");
const SITE_FLOOR = 162;
const JUDGED_FLOOR = 745;
const OPAQUE_SITES = 13;
const DEPS_NAME = /(Deps|Options)$/;

type Field = { owner: string; field: string; file: string; line: number; sites: string[]; missedAt: string[] };
type Walk = {
  sites: string[];
  fields: Map<string, Field>;
  opaque: string[];
  outside: Set<string>;
  owners: Set<string>;
};

const keyOf = (f: { file: string; owner: string; field: string }) => `${f.file} ${f.owner} ${f.field}`;

function unwrap(node: ts.Expression): ts.Expression {
  let n = node;
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) n = n.expression;
  return n;
}

function isSpreadPiece(literal: ts.Node): boolean {
  let n = literal.parent;
  let child: ts.Node = literal;
  while (
    ts.isParenthesizedExpression(n) ||
    ts.isAsExpression(n) ||
    ts.isSatisfiesExpression(n) ||
    (ts.isConditionalExpression(n) && n.condition !== child) ||
    (ts.isBinaryExpression(n) &&
      [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(
        n.operatorToken.kind,
      ))
  ) {
    child = n;
    n = n.parent;
  }
  return ts.isSpreadAssignment(n);
}

function isParameterDefault(literal: ts.Node): boolean {
  return ts.isParameter(literal.parent) && literal.parent.initializer === literal;
}

function functionName(fn: ts.Node): string {
  if (ts.isConstructorDeclaration(fn)) return `new ${fn.parent.name?.text ?? "class"}`;
  const named = fn as ts.Node & { name?: ts.Node };
  const own = named.name && (ts.isIdentifier(named.name) || ts.isStringLiteral(named.name)) ? named.name.text : null;
  if (own && (ts.isMethodDeclaration(fn) || ts.isMethodSignature(fn))) {
    const holder = fn.parent as ts.Node & { name?: ts.Identifier };
    return holder.name ? `${holder.name.text}.${own}` : own;
  }
  if (own) return own;
  const p = fn.parent;
  if (
    (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isPropertySignature(p)) &&
    ts.isIdentifier(p.name)
  )
    return p.name.text;
  return `${ts.SyntaxKind[fn.kind]}`;
}

function ownerOf(member: ts.Node): { owner: string; param: boolean; root: string } {
  let n: ts.Node = member.parent;
  if (ts.isInterfaceDeclaration(n)) return { owner: n.name.text, param: false, root: n.name.text };
  while (n.parent && ts.isTypeNode(n.parent) && !ts.isTypeLiteralNode(n.parent)) n = n.parent;
  const p = n.parent;
  if (ts.isTypeAliasDeclaration(p)) return { owner: p.name.text, param: false, root: p.name.text };
  if (ts.isParameter(p)) {
    const fn = p.parent;
    const name = ts.isIdentifier(p.name) ? p.name.text : `#${fn.parameters.indexOf(p)}`;
    return { owner: `${functionName(fn)}(${name})`, param: true, root: functionName(fn) };
  }
  if ((ts.isPropertySignature(p) || ts.isPropertyDeclaration(p)) && ts.isIdentifier(p.name)) {
    const outer = ownerOf(p);
    return { owner: `${outer.owner}.${p.name.text}`, param: outer.param, root: outer.root };
  }
  const file = member.getSourceFile();
  return {
    owner: `${ts.SyntaxKind[p.kind]}@${file.getLineAndCharacterOfPosition(n.getStart()).line + 1}`,
    param: false,
    root: "",
  };
}

const NOT_AN_OBJECT =
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Null |
  ts.TypeFlags.Void |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike;

function objectParts(type: ts.Type): ts.Type[] {
  return (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & NOT_AN_OBJECT));
}

function memberName(checker: ts.TypeChecker, name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) {
    const t = checker.getTypeAtLocation(name.expression);
    return t.isStringLiteral() ? t.value : null;
  }
  return null;
}

function passed(checker: ts.TypeChecker, literal: ts.ObjectLiteralExpression, file: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const member of literal.properties) {
    if (ts.isSpreadAssignment(member)) {
      const bound = ts.isIdentifier(unwrap(member.expression)) ? boundLiteral(checker, member.expression, file) : null;
      if (bound && bound !== literal) {
        const home = bound.getSourceFile();
        for (const name of [...passed(checker, bound, home), ...laterAssignments(checker, bound, home)])
          names.add(name);
        continue;
      }
      for (const part of objectParts(checker.getTypeAtLocation(member.expression)))
        for (const prop of checker.getPropertiesOfType(part))
          if (!(prop.flags & ts.SymbolFlags.Optional)) names.add(prop.name);
      continue;
    }
    const name = member.name && memberName(checker, member.name);
    if (name !== null && name !== undefined) names.add(name);
  }
  return names;
}

function where(node: ts.Node, root: string): string {
  const file = node.getSourceFile();
  return `${relative(root, file.fileName)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
}

function expected(checker: ts.TypeChecker, type: ts.Type, src: string, root: string, walk: Walk) {
  const found = new Map<string, Omit<Field, "sites" | "missedAt">>();
  for (const part of objectParts(type)) {
    const bag = DEPS_NAME.test(part.aliasSymbol?.name ?? part.getSymbol()?.name ?? "");
    for (const prop of checker.getPropertiesOfType(part)) {
      const decl = prop.declarations?.find(
        (d): d is ts.PropertySignature | ts.MethodSignature =>
          (ts.isPropertySignature(d) || ts.isMethodSignature(d)) &&
          d.questionToken !== undefined &&
          d.getSourceFile().fileName.startsWith(src),
      );
      if (!decl) continue;
      const { owner, param, root: base } = ownerOf(decl);
      const file = relative(root, decl.getSourceFile().fileName);
      if (!param && !bag && !DEPS_NAME.test(base)) {
        walk.outside.add(`${file} ${owner}`);
        continue;
      }
      const line = decl.getSourceFile().getLineAndCharacterOfPosition(decl.getStart()).line + 1;
      found.set(prop.name, { owner, field: prop.name, file, line });
    }
  }
  return found;
}

function returnedLiteral(checker: ts.TypeChecker, call: ts.CallExpression): ts.ObjectLiteralExpression | null {
  const named = checker.getSymbolAtLocation(call.expression);
  const fn = (named && named.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(named) : named)?.valueDeclaration;
  if (!fn || !ts.isFunctionDeclaration(fn) || !fn.body) return null;
  const last = fn.body.statements.at(-1);
  if (!last || !ts.isReturnStatement(last) || !last.expression) return null;
  const value = unwrap(last.expression);
  return ts.isObjectLiteralExpression(value) ? value : null;
}

function boundLiteral(
  checker: ts.TypeChecker,
  expr: ts.Expression,
  file: ts.SourceFile,
): ts.ObjectLiteralExpression | null {
  const bare = unwrap(expr);
  if (ts.isObjectLiteralExpression(bare)) return bare;
  if (!ts.isIdentifier(bare)) return null;
  const decl = checker.getSymbolAtLocation(bare)?.valueDeclaration;
  if (!decl || decl.getSourceFile() !== file) return null;
  if (ts.isParameter(decl)) {
    const argument = soleCallerArgument(checker, decl, file);
    return argument ? boundLiteral(checker, argument, file) : null;
  }
  if (!ts.isVariableDeclaration(decl) || !decl.initializer) return null;
  const init = unwrap(decl.initializer);
  if (ts.isObjectLiteralExpression(init)) return init;
  return ts.isCallExpression(init) ? returnedLiteral(checker, init) : null;
}

function soleCallerArgument(
  checker: ts.TypeChecker,
  param: ts.ParameterDeclaration,
  file: ts.SourceFile,
): ts.Expression | null {
  const fn = param.parent;
  if (!ts.isFunctionDeclaration(fn) || !fn.name || param.dotDotDotToken) return null;
  const target = checker.getSymbolAtLocation(fn.name);
  const index = fn.parameters.indexOf(param);
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && checker.getSymbolAtLocation(node.expression) === target) calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  const [only, ...more] = calls;
  return only && !more.length ? (only.arguments[index] ?? null) : null;
}

function isSeen(checker: ts.TypeChecker, expr: ts.Expression, file: ts.SourceFile): boolean {
  const bare = unwrap(expr);
  if (ts.isConditionalExpression(bare))
    return isSeen(checker, bare.whenTrue, file) && isSeen(checker, bare.whenFalse, file);
  if (bare.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(bare) && bare.text === "undefined")) return true;
  return boundLiteral(checker, bare, file) !== null;
}

function laterAssignments(
  checker: ts.TypeChecker,
  literal: ts.ObjectLiteralExpression,
  file: ts.SourceFile,
): Set<string> {
  const names = new Set<string>();
  const decl = literal.parent;
  if (!ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name)) return names;
  const target = checker.getSymbolAtLocation(decl.name);
  const visit = (node: ts.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      ts.isIdentifier(node.left.expression) &&
      checker.getSymbolAtLocation(node.left.expression) === target
    )
      names.add(node.left.name.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

function walkWiring(program: ts.Program, root: string, wiringPaths: string[]): Walk {
  const checker = program.getTypeChecker();
  const src = join(root, "src") + "/";
  const walk: Walk = { sites: [], fields: new Map(), opaque: [], outside: new Set(), owners: new Set() };
  const judge = (literal: ts.ObjectLiteralExpression, context: ts.Type | undefined) => {
    const wanted = context ? expected(checker, context, src, root, walk) : new Map();
    if (!wanted.size) return;
    const site = where(literal, root);
    if (!walk.sites.includes(site)) walk.sites.push(site);
    const home = literal.getSourceFile();
    const given = new Set([...passed(checker, literal, home), ...laterAssignments(checker, literal, home)]);
    for (const [name, f] of wanted) {
      walk.owners.add(`${f.file} ${f.owner}`);
      const key = keyOf(f);
      const entry = walk.fields.get(key) ?? { ...f, sites: [], missedAt: [] };
      if (!entry.sites.includes(site)) entry.sites.push(site);
      if (!given.has(name) && !entry.missedAt.includes(site)) entry.missedAt.push(site);
      walk.fields.set(key, entry);
    }
  };
  const visit = (wiring: ts.SourceFile, node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node) && !isSpreadPiece(node) && !isParameterDefault(node))
      judge(node, checker.getContextualType(node));
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && node.arguments)
      for (const arg of node.arguments) {
        if (ts.isSpreadElement(arg)) continue;
        const context = checker.getContextualType(arg);
        const wanted = context ? expected(checker, context, src, root, walk) : new Map<string, Field>();
        if (!context || !wanted.size) continue;
        const bound = ts.isIdentifier(unwrap(arg)) ? boundLiteral(checker, arg, wiring) : null;
        if (bound) judge(bound, context);
        else if (!isSeen(checker, arg, wiring))
          walk.opaque.push(`${where(arg, root)} ${[...new Set([...wanted.values()].map((f) => f.owner))].join(",")}`);
      }
    ts.forEachChild(node, (child) => visit(wiring, child));
  };
  for (const path of wiringPaths) {
    const wiring = program.getSourceFile(join(root, path));
    assert.ok(wiring, `${path} is not in the program`);
    visit(wiring, wiring);
  }
  return walk;
}

function unwired(walk: Walk): string[] {
  return [...walk.fields.values()]
    .filter((f) => f.missedAt.length > 0)
    .map(keyOf)
    .sort();
}

function realWalk(): Walk {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(REPO, "tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => assert.fail(ts.flattenDiagnosticMessageText(d.messageText, "\n")),
    },
  );
  assert.ok(parsed, "tsconfig.json could not be read");
  return walkWiring(
    ts.createProgram(
      WIRINGS.map((path) => join(REPO, path)),
      parsed.options,
    ),
    REPO,
    WIRINGS,
  );
}

function fixtureWalk(files: Record<string, string>): Walk {
  const program = programOver(Object.keys(files), (path) => files[path], [WIRING], { noLib: true });
  return walkWiring(program, PROGRAM_ROOT, [WIRING]);
}

function listed(): string[] {
  return readFileSync(join(REPO, LIST), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

function declaredDepsOwners(): string[] {
  const owners: string[] = [];
  const scan = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) scan(path);
      else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
        const tree = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
        for (const s of tree.statements) {
          if (!ts.isInterfaceDeclaration(s) && !ts.isTypeAliasDeclaration(s)) continue;
          const body = ts.isInterfaceDeclaration(s) ? s : s.type;
          const members = ts.isInterfaceDeclaration(body) || ts.isTypeLiteralNode(body) ? body.members : [];
          if (DEPS_NAME.test(s.name.text) && members.some((m) => m.questionToken !== undefined))
            owners.push(`${relative(REPO, path)} ${s.name.text}`);
        }
      }
    }
  };
  scan(join(REPO, "src"));
  return owners.sort();
}

const FIXTURE_DEPS = [
  "export interface AuditLog { record(): void }",
  "export interface ThingDeps {",
  "  store: string;",
  "  audit?: AuditLog;",
  "  isMember?: (email: string) => boolean;",
  "  language?: string;",
  "  budget?: number;",
  "  label?: string;",
  "}",
  "export function createThing(deps: ThingDeps): void {}",
  "export function createOther(deps: { audit?: AuditLog; clock?: number }): void {}",
  "export interface RowEvent { note?: string }",
  "export function record(row: RowEvent): void {}",
].join("\n");

test("the walk sees a plain property, a shorthand, a conditional spread, and a spread of a literal; a field nobody passes is red", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    [WIRING]: [
      'import { createThing, createOther, record, type AuditLog } from "./thing.ts";',
      "declare const auditLog: AuditLog;",
      "declare const isMember: (email: string) => boolean;",
      "declare const language: string | undefined;",
      "const extra = { budget: 3 };",
      "createThing({",
      '  store: "s",',
      "  audit: auditLog,",
      "  isMember,",
      "  ...(language ? { language } : {}),",
      "  ...extra,",
      "});",
      "createOther({ clock: 1 });",
      "record({});",
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), ["src/thing.ts ThingDeps label", "src/thing.ts createOther(deps) audit"]);
  assert.deepEqual(
    [...walk.fields.values()]
      .filter((f) => f.missedAt.length === 0)
      .map((f) => `${f.owner} ${f.field}`)
      .sort(),
    ["ThingDeps audit", "ThingDeps budget", "ThingDeps isMember", "ThingDeps language", "createOther(deps) clock"],
  );
  assert.deepEqual([...walk.outside], ["src/thing.ts RowEvent"]);
  assert.equal(walk.sites.length, 2);
});

test("a deps bag counts the optional fields it inherits from a parent whose name is not a bag's", () => {
  const walk = fixtureWalk({
    "src/thing.ts": [
      "export interface Base { clock?: number; trace?: string }",
      "export interface ServerDeps extends Base { store: string }",
      "export function serve(deps: ServerDeps): void {}",
    ].join("\n"),
    [WIRING]: ['import { serve } from "./thing.ts";', 'serve({ store: "s", clock: 1 });'].join("\n"),
  });
  assert.deepEqual(unwired(walk), ["src/thing.ts Base trace"]);
});

test("a spread of a value typed as the deps bag passes only what that type guarantees, so an optional field it carries is not counted as wired", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    [WIRING]: [
      'import { createThing, type ThingDeps } from "./thing.ts";',
      "declare const base: ThingDeps;",
      'createThing({ ...base, label: "x" });',
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), [
    "src/thing.ts ThingDeps audit",
    "src/thing.ts ThingDeps budget",
    "src/thing.ts ThingDeps isMember",
    "src/thing.ts ThingDeps language",
  ]);
});

test("a spread of a value another module's builder returns passes what that builder's returned literal passes", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    "src/build.ts": [
      'import type { ThingDeps } from "./thing.ts";',
      "export function buildThing(): ThingDeps {",
      '  return { store: "s", language: "ja" };',
      "}",
    ].join("\n"),
    [WIRING]: [
      'import { createThing, type AuditLog } from "./thing.ts";',
      'import { buildThing } from "./build.ts";',
      "declare const auditLog: AuditLog;",
      "const built = buildThing();",
      "createThing({ ...built, audit: auditLog });",
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), [
    "src/thing.ts ThingDeps budget",
    "src/thing.ts ThingDeps isMember",
    "src/thing.ts ThingDeps label",
  ]);
});

test("a spread of a parameter passes what the argument at the file's one call passes, and the builder's literal is judged in its own module", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    "src/build.ts": [
      'import type { ThingDeps, AuditLog } from "./thing.ts";',
      "declare const auditLog: AuditLog;",
      'const base: Pick<ThingDeps, "store" | "language" | "budget"> = { store: "s", language: "ja", budget: 1 };',
      "export function buildThing(): ThingDeps {",
      "  return { ...base, audit: auditLog, isMember: () => true };",
      "}",
    ].join("\n"),
    [WIRING]: [
      'import { createThing, type ThingDeps } from "./thing.ts";',
      'import { buildThing } from "./build.ts";',
      "function withLabel(built: ThingDeps) {",
      '  return { ...built, label: "l" };',
      "}",
      "const built = buildThing();",
      "const ready = withLabel(built);",
      "createThing({ ...ready });",
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), ["src/thing.ts ThingDeps label"]);
  assert.deepEqual(walk.fields.get("src/thing.ts ThingDeps label")?.missedAt, ["src/build.ts:5"]);
});

test("a spread of a literal held in a typed const passes what that literal passes, not only what its type guarantees", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    [WIRING]: [
      'import { createThing, type ThingDeps, type AuditLog } from "./thing.ts";',
      "declare const auditLog: AuditLog;",
      'const base: ThingDeps = { store: "s", label: "l" };',
      "base.budget = 2;",
      "createThing({ ...base, audit: auditLog });",
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), [
    "src/thing.ts ThingDeps audit",
    "src/thing.ts ThingDeps isMember",
    "src/thing.ts ThingDeps language",
  ]);
});

test("a field passed at one construction site and missed at another is unwired, and a bag handed over as a variable is an opaque site", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    [WIRING]: [
      'import { createThing, type ThingDeps, type AuditLog } from "./thing.ts";',
      "declare const auditLog: AuditLog;",
      'createThing({ store: "a", audit: auditLog, isMember: () => true, language: "en", budget: 1, label: "l" });',
      'createThing({ store: "b", isMember: () => true, language: "en", budget: 1, label: "l" });',
      "declare const built: ThingDeps;",
      "createThing(built);",
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), ["src/thing.ts ThingDeps audit"]);
  assert.deepEqual(walk.fields.get("src/thing.ts ThingDeps audit")?.missedAt, ["src/wiring.ts:4"]);
  assert.deepEqual(walk.opaque, ["src/wiring.ts:6 ThingDeps"]);
});

test("a literal held in a const is judged where it is handed over, an assignment to its field later counts as passing it, and a parameter default is not a site", () => {
  const walk = fixtureWalk({
    "src/thing.ts": FIXTURE_DEPS,
    [WIRING]: [
      'import { createThing, createOther, type ThingDeps, type AuditLog } from "./thing.ts";',
      "declare const auditLog: AuditLog;",
      'const typed: ThingDeps = { store: "a", isMember: () => true, language: "en", budget: 1 };',
      "typed.audit = auditLog;",
      "createThing(typed);",
      "const loose = { clock: 2 };",
      "createOther(loose);",
      "export function later(opts: { audit?: AuditLog; clock?: number } = {}) {}",
    ].join("\n"),
  });
  assert.deepEqual(unwired(walk), ["src/thing.ts ThingDeps label", "src/thing.ts createOther(deps) audit"]);
  assert.deepEqual(walk.sites, ["src/wiring.ts:3", "src/wiring.ts:6"]);
  assert.deepEqual(walk.opaque, []);
});

test("every optional dependency field src/wiring.ts and src/start.ts construct is passed at every site, or is on the list that can only shrink", (t) => {
  const walk = realWalk();
  const gaps = unwired(walk);
  const list = listed();
  assert.ok(
    walk.sites.length >= SITE_FLOOR,
    `only ${walk.sites.length} construction sites in ${WIRED_IN} were read, down from ${SITE_FLOOR}; deps bags have left the walk's sight. Find what the walk stopped reading before lowering this number`,
  );
  assert.ok(
    walk.fields.size >= JUDGED_FLOOR,
    `only ${walk.fields.size} optional fields were judged, down from ${JUDGED_FLOOR}; a field the walk no longer sees is a field this gate no longer holds`,
  );
  assert.equal(
    walk.opaque.length,
    OPAQUE_SITES,
    `${WIRED_IN} hands a deps bag over as a value it did not build as a literal at ${walk.opaque.length} places, and this gate pins ${OPAQUE_SITES}: ${walk.opaque.join(", ")}. The walk cannot see which fields such a value carries. A new one wants a literal at the call; one that went away lowers this number`,
  );
  const unlisted = gaps.filter((g) => !list.includes(g));
  const stale = list.filter((l) => !gaps.includes(l));
  const why = (key: string) => {
    const f = walk.fields.get(key)!;
    return `${key}  (declared ${f.file}:${f.line}; not passed at ${f.missedAt.join(", ")})`;
  };
  assert.deepEqual(
    unlisted.map(why),
    [],
    `optional dependency fields that ${WIRED_IN} does not pass at every construction site, and that are not on ${LIST}. An optional field the production wiring forgets fails nothing: pass it, or list it if leaving it out is meant`,
  );
  assert.deepEqual(
    stale,
    [],
    `lines on ${LIST} that ${WIRED_IN} now passes everywhere, or that no longer name an optional field; the list only shrinks, and this commit must remove them`,
  );
  t.diagnostic(
    `${walk.owners.size} deps bags, ${walk.fields.size} optional fields, ${walk.fields.size - gaps.length} wired at every site, ${gaps.length} unwired (${list.length} listed), across ${walk.sites.length} construction sites in ${WIRED_IN}`,
  );
  const unconstructed = declaredDepsOwners().filter((o) => !walk.owners.has(o));
  t.diagnostic(
    `${unconstructed.length} bags named *Deps or *Options with an optional field are never built as a literal in ${WIRED_IN}, so this gate does not judge them: ${unconstructed.join(", ")}`,
  );
  t.diagnostic(`${walk.outside.size} other types with optional fields are built in ${WIRED_IN} and left out by name`);
});

test("the list holds no duplicates and no line the gate cannot read", () => {
  const lines = listed();
  assert.equal(new Set(lines).size, lines.length, "duplicate lines on the list");
  for (const line of lines) assert.match(line, /^src\/\S+\.ts \S+ \S+$/, `unreadable line: ${line}`);
});
