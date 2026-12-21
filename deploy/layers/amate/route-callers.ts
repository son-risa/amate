import ts from "typescript";
import {
  bare,
  declarationOf,
  isLiteral,
  mappedNames,
  methodsOf,
  objectStrings,
  propertyNameOf,
  sourceIn,
  stringOf,
  templateFilled,
  textsProgram,
  visit,
} from "./program.ts";
import {
  ANCHORED,
  anchor,
  isRouteSource,
  plain,
  readFromTree,
  routeShape,
  routeTextsIn,
  routesOf,
  type Tree,
} from "./surfaces.ts";
import { tablesIn, type ReadFile } from "./test/route-tables.ts";

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const FETCH_INIT = new Set([
  "body",
  "cache",
  "credentials",
  "dispatcher",
  "duplex",
  "headers",
  "integrity",
  "keepalive",
  "mode",
  "priority",
  "redirect",
  "referrer",
  "referrerPolicy",
  "signal",
]);
const ADMIN_TOOLS = "src/tools/admin.ts";
const ALIASES = "src/api/browser-session.ts";
const ADMIN_ALIAS_GUARD = 'route.browser && route.path.startsWith("/v1/admin/")';
const ADMIN_ALIAS = '`${route.method} /api/admin/${route.path.slice("/v1/admin/".length)}`';
const ADMIN_SCREEN_API = "plugins/web-ui/src/admin/sections.ts";
const ADMIN_SCREEN_BASE = 'base + (path.startsWith("/api/") ? path.slice("/api".length) : path)';
const ALIAS_ENTRY = /\["([A-Z]+) (\/[^"]*)", "(\/v1\/[^"]+)"\]/g;
const isAdminScreen = (f: string): boolean => f.startsWith("plugins/web-ui/src/admin/") && plain(f);
const isWebScreen = (f: string): boolean => f.startsWith("plugins/web-ui/src/") && plain(f);
const sameShape = (route: string[], call: string[]): boolean =>
  route.length === call.length &&
  route.every((part, at) => (call[at] === ":") === (part === ":") && (part === ":" || call[at] === part));
const isCaller = (f: string): boolean => /^(?:src|cli\/src|plugins)\//.test(f) && !isRouteSource(f) && plain(f);

const callShape = (path: string): string =>
  path
    .split("?")[0]!
    .split("/")
    .map((part) => part.replace(/(?<=[^}/])(?:\$\{\})+$/, ""))
    .map((part) => (part.includes("${}") ? ":" : part))
    .join("/");

function methodOfCall(node: ts.CallExpression, pathAt: number): string | undefined {
  for (const [at, arg] of node.arguments.entries()) {
    if (at === pathAt) continue;
    const literal = stringOf(arg);
    if (literal !== undefined && HTTP_METHODS.has(literal)) return literal;
    if (at > pathAt && ts.isObjectLiteralExpression(arg)) {
      const method = arg.properties.find((p) => propertyNameOf(p.name) === "method");
      if (!method)
        return arg.properties.every((p) => ts.isSpreadAssignment(p) || FETCH_INIT.has(propertyNameOf(p.name) ?? ""))
          ? "GET"
          : undefined;
      return method && ts.isPropertyAssignment(method) ? stringOf(method.initializer) : undefined;
    }
  }
  return node.arguments.length === pathAt + 1 && node.arguments.slice(0, pathAt).every(isLiteral) ? "GET" : undefined;
}

function browserAdminRoutes(texts: Map<string, string>, routeTexts: Map<string, string>, read: ReadFile): Set<string> {
  anchor(texts, ALIASES, ADMIN_ALIAS_GUARD);
  anchor(texts, ALIASES, ADMIN_ALIAS);
  const admin = [...routeTexts]
    .flatMap(([file, body]) => tablesIn(file, body, read))
    .flatMap((table) => table.entries)
    .filter((entry) => entry.form === "path" && entry.label.split(" ")[1]?.startsWith("/v1/admin/"));
  const keys = new Set(admin.filter((entry) => entry.keys.includes("browser")).map((entry) => `route:${entry.label}`));
  if (admin.length && !keys.size)
    throw new Error(
      `/v1/admin/ の route が ${admin.length} 本あるのに browser を持つものが 0 本。束の包みを読めていないので、0 本と読まずに止める`,
    );
  return keys;
}

function browserAliases(texts: Map<string, string>): { parts: string[]; method: string; target: string }[] {
  const { text, at } = anchor(texts, ALIASES, "export const API_ALIASES");
  const aliases = [...text.slice(at).matchAll(ALIAS_ENTRY)].map(([, method, path, target]) => ({
    parts: routeShape(`${method} ${path}`).split(/[ /]/),
    method: method!,
    target: target!,
  }));
  if (!aliases.length) throw new Error(`${ALIASES}: API_ALIASES の別名が 0 件。0 件と読まずに止める`);
  return aliases;
}

function enclosingMethod(node: ts.Node): string | undefined {
  for (let at = node.parent; at; at = at.parent)
    if (ts.isCallExpression(at)) {
      const method = at.arguments.map((arg) => stringOf(arg)).find((text) => text && HTTP_METHODS.has(text));
      if (method) return method;
    }
  return undefined;
}

const literalUnion = (checker: ts.TypeChecker, node: ts.Expression): string[] | undefined => {
  const type = checker.getTypeAtLocation(node);
  const parts = (type.isUnion() ? type.types : [type]).filter(
    (part) => !(part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)),
  );
  return parts.length && parts.every((part) => part.isStringLiteral())
    ? parts.map((part) => (part as ts.StringLiteralType).value)
    : undefined;
};

function callsOf(
  source: ts.SourceFile,
  checker: ts.TypeChecker,
): { found: Array<[string, string]>; undecided: Array<[string, string]> } {
  const found: Array<[string, string]> = [];
  const undecided: Array<[string, string]> = [];
  const resolve = (node: ts.Expression | undefined, seen: ReadonlySet<ts.Node>): string[] => {
    if (!node) return [];
    return ts.isCallExpression(node) ? resolve(node.arguments[0], seen) : shapesOf(node, seen);
  };
  const mappedOver = (node: ts.Expression): string[] | undefined => {
    const declaration = ts.isIdentifier(node) ? declarationOf(checker, node) : undefined;
    const mapped = mappedNames(declaration?.parent);
    return mapped && declaration && ts.isParameter(declaration) && declaration.name.getText() === mapped.slot
      ? mapped.names
      : undefined;
  };
  const valuesOf = (node: ts.Expression): string[] | undefined => literalUnion(checker, node) ?? mappedOver(node);
  const partOf = (node: ts.Expression): string[] => valuesOf(node) ?? ["${}"];
  const joined = (heads: string[], tails: string[]): string[] =>
    heads.flatMap((head) => tails.map((tail) => head + tail));
  const shapesOf = (node: ts.Expression, seen: ReadonlySet<ts.Node> = new Set()): string[] => {
    const values = valuesOf(node);
    if (values) return values;
    if (ts.isTemplateExpression(node)) return templateFilled(node, partOf);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = shapesOf(node.left, seen);
      return left.length ? joined(left, partOf(node.right)) : [];
    }
    if (bare(node) !== node) return shapesOf(bare(node), seen);
    if (ts.isConditionalExpression(node)) return [...shapesOf(node.whenTrue, seen), ...shapesOf(node.whenFalse, seen)];
    const declaration = ts.isIdentifier(node) ? declarationOf(checker, node) : undefined;
    return declaration && ts.isVariableDeclaration(declaration) && !seen.has(declaration)
      ? resolve(declaration.initializer, new Set(seen).add(declaration))
      : [];
  };
  visit(source, (node) => {
    if (ts.isCallExpression(node))
      for (const [at, arg] of node.arguments.entries()) {
        const paths = shapesOf(arg).filter((path) => path.startsWith("/"));
        if (!paths.length) continue;
        const method = methodOfCall(node, at) ?? enclosingMethod(node);
        for (const path of paths)
          if (method) found.push([method, path]);
          else undecided.push([node.expression.getText().replace(/\s+/g, ""), path]);
      }
    else if (ts.isObjectLiteralExpression(node)) {
      const strings = objectStrings(node);
      const method = strings.get("method");
      const path = strings.get("path");
      if (method && path?.startsWith("/v1/")) for (const one of methodsOf(method)) found.push([one, path]);
    }
  });
  return { found, undecided };
}

export type Calls = { routes: string[]; callers: Map<string, string[]>; undecided: string[] };

export function callsIn(tree: Tree): Calls {
  const files = tree.files.filter(isCaller).sort();
  const texts = tree.read([...new Set([...files, ...ANCHORED.filter((f) => tree.files.includes(f))])].sort());
  const routeTexts = routeTextsIn(tree);
  const read = readFromTree(tree);
  const routes = routesOf(routeTexts, read);
  if (!routes.size) throw new Error("core の道が 0 件。0 件と読まずに止める");
  const shaped = [...routes.keys()].map((key) => ({ route: `route:${key}`, parts: routeShape(key).split(/[ /]/) }));
  const matching = (method: string, path: string): string[] => {
    const parts = routeShape(`${method} ${callShape(path)}`).split(/[ /]/);
    return shaped.filter((r) => sameShape(r.parts, parts)).map((r) => r.route);
  };
  const aliased = browserAdminRoutes(texts, routeTexts, read);
  const aliases = browserAliases(texts);
  anchor(texts, ADMIN_TOOLS, "`/v1/admin${path}?${query}`");
  anchor(texts, ADMIN_SCREEN_API, ADMIN_SCREEN_BASE);
  const reached = (file: string, method: string, path: string): string[] => {
    const relayed =
      isAdminScreen(file) && path.startsWith("/") && !path.startsWith("/v1/")
        ? `/v1/admin${path.startsWith("/api/") ? path.slice("/api".length) : path}`
        : undefined;
    const parts = routeShape(`${method} ${callShape(path)}`).split(/[ /]/);
    const viaAlias = isWebScreen(file) ? aliases.filter((alias) => sameShape(alias.parts, parts)) : [];
    return [
      ...(relayed ? matching(method, relayed).filter((route) => aliased.has(route)) : []),
      ...viaAlias.flatMap((alias) => matching(alias.method, alias.target)),
      ...matching(method, file === ADMIN_TOOLS && !path.startsWith("/v1/") ? `/v1/admin${path}` : path),
    ];
  };
  const program = textsProgram(
    new Map(
      files.flatMap((file) => {
        const text = texts.get(file);
        return text === undefined ? [] : [[file, text]];
      }),
    ),
  );
  const checker = program.getTypeChecker();
  const callers = new Map<string, Set<string>>();
  const undecided = new Set<string>();
  for (const file of files) {
    if (!texts.has(file)) continue;
    const calls = callsOf(sourceIn(program, file), checker);
    for (const [method, path] of calls.found)
      for (const route of reached(file, method, path)) callers.set(route, (callers.get(route) ?? new Set()).add(file));
    for (const [callee, path] of calls.undecided)
      if ([...HTTP_METHODS].some((method) => reached(file, method, path).length))
        undecided.add(`${file} ${callee}(${path})`);
  }
  return {
    routes: shaped.map((r) => r.route),
    callers: new Map([...callers].map(([route, set]) => [route, [...set].sort()])),
    undecided: [...undecided].sort(),
  };
}
