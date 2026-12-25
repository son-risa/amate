import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { errMessage } from "../../../../src/util/errors.ts";
import { dirname, join, normalize, resolve } from "node:path";
import { bare, propertyNameOf, sourceOf, visit } from "../program.ts";
import { readFromDisk, REPO, tablesIn, tsSources, type Entry } from "./route-tables.ts";
import { inheritedEnv } from "./fixture.ts";

export const RATCHET = join(resolve(import.meta.dirname, ".."), "unaudited-routes.txt");
export const INCOMING = join(resolve(import.meta.dirname, ".."), "unaudited-routes-incoming.txt");
const API = join(REPO, "src/api");
const READS = new Set(["GET", "HEAD"]);

export type Verdict = { entry: Entry; reaches: string | null };
export type Trees = Map<string, ts.SourceFile>;
export type FunctionWithBody = ts.FunctionLikeDeclaration & { body: ts.Node };

function functionIn(node: ts.Node | undefined): FunctionWithBody | undefined {
  if (!node) return undefined;
  if (ts.isExpression(node) && bare(node) !== node) return functionIn(bare(node));
  if (ts.isVariableDeclaration(node)) return functionIn(node.initializer);
  if (ts.isCallExpression(node)) return functionIn(node.arguments[0]);
  const fn =
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node);
  return fn && node.body ? (node as FunctionWithBody) : undefined;
}

function declares(node: ts.Node, name: string): FunctionWithBody | undefined {
  if (ts.isVariableStatement(node))
    return node.declarationList.declarations.map((d) => declares(d, name)).find(Boolean);
  const named = (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name;
  return named && ts.isIdentifier(named) && named.text === name ? functionIn(node) : undefined;
}

function definitionOf(tree: ts.Node, name: string): FunctionWithBody | undefined {
  let found: FunctionWithBody | undefined;
  visit(tree, (node) => (found ??= declares(node, name)));
  return found;
}

function inScope(from: ts.Node, name: string): FunctionWithBody | undefined {
  for (let at = from.parent; at; at = at.parent)
    if (ts.isBlock(at) || ts.isSourceFile(at))
      for (const statement of at.statements) {
        const found = declares(statement, name);
        if (found) return found;
      }
  return undefined;
}

function memberBody(member: ts.ObjectLiteralElementLike): FunctionWithBody | undefined {
  if (ts.isShorthandPropertyAssignment(member)) return inScope(member, member.name.text);
  if (!ts.isPropertyAssignment(member)) return functionIn(member);
  const value = bare(member.initializer);
  return ts.isIdentifier(value) ? inScope(member, value.text) : functionIn(value);
}

function importedFrom(trees: Trees, file: string, name: string): { file: string; name: string } | undefined {
  for (const statement of trees.get(file)!.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const named = statement.importClause?.namedBindings;
    const element = named && ts.isNamedImports(named) ? named.elements.find((e) => e.name.text === name) : undefined;
    const target = normalize(join(dirname(file), statement.moduleSpecifier.text));
    if (element && trees.has(target)) return { file: target, name: element.propertyName?.text ?? name };
  }
  return undefined;
}

export function resolveFunction(
  trees: Trees,
  file: string,
  name: string,
): { file: string; fn: FunctionWithBody } | null {
  const local = definitionOf(trees.get(file)!, name);
  if (local) return { file, fn: local };
  const target = importedFrom(trees, file, name);
  const fn = target ? definitionOf(trees.get(target.file)!, target.name) : undefined;
  return target && fn ? { file: target.file, fn } : null;
}

export function callsIn(body: ts.Node): ts.CallExpression[] {
  const found: ts.CallExpression[] = [];
  visit(body, (node) => ts.isCallExpression(node) && found.push(node));
  return found;
}

export function namedCalls(node: ts.Node, name: string, members: boolean): ts.CallExpression[] {
  return callsIn(node).filter((call) => {
    const called = bare(call.expression);
    if (ts.isIdentifier(called)) return called.text === name;
    return members && ts.isPropertyAccessExpression(called) && called.name.text === name;
  });
}

function calls(body: ts.Node, name: string): boolean {
  return namedCalls(body, name, true).length > 0;
}

function appMethod(app: Trees, name: string): ts.Node | undefined {
  let body: ts.Node | undefined;
  for (const tree of app.values())
    visit(tree, (node) => {
      if (body || !ts.isReturnStatement(node) || !node.expression) return;
      const object = bare(node.expression);
      if (!ts.isObjectLiteralExpression(object)) return;
      const member = object.properties.find((p) => propertyNameOf(p.name) === name);
      body = member && memberBody(member)?.body;
    });
  return body;
}

function appCallee(e: ts.Expression): string | undefined {
  if (!ts.isPropertyAccessExpression(e) || !ts.isPropertyAccessExpression(e.expression)) return undefined;
  const owner = e.expression;
  return owner.name.text === "app" && ts.isIdentifier(owner.expression) && owner.expression.text === "ctx"
    ? e.name.text
    : undefined;
}

function reaches(trees: Trees, file: string, body: ts.Node, app: Trees): string | null {
  if (calls(body, "audit")) return "itself";
  const found = callsIn(body).map((c) => c.expression);
  const callees = new Set(found.filter(ts.isIdentifier).map((e) => e.text));
  for (const callee of [...callees].sort()) {
    const target = resolveFunction(trees, file, callee);
    if (target && calls(target.fn.body, "audit")) return callee;
  }
  const methods = new Set(found.map(appCallee).filter((m) => m !== undefined));
  for (const method of [...methods].sort()) {
    const target = appMethod(app, method);
    if (target && calls(target, "recordAudit")) return `app.${method}`;
  }
  return null;
}

export function treesOf(sources: Map<string, string>): Trees {
  return new Map([...sources].map(([file, text]) => [file, sourceOf(file, text)]));
}

export function appSources(): Map<string, string> {
  return tsSources(API, (name) => name.startsWith("app-"));
}

export function judgeAudit(
  sources: Map<string, string>,
  app: Map<string, string> = new Map(),
): { judged: Verdict[]; predicates: Entry[] } {
  const judged: Verdict[] = [];
  const predicates: Entry[] = [];
  const trees = treesOf(sources);
  const appTrees = treesOf(app);
  for (const [file, text] of sources) {
    for (const table of tablesIn(file, text, readFromDisk)) {
      for (const entry of table.entries) {
        if (entry.form === "match") predicates.push(entry);
        if (entry.form !== "path") continue;
        const method = (entry.label.split(" ")[0] ?? "").replaceAll('"', "");
        if (READS.has(method)) continue;
        const handle = sourceOf(file, entry.handle.trim());
        const named = resolveFunction(trees, file, handlerName(entry.handle));
        const reach =
          (named && reaches(trees, named.file, named.fn.body, appTrees)) ?? reaches(trees, file, handle, appTrees);
        judged.push({ entry, reaches: reach });
      }
    }
  }
  return { judged, predicates };
}

export function handlerName(handle: string): string {
  const text = handle.trim();
  const wrapped = /^[A-Za-z_$][\w$]*\(\s*([A-Za-z_$][\w$]*)\s*\)$/.exec(text);
  if (wrapped) return wrapped[1]!;
  const forwarded = /^(?:async\s+)?\([^)]*\)\s*=>\s*([A-Za-z_$][\w$]*)\s*\(/.exec(text);
  return forwarded ? forwarded[1]! : text.split(/[\s(]/)[0]!;
}

export function lineFor(entry: Entry): string {
  return `${entry.file} ${entry.label} ${handlerName(entry.handle)}`;
}

function listIn(path: string): string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.trim().replace(/\s+/g, " "));
}

export function ratchet(): string[] {
  return listIn(RATCHET);
}

export function incoming(): string[] {
  return listIn(INCOMING);
}

export function incomingBase(): string {
  return /^# base ([0-9a-f]{40})$/m.exec(readFileSync(INCOMING, "utf8"))?.[1] ?? "";
}

export function treeBase(): { base: string } | { why: string } {
  const root = resolve(import.meta.dirname, "..", "..", "..", "..");
  try {
    const base = execFileSync("bash", ["-c", "source deploy/layers/amate/base.sh && resolve_base"], {
      cwd: root,
      env: inheritedEnv(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    return base ? { base } : { why: "resolve_base printed nothing" };
  } catch (error) {
    const stderr = (error as { stderr?: Buffer | string }).stderr;
    return { why: `${errMessage(error)}${stderr ? `: ${String(stderr).trim()}` : ""}` };
  }
}
