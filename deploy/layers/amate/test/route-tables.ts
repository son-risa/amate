import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import {
  bare,
  declaredValue,
  mappedNames,
  MODULES,
  programOver,
  propertyNameOf,
  returnsOf,
  routeMapped,
  sourceIn,
  sourceOf,
  stringOf,
  stringsOf,
  templateFilled,
  visit,
} from "../program.ts";

export const REPO = resolve(import.meta.dirname, "../../../..");
export const ROUTES = join(REPO, "src/api/routes");

export type ReadFile = (repoPath: string) => string | undefined;

export const readFromDisk: ReadFile = (repoPath) => {
  const path = join(REPO, repoPath);
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
};
const DECLARATION =
  /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*:\s*(?:ReadonlyArray<Route(?:<[^>]*>)?>|(?:readonly\s+)?Route(?:<[^>]*>)?\[\])\s*=\s*/g;

export type Entry = {
  file: string;
  table: string;
  form: "path" | "match" | "spread" | "derived" | "unknown";
  keys: string[];
  auth: string | null;
  handle: string;
  label: string;
  predicate?: string;
};

export type Report = {
  tables: number;
  entries: Entry[];
  missingAuth: Entry[];
  spreadsOfUnknownTables: Entry[];
  derivedFromUnknownTables: Entry[];
};

export function skipQuoted(text: string, i: number): number {
  const quote = text[i];
  let j = i + 1;
  while (j < text.length && text[j] !== quote) {
    if (quote === "`" && text.startsWith("${", j)) j = closingBracket(text, j + 1) + 1;
    else j += text[j] === "\\" ? 2 : 1;
  }
  return j + 1;
}

export function skipComment(text: string, i: number): number {
  if (text.startsWith("//", i)) {
    const end = text.indexOf("\n", i);
    return end === -1 ? text.length : end + 1;
  }
  if (text.startsWith("/*", i)) {
    const end = text.indexOf("*/", i + 2);
    return end === -1 ? text.length : end + 2;
  }
  return i;
}

export function closingBracket(text: string, open: number): number {
  const pairs: Record<string, string> = { "[": "]", "{": "}", "(": ")" };
  const stack: string[] = [pairs[text[open]!]!];
  let i = open + 1;
  while (i < text.length && stack.length) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") i = skipQuoted(text, i);
    else if ((text.startsWith("//", i) && text[i - 1] !== "\\") || text.startsWith("/*", i)) i = skipComment(text, i);
    else {
      if (c in pairs) stack.push(pairs[c]!);
      else if (c === stack[stack.length - 1]) stack.pop();
      i += 1;
    }
  }
  assert.ok(!stack.length, `unbalanced brackets after offset ${open}`);
  return i - 1;
}

export function topLevelPieces(body: string, splitOn: string): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let piece = "";
  let i = 0;
  while (i < body.length) {
    const c = body[i]!;
    if (c === '"' || c === "'" || c === "`") {
      const end = skipQuoted(body, i);
      piece += body.slice(i, end);
      i = end;
    } else if (body.startsWith("//", i) || body.startsWith("/*", i)) i = skipComment(body, i);
    else {
      if ("[{(".includes(c)) depth += 1;
      else if ("]})".includes(c)) depth -= 1;
      if (c === splitOn && depth === 0) {
        pieces.push(piece);
        piece = "";
      } else piece += c;
      i += 1;
    }
  }
  pieces.push(piece);
  return pieces.map((p) => p.trim()).filter(Boolean);
}

export function ownKeys(object: string): Map<string, string> {
  const inner = object.slice(1, closingBracket(object, 0));
  const keys = new Map<string, string>();
  for (const field of topLevelPieces(inner, ",")) {
    if (field.startsWith("...{")) {
      for (const [key, value] of ownKeys(field.slice(3))) keys.set(key, value);
      continue;
    }
    const m = /^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]*)$/.exec(field);
    if (m) keys.set(m[1]!, m[2]!.trim());
  }
  return keys;
}

function headCall(text: string): number | undefined {
  const statement = sourceOf("call.ts", text).statements[0];
  let node: ts.Node | undefined = statement && ts.isExpressionStatement(statement) ? statement.expression : undefined;
  while (node && !(ts.isCallExpression(node) && ts.isIdentifier(node.expression)))
    node = ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) ? node.expression : undefined;
  return node && ts.isCallExpression(node) ? node.arguments.pos - 1 : undefined;
}

const isWrapped = (text: string): boolean => text.startsWith("...") && headCall(text.slice(3).trim()) !== undefined;

export function inlineEntries(text: string): string[] | null {
  if (isWrapped(text)) return wrappedEntries(text.slice(3).trim());
  const arrow = /=>\s*\[|\breturn\s*\[/.exec(text);
  if (arrow) {
    const open = arrow.index + arrow[0].length - 1;
    return topLevelPieces(text.slice(open + 1, closingBracket(text, open)), ",");
  }
  return null;
}

function mappedBrowser(tail: string): string | undefined {
  if (!tail) return undefined;
  const statement = sourceOf("tail.ts", `routes${tail}`).statements[0];
  const expression = statement && ts.isExpressionStatement(statement) ? statement.expression : undefined;
  const unread = (): Error => new Error(`unread route map after a wrapped table: ${tail.slice(0, 60)}`);
  return expression && routeMapped(expression, unread)?.browser?.getText();
}

function withBrowser(entry: string, browser: string): string {
  assert.ok(entry.startsWith("{"), `a route map sets browser on ${entry.slice(0, 40)}, which is not an object`);
  return `${entry.slice(0, closingBracket(entry, 0))}, browser: ${browser} }`;
}

export function wrappedEntries(text: string): string[] | null {
  const paren = headCall(text);
  if (paren === undefined) return null;
  const browser = mappedBrowser(text.slice(closingBracket(text, paren) + 1).trim());
  const entries = calledEntries(text, paren);
  return browser && entries ? entries.map((entry) => withBrowser(entry, browser)) : entries;
}

function calledEntries(text: string, paren: number): string[] | null {
  const list = topLevelPieces(text.slice(paren + 1, closingBracket(text, paren)), ",").at(-1);
  if (list && headCall(list) !== undefined) return wrappedEntries(list);
  if (!list?.startsWith("[")) return null;
  return topLevelPieces(list.slice(1, closingBracket(list, 0)), ",").flatMap(
    (piece) => (isWrapped(piece) && wrappedEntries(piece.slice(3).trim())) || [piece],
  );
}

export function entryOf(file: string, table: string, text: string): Entry {
  if (text.startsWith("...")) {
    return { file, table, form: "spread", keys: [], auth: null, handle: "", label: text.slice(3).trim() };
  }
  if (!text.startsWith("{"))
    return { file, table, form: "unknown", keys: [], auth: null, handle: "", label: text.slice(0, 40) };
  const keys = ownKeys(text);
  let form: Entry["form"] = "unknown";
  if (keys.has("path")) form = "path";
  else if (keys.has("match")) form = "match";
  const label =
    form === "path"
      ? `${keys.get("method")} ${keys.get("path")}`.replace(/"/g, "")
      : `match ${(keys.get("handle") ?? "").split(/[\s(]/)[0]}`;
  return {
    file,
    table,
    form,
    keys: [...keys.keys()],
    auth: keys.get("auth") ?? null,
    handle: keys.get("handle") ?? "",
    label,
    ...(form === "match" ? { predicate: keys.get("match") ?? "" } : {}),
  };
}

type Callback = ts.ArrowFunction | ts.FunctionExpression;

function fanOf(spread: ts.Expression): { list: ts.Expression; callback: Callback } | undefined {
  if (!ts.isCallExpression(spread) || !ts.isPropertyAccessExpression(spread.expression)) return undefined;
  const callback = spread.arguments.length === 1 ? spread.arguments[0] : undefined;
  if (!["flatMap", "map"].includes(spread.expression.name.text) || !callback) return undefined;
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return undefined;
  return { list: spread.expression.expression, callback };
}

function returnedEntries(callback: Callback): readonly ts.ObjectLiteralExpression[] | undefined {
  const returns = ts.isBlock(callback.body) ? returnsOf(callback.body).map((r) => r.expression) : [callback.body];
  const list = returns.length === 1 && returns[0] ? bare(returns[0]) : undefined;
  const flat =
    callback.parent &&
    ts.isCallExpression(callback.parent) &&
    ts.isPropertyAccessExpression(callback.parent.expression) &&
    callback.parent.expression.name.text === "flatMap";
  if (list && !flat) return ts.isObjectLiteralExpression(list) ? [list] : undefined;
  if (!list || !ts.isArrayLiteralExpression(list) || !list.elements.every(ts.isObjectLiteralExpression))
    return undefined;
  return list.elements;
}

function slotLiteral(name: ts.Expression, value: ts.Expression, slot: string): string | undefined {
  return ts.isIdentifier(name) && name.text === slot && ts.isStringLiteral(value) ? value.text : undefined;
}

function slotFlags(callback: Callback, slot: string): Map<string, string> {
  const flags = new Map<string, string>();
  if (!ts.isBlock(callback.body)) return flags;
  for (const statement of callback.body.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const test = declaration.initializer && bare(declaration.initializer);
      if (!ts.isIdentifier(declaration.name) || !test || !ts.isBinaryExpression(test)) continue;
      if (test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) continue;
      const [left, right] = [bare(test.left), bare(test.right)];
      const literal = slotLiteral(left, right, slot) ?? slotLiteral(right, left, slot);
      if (literal !== undefined) flags.set(declaration.name.text, literal);
    }
  }
  return flags;
}

function filled(entry: ts.Expression, slot: string, name: string, flags: Map<string, string>): string | undefined {
  const edits: { node: ts.Node; text: string }[] = [];
  let uses = 0;
  let holeSpans = 0;
  visit(entry, (node) => {
    if (ts.isIdentifier(node) && node.text === slot) {
      const parent = node.parent;
      if (ts.isPropertyAssignment(parent) && parent.name === node) return;
      if (ts.isPropertyAccessExpression(parent) && parent.name === node) return;
      uses += 1;
      if (ts.isCallExpression(parent) && parent.arguments.includes(node)) {
        holeSpans += 1;
        edits.push({ node, text: JSON.stringify(name) });
      }
    }
    if (
      ts.isTemplateExpression(node) &&
      node.templateSpans.every((s) => ts.isIdentifier(s.expression) && s.expression.text === slot)
    ) {
      holeSpans += node.templateSpans.length;
      edits.push({ node, text: JSON.stringify(templateFilled(node, () => [name])[0]!) });
    }
    if (ts.isConditionalExpression(node)) {
      const test = bare(node.condition);
      const literal = ts.isIdentifier(test) ? flags.get(test.text) : undefined;
      if (literal !== undefined)
        edits.push({ node, text: (literal === name ? node.whenTrue : node.whenFalse).getText() });
    }
  });
  if (uses !== holeSpans) return undefined;
  edits.sort((a, b) => b.node.getStart() - a.node.getStart());
  if (edits.some((e, i) => i > 0 && e.node.end > edits[i - 1]!.node.getStart())) return undefined;
  const start = entry.getStart();
  let text = entry.getText();
  for (const { node, text: replacement } of edits)
    text = text.slice(0, node.getStart() - start) + replacement + text.slice(node.end - start);
  return text;
}

function fannedRoutes(spread: ts.Expression): string[] | undefined {
  const fan = fanOf(spread);
  const mapped = fan && mappedNames(fan.callback);
  const entries = fan && returnedEntries(fan.callback);
  if (!mapped || !entries) return undefined;
  const flags = slotFlags(fan!.callback, mapped.slot);
  const routes = mapped.names.flatMap((name) => entries.map((entry) => filled(entry, mapped.slot, name, flags)));
  return routes.every((r) => r !== undefined) ? (routes as string[]) : undefined;
}

function fannedOut(piece: string, inline: string[]): string[] {
  if (isWrapped(piece)) return inline;
  const statement = sourceOf("piece.ts", `[${piece}]`).statements[0];
  const element =
    statement && ts.isExpressionStatement(statement) && ts.isArrayLiteralExpression(statement.expression)
      ? statement.expression.elements[0]
      : undefined;
  const spread = element && ts.isSpreadElement(element) ? element.expression : undefined;
  return (spread && fannedRoutes(spread)) ?? [piece];
}

function importTargets(file: string, text: string, read: ReadFile): string[] {
  const host = { fileExists: (path: string) => read(path) !== undefined, readFile: read };
  return sourceOf(file, text)
    .statements.filter(ts.isImportDeclaration)
    .flatMap((statement) => {
      const specifier = ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : "";
      const resolved = specifier.startsWith(".")
        ? ts.resolveModuleName(specifier, file, MODULES, host).resolvedModule
        : undefined;
      return resolved ? [resolved.resolvedFileName] : [];
    });
}

function fileConstantOf(checker: ts.TypeChecker, node: ts.Identifier): ts.Expression | undefined {
  const value = declaredValue(checker, node);
  if (!value || !ts.isSourceFile(value.parent.parent.parent.parent)) return undefined;
  const frozen =
    !ts.isArrayLiteralExpression(bare(value)) || (ts.isAsExpression(value) && ts.isConstTypeReference(value.type));
  return frozen ? bare(value) : undefined;
}

function builtEntry(checker: ts.TypeChecker, call: ts.CallExpression): string | undefined {
  if (!ts.isIdentifier(call.expression)) return undefined;
  const factory = fileConstantOf(checker, call.expression);
  if (!factory || !ts.isArrowFunction(factory) || !ts.isParenthesizedExpression(factory.body)) return undefined;
  const object = bare(factory.body.expression);
  if (!ts.isObjectLiteralExpression(object)) return undefined;
  const params = factory.parameters.map((param) => (ts.isIdentifier(param.name) ? param.name.text : ""));
  if (params.includes("") || call.arguments.length !== params.length) return undefined;
  const argument = new Map(params.map((name, i) => [name, call.arguments[i]!.getText()]));
  const fields = object.properties.map((property) => {
    if (ts.isShorthandPropertyAssignment(property) && argument.has(property.name.text))
      return `${property.name.text}: ${argument.get(property.name.text)}`;
    if (
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.initializer) &&
      argument.has(property.initializer.text)
    )
      return `${property.name.getText()}: ${argument.get(property.initializer.text)}`;
    return property.getText();
  });
  return `{ ${fields.join(", ")} }`;
}

function mappedConstants(checker: ts.TypeChecker, call: ts.CallExpression): string | undefined {
  const fan = fanOf(call);
  const list = fan && bare(fan.list);
  const slot = fan?.callback.parameters[0]?.name;
  const [entry] = (fan && returnedEntries(fan.callback)) ?? [];
  if (!list || !ts.isArrayLiteralExpression(list) || !entry || !slot || !ts.isIdentifier(slot)) return undefined;
  const opened = entry.properties.find(
    (p) => ts.isSpreadAssignment(p) && ts.isIdentifier(p.expression) && p.expression.text === slot.text,
  );
  const constants = list.elements.map((e) => (ts.isIdentifier(e) ? fileConstantOf(checker, e) : undefined));
  if (!opened || !constants.every((c) => c && ts.isObjectLiteralExpression(c))) return undefined;
  const fields = (object: ts.ObjectLiteralExpression) => object.properties.map((p) => p.getText()).join(", ");
  const whole = constants.map((c) => [
    fields(c as ts.ObjectLiteralExpression),
    ...entry.properties.filter((p) => p !== opened).map((p) => p.getText()),
  ]);
  return `[${whole.map((parts) => `{ ${parts.join(", ")} }`).join(", ")}]`;
}

function withConstants(file: string, text: string, read: ReadFile): string {
  const repoFile = file.startsWith("src/") ? file : join("src/api/routes", file);
  const program = programOver(
    [repoFile, ...importTargets(repoFile, text, read)],
    (path) => (path === repoFile ? text : read(path)),
    [repoFile],
    { noLib: true },
  );
  const checker = program.getTypeChecker();
  const source = sourceIn(program, repoFile);
  const stringNamed = (node: ts.Expression): string | undefined => {
    const value = ts.isIdentifier(node) ? fileConstantOf(checker, node) : undefined;
    return value ? stringOf(value) : undefined;
  };
  const edits: { start: number; end: number; text: string }[] = [];
  const built: { start: number; end: number; text: string }[] = [];
  visit(source, (node) => {
    if (ts.isCallExpression(node)) {
      const entry = builtEntry(checker, node) ?? mappedConstants(checker, node);
      if (entry !== undefined) built.push({ start: node.getStart(), end: node.end, text: entry });
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const spans = node.templateSpans.map((span) => stringNamed(span.expression));
      if (spans.every((v) => v !== undefined))
        edits.push({
          start: node.getStart(),
          end: node.end,
          text: JSON.stringify(templateFilled(node, (hole) => [stringNamed(hole)!])[0]),
        });
      else
        node.templateSpans.forEach((span, i) => {
          const opened = i === 0 ? node.head : node.templateSpans[i - 1]!.literal;
          if (spans[i] !== undefined)
            edits.push({ start: opened.end - 2, end: span.literal.getStart() + 1, text: spans[i]! });
        });
      return;
    }
    if (!ts.isIdentifier(node) || ts.isTemplateSpan(node.parent)) return;
    const value = fileConstantOf(checker, node);
    const parent = node.parent;
    if (!value || value.getSourceFile() !== source || (ts.isVariableDeclaration(parent) && parent.name === node))
      return;
    if (ts.isPropertyAssignment(parent) && parent.name === node) return;
    const authValue =
      ts.isPropertyAssignment(parent) && parent.initializer === node && propertyNameOf(parent.name) === "auth";
    if ((authValue && ts.isObjectLiteralExpression(value)) || stringsOf(value))
      edits.push({ start: node.getStart(), end: node.end, text: value.getText() });
  });
  const outside = edits.filter((edit) => !built.some((call) => call.start <= edit.start && edit.end <= call.end));
  const all = [...outside, ...built].sort((a, b) => b.start - a.start);
  let out = text;
  let floor = Infinity;
  for (const edit of all) {
    if (edit.end > floor) continue;
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
    floor = edit.start;
  }
  return out;
}

export function tablesIn(file: string, raw: string, read: ReadFile): { name: string; entries: Entry[] }[] {
  const text = withConstants(file, raw, read);
  const tables: { name: string; entries: Entry[] }[] = [];
  for (const declaration of text.matchAll(DECLARATION)) {
    const open = declaration.index! + declaration[0].length;
    const name = declaration[1]!;
    if (text[open] === "[") {
      const body = text.slice(open + 1, closingBracket(text, open));
      const pieces = topLevelPieces(body, ",").flatMap((piece) => {
        const inline = piece.startsWith("...") ? inlineEntries(piece) : null;
        if (inline && isWrapped(piece) && inline.every((part) => part.startsWith("..."))) return inline;
        if (inline === null && piece.startsWith("...")) return fannedOut(piece, [piece]);
        return inline?.every((part) => part.startsWith("{")) ? fannedOut(piece, inline) : [piece];
      });
      tables.push({ name, entries: pieces.map((piece) => entryOf(file, name, piece)) });
      continue;
    }
    const initializer = topLevelPieces(text.slice(open), ";")[0] ?? "";
    const wrapped = wrappedEntries(initializer);
    if (wrapped?.every((part) => part.startsWith("{"))) {
      tables.push({ name, entries: wrapped.map((piece) => entryOf(file, name, piece)) });
      continue;
    }
    const head = /^([A-Za-z_$][\w$]*)\s*(?:\.|$)/.exec(initializer)?.[1];
    tables.push({
      name,
      entries: [
        {
          file,
          table: name,
          form: "derived",
          keys: head ? [head] : [],
          auth: null,
          handle: "",
          label: initializer.slice(0, 60),
        },
      ],
    });
  }
  return tables;
}

export function judge(sources: Map<string, string>): Report {
  const known = new Set<string>();
  const entries: Entry[] = [];
  let tables = 0;
  for (const [file, text] of sources) {
    for (const table of tablesIn(file, text, readFromDisk)) {
      tables += 1;
      known.add(table.name);
      entries.push(...table.entries);
    }
  }
  return {
    tables,
    entries,
    missingAuth: entries.filter((e) => e.form !== "spread" && e.form !== "derived" && e.auth === null),
    spreadsOfUnknownTables: entries.filter((e) => e.form === "spread" && !known.has(e.label)),
    derivedFromUnknownTables: entries.filter((e) => e.form === "derived" && !e.keys.some((id) => known.has(id))),
  };
}

export function tsSources(dir: string, keep: (name: string) => boolean = () => true): Map<string, string> {
  const sources = new Map<string, string>();
  for (const name of readdirSync(dir, { recursive: true }).map(String).sort()) {
    if (!name.endsWith(".ts") || name.endsWith(".test.ts") || !keep(name)) continue;
    sources.set(name, readFileSync(join(dir, name), "utf8"));
  }
  return sources;
}

export function routeSources(): Map<string, string> {
  return tsSources(ROUTES);
}
