import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  bare,
  isFunctionValue,
  isLiteral,
  mappedNames,
  methodsOf,
  objectStrings,
  propertyNameOf,
  propertyOf,
  sourceOf,
  stringOf,
  stringsOf,
  templateFilled,
  visit,
} from "./program.ts";

const RELAYS = new Set(["relayCore", "relayCap", "proxyToUpstream"]);

const UPSTREAM_RELAY = "proxyToUpstream";

const CORE_BASES = new Set(["CORE", "CORE_API_URL"]);

const SAME_ROUTE = "=";

const RELAY_ARGUMENT_BUILDERS = new Set(["readJson", "readBody", "json", "encodeURIComponent", "String"]);

function relayedPath(node: ts.Expression | undefined): string | undefined {
  if (!node) return undefined;
  const text =
    stringOf(node) ??
    (ts.isTemplateExpression(node)
      ? node.head.text + node.templateSpans.map((span) => `:${span.literal.text}`).join("")
      : undefined);
  return text?.split("?")[0];
}

const EQUALITIES = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

const isRelay = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && RELAYS.has(node.expression.text);

function buildsRelayArguments(node: ts.CallExpression, params: Set<string>): boolean {
  const callee = node.expression;
  if (ts.isIdentifier(callee)) {
    if (!RELAY_ARGUMENT_BUILDERS.has(callee.text)) return false;
    return callee.text !== "json" || node.arguments[1]?.getText() === "400";
  }
  if (!ts.isPropertyAccessExpression(callee)) return false;
  const receiver = callee.expression.getText();
  switch (callee.name.text) {
    case "stringify":
    case "parse":
      return receiver === "JSON";
    case "get":
      return receiver.endsWith("searchParams");
    case "set":
    case "toString":
      return params.has(receiver);
    case "setHeader":
      return receiver.endsWith("res");
    case "trim":
    case "slice":
      return true;
    default:
      return false;
  }
}

function insideRelayPath(node: ts.Node, handle: ts.Node): boolean {
  for (let at: ts.Node = node; at !== handle && at.parent; at = at.parent)
    if (isRelay(at.parent) && at.parent.arguments[2] === at) return true;
  return false;
}

function insideUpstreamHeaders(node: ts.Node, handle: ts.Node): boolean {
  for (let at: ts.Node = node; at !== handle && at.parent; at = at.parent)
    if (isUpstreamRelay(at.parent) && at.parent.arguments.indexOf(at as ts.Expression) > 2) return true;
  return false;
}

const isUpstreamRelay = (node: ts.Node): node is ts.CallExpression =>
  isRelay(node) && ts.isIdentifier(node.expression) && node.expression.text === UPSTREAM_RELAY;

function upstreamTarget(node: ts.CallExpression): string {
  const options = node.arguments[2] && bare(node.arguments[2]);
  if (!options || !ts.isObjectLiteralExpression(options)) return "";
  const value = (name: string): ts.Expression | undefined => {
    const found = propertyOf(options, name);
    return found && bare(found);
  };
  const base = value("baseUrl");
  const path = value("path");
  return base && ts.isIdentifier(base) && CORE_BASES.has(base.text) && path && namesPath(path) ? SAME_ROUTE : "";
}

function decidesBeyondRelay(node: ts.Node, handle: ts.Node, params: Set<string>): boolean {
  if (insideUpstreamHeaders(node, handle)) return false;
  if (ts.isCallExpression(node)) return !isRelay(node) && !buildsRelayArguments(node, params);
  if (ts.isNewExpression(node)) return node.expression.getText() !== "URLSearchParams";
  if (ts.isTemplateExpression(node)) return !insideRelayPath(node, handle);
  if (ts.isBinaryExpression(node) && EQUALITIES.has(node.operatorToken.kind)) {
    const sides = [node.left, node.right];
    return sides.some((side) => isLiteral(side) || ts.isTypeOfExpression(side));
  }
  return false;
}

function relayTargets(handle: ts.Node | undefined): string[] {
  const targets = new Set<string>();
  if (!handle) return [];
  const params = new Set<string>();
  visit(handle, (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isNewExpression(node.initializer))
      params.add(node.name.getText());
  });
  visit(handle, (node) => {
    if (isUpstreamRelay(node)) targets.add(upstreamTarget(node));
    else if (isRelay(node)) {
      const method = stringOf(node.arguments[1]);
      const path = relayedPath(node.arguments[2]);
      targets.add(method && path ? `${method} ${path}` : "");
    } else if (decidesBeyondRelay(node, handle, params)) targets.add("");
  });
  return [...targets];
}

const ROUTE_PATH = /^\/(?!\/)/;

type Read = string | null;

const PATH_NAMES = new Set(["path", "pathname"]);

const METHOD_NAMES = new Set(["method"]);

const METHOD = /^[A-Z]+$/;

const METHOD_LIST = /^[A-Z|]+$/;

function namesPath(node: ts.Expression): boolean {
  if (ts.isIdentifier(node)) return PATH_NAMES.has(node.text);
  if (!ts.isPropertyAccessExpression(node)) return false;
  return (
    node.name.text === "pathname" ||
    (node.name.text === "url" && ts.isIdentifier(node.expression) && ["req", "request"].includes(node.expression.text))
  );
}

function namesMethod(node: ts.Expression): boolean {
  if (ts.isIdentifier(node)) return METHOD_NAMES.has(node.text);
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "method" &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "req"
  );
}

const isEquality = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) &&
  (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken);

function routeOf(node: ts.Expression, valuesOf: (hole: ts.Expression) => string[] = () => [":"]): Read[] {
  const text = stringOf(node);
  if (text !== undefined) return ROUTE_PATH.test(text) ? [text] : [];
  return ts.isTemplateExpression(node) && ROUTE_PATH.test(node.head.text) ? templateFilled(node, valuesOf) : [null];
}

function comparedPath(node: ts.BinaryExpression): Read | undefined {
  if (namesPath(node.left)) return routeOf(bare(node.right))[0];
  if (namesPath(node.right)) return routeOf(bare(node.left))[0];
  return undefined;
}

function methodsIn(node: ts.Node): string[] {
  const found: string[] = [];
  const see = (at: ts.Node): void => {
    if (isEquality(at)) {
      const method = [at.left, at.right].map(stringOf).find((s) => s !== undefined && METHOD.test(s));
      if (method && (namesMethod(at.left) || namesMethod(at.right))) found.push(method);
    }
    if (!ts.isFunctionLike(at)) at.forEachChild(see);
  };
  see(node);
  return found;
}

const endsStatement = (node: ts.Node): boolean =>
  ts.isIfStatement(node) ||
  ts.isReturnStatement(node) ||
  ts.isVariableStatement(node) ||
  ts.isExpressionStatement(node) ||
  ts.isFunctionLike(node);

function methodFor(test: ts.Node): string[] {
  for (let at: ts.Node = test; at.parent && !endsStatement(at); at = at.parent) {
    const parent = at.parent;
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      const found = methodsIn(parent.left === at ? parent.right : parent.left);
      if (found.length) return found;
    }
  }
  return [];
}

function enclosingIf(test: ts.Node): ts.IfStatement | undefined {
  for (let at: ts.Node = test; at.parent; at = at.parent) {
    if (ts.isIfStatement(at.parent) && at.parent.expression === at) return at.parent;
    if (endsStatement(at.parent) && !ts.isIfStatement(at.parent)) return undefined;
  }
  return undefined;
}

function execTarget(test: ts.Node): ts.IfStatement | null | undefined {
  const declaration = test.parent;
  if (!declaration || !ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name)) return undefined;
  const name = declaration.name.text;
  const statement = declaration.parent?.parent;
  const block = statement?.parent;
  if (!statement || !block || !(ts.isBlock(block) || ts.isSourceFile(block))) return undefined;
  const from = block.statements.indexOf(statement as ts.Statement);
  const target = block.statements.slice(from + 1).find((s): s is ts.IfStatement => {
    if (!ts.isIfStatement(s)) return false;
    let named = false;
    visit(s.expression, (node) => {
      named ||= ts.isIdentifier(node) && node.text === name;
    });
    return named;
  });
  return target ?? null;
}

const READ_REGEX = /^\/\^(.*?)(\$?)\/[a-z]*$/;

const UNTRANSLATED = /(?<!\\)[.?+*|^$(){}[\]]/;

const READ_PATH = /^\/(?:(?:[\w.-]+|:)\/)*(?:[\w.-]+|:)?\*?$/;

const OPTIONAL_GROUP = /\((?:\?:)?([^()]*)\)\?/;

function withAndWithout(body: string): string[] {
  const group = OPTIONAL_GROUP.exec(body);
  if (!group) return [body];
  const before = body.slice(0, group.index);
  const after = body.slice(group.index + group[0].length);
  return [...withAndWithout(before + group[1] + after), ...withAndWithout(before + after)];
}

function regexPaths(re: string): Read[] {
  const [, body, exact] = READ_REGEX.exec(re) ?? [];
  if (body === undefined) return [null];
  return withAndWithout(body).map((one) => {
    const shaped = one
      .replace(/\((?:\?:)?[^()]*\)/g, ":")
      .replace(/\[\^\/\]\+/g, ":")
      .replace(/\[[^\]]+\](?:\{\d+\}|\+|\*)/g, ":");
    if (UNTRANSLATED.test(shaped)) return null;
    const path = `${shaped.replace(/\\([/.-])/g, "$1")}${exact ? "" : "*"}`;
    return READ_PATH.test(path) ? path : null;
  });
}

function tablePaths(node: ts.Expression): Read[] {
  const path = bare(node);
  let fn: ts.Node | undefined = path;
  while (fn && !ts.isArrowFunction(fn)) fn = fn.parent;
  const mapped = mappedNames(fn);
  return routeOf(path, (hole) => (mapped && ts.isIdentifier(hole) && hole.text === mapped.slot ? mapped.names : [":"]));
}

function insideMatch(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node; at; at = at.parent)
    if (ts.isPropertyAssignment(at) && propertyNameOf(at.name) === "match") return true;
  return false;
}

const isNegated = (node: ts.Node): boolean =>
  !!node.parent && ts.isPrefixUnaryExpression(node.parent) && node.parent.operator === ts.SyntaxKind.ExclamationToken;

const PATH_COMPARISONS = new Set(["endsWith", "includes", "indexOf", "search"]);

function testedPath(node: ts.Node): Read[] | undefined {
  if (isEquality(node)) {
    const compared = comparedPath(node);
    return compared === undefined ? undefined : [compared];
  }
  if (ts.isSwitchStatement(node)) return namesPath(node.expression) ? [null] : undefined;
  if (ts.isNewExpression(node)) return node.expression.getText() === "URLPattern" ? [null] : undefined;
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  const { expression: owner, name } = node.expression;
  const arg = node.arguments[0];
  if (namesPath(owner)) {
    if (name.text === "startsWith") {
      const prefix = arg && routeOf(bare(arg))[0];
      if (prefix === undefined) return undefined;
      return [typeof prefix === "string" ? `${prefix}*` : prefix];
    }
    if (name.text === "match") return arg && ts.isRegularExpressionLiteral(arg) ? regexPaths(arg.text) : [null];
    return PATH_COMPARISONS.has(name.text) ? [null] : undefined;
  }
  if ((name.text === "test" || name.text === "exec") && arg && namesPath(arg))
    return ts.isRegularExpressionLiteral(owner) ? regexPaths(owner.text) : [null];
  return undefined;
}

type LedgerEntry = { at: string; mark: string; reason: string; method?: string; path?: string };

export type PluginRouteLedger = { drop: LedgerEntry[]; override: LedgerEntry[]; extra: LedgerEntry[] };

const CATCH_ALL = "/*";

const PLUGIN_ROUTE_LEDGER = "../../../.vicara/ledger/plugin-routes.json";

const LEDGER: PluginRouteLedger = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), PLUGIN_ROUTE_LEDGER), "utf8"),
) as PluginRouteLedger;

export type PluginRoute = { key: string; at: string; relays: string[] };

export function pluginRoutesOf(
  texts: Map<string, string>,
  ledger: PluginRouteLedger = LEDGER,
): { routes: PluginRoute[]; stale: string[] } {
  const routes: PluginRoute[] = [];
  const hit = new Set<LedgerEntry>();
  const claim = (entry: LedgerEntry, at: string): void => {
    if (hit.has(entry))
      throw new Error(
        `${at}: 帳簿の項目 ${entry.mark} が同じ行の 2 つ目の道にも当たる。鍵を足すか項目を分けるまで止める`,
      );
    hit.add(entry);
  };
  const lineHas = (entry: LedgerEntry): boolean => {
    const [file, line] = entry.at.split(":");
    return texts.get(file!)?.split("\n")[Number(line) - 1]?.includes(entry.mark) ?? false;
  };
  const sources = new Map([...texts].map(([file, text]) => [file, sourceOf(file, text)]));
  const words = new Map<string, Set<string>>();
  const wordsOf = (plugin: string): Set<string> => {
    const known = words.get(plugin);
    if (known) return known;
    const found = new Set<string>();
    for (const [file, source] of sources)
      if (file.startsWith(plugin))
        visit(source, (node) => {
          if (ts.isIdentifier(node)) found.add(`<${node.text}`);
          else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
            for (const piece of node.text.split("/")) found.add(piece);
        });
    words.set(plugin, found);
    return found;
  };
  const pathHeld = (entry: LedgerEntry): boolean => {
    if (entry.path === undefined) return true;
    const pieces = [
      ...[...entry.path.matchAll(/<(\w+)/g)].map(([, name]) => `<${name}`),
      ...entry.path
        .replace(/<[^>]*>/g, "")
        .split("/")
        .filter((piece) => piece !== "" && piece !== "*" && !piece.startsWith(":")),
    ];
    if (pieces.length === 0) return entry.path === CATCH_ALL;
    const known = wordsOf(`${entry.at.split("/").slice(0, 2).join("/")}/`);
    return pieces.every((piece) => known.has(piece));
  };
  const held = (entry: LedgerEntry): boolean => lineHas(entry) && pathHeld(entry);
  const marked = (entries: LedgerEntry[]): Map<string, LedgerEntry> =>
    new Map(entries.filter(held).map((entry) => [entry.at, entry]));
  const drops = ledger.drop.filter(lineHas);
  const overrides = marked(ledger.override);
  for (const [file, source] of sources) {
    const plugin = file.split("/")[1]!;
    const lineOf = (node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const add = (node: ts.Node, methods: string[], path: Read, relays: string[] = []): void => {
      const at = `${file}:${lineOf(node)}`;
      const fix = overrides.get(at);
      if (path === null) {
        const unread = drops.find((entry) => entry.at === at && entry.path === undefined);
        if (unread) {
          claim(unread, at);
          return;
        }
        if (fix?.path === undefined)
          throw new Error(`${at}: 道の名を比べる式が道に訳せない形。帳簿で名指すか読む枝を足すまで止める`);
      }
      for (const method of methods.length ? methods : ["*"]) {
        const drop = drops.find((entry) => entry.at === at && entry.method === method && entry.path === path);
        if (drop) {
          hit.add(drop);
          continue;
        }
        if (fix) claim(fix, at);
        const route = `${fix?.method ?? method} ${fix?.path ?? path}`;
        routes.push({
          key: `${plugin} ${route}`,
          at,
          relays: relays.map((target) => (target === SAME_ROUTE ? route : target)),
        });
      }
    };
    visit(source, (node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const method = objectStrings(node).get("method");
        const path = propertyOf(node, "path");
        const handle = node.properties.find((p) => propertyNameOf(p.name) === "handle");
        if (method && METHOD_LIST.test(method) && path)
          for (const one of tablePaths(path)) add(node, methodsOf(method), one, relayTargets(handle));
        const match = propertyOf(node, "match");
        if (match && isFunctionValue(match)) {
          const methods = methodsIn(match.body);
          visit(match.body, (inner) => {
            if (!isEquality(inner)) return;
            const literal = stringOf(inner.right) ?? stringOf(inner.left);
            if (literal !== undefined && ROUTE_PATH.test(literal)) add(inner, methods, literal, relayTargets(handle));
          });
        }
        return;
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "includes" &&
        node.arguments[0] &&
        namesPath(node.arguments[0])
      ) {
        const relays = relayTargets(enclosingIf(node)?.thenStatement);
        const listed = stringsOf(node.expression.expression);
        if (!listed) add(node, methodFor(node), null, relays);
        for (const one of listed?.filter((path) => ROUTE_PATH.test(path)) ?? [])
          add(node, methodFor(node), one, relays);
        return;
      }
      const paths = testedPath(node);
      if (paths === undefined || insideMatch(node) || isNegated(node)) return;
      const viaExec = execTarget(node);
      const methods = viaExec ? methodsIn(viaExec.expression) : methodFor(node);
      const relays = relayTargets((viaExec ?? enclosingIf(node))?.thenStatement);
      for (const path of viaExec === null ? [null] : paths) add(node, methods, path, relays);
    });
  }
  for (const entry of ledger.extra)
    if (held(entry)) {
      hit.add(entry);
      routes.push({ key: `${entry.at.split("/")[1]} ${entry.method} ${entry.path}`, at: entry.at, relays: [] });
    }
  const stale = [...ledger.drop, ...ledger.override, ...ledger.extra]
    .filter((entry) => !hit.has(entry))
    .map((entry) => `${entry.at} ${entry.mark}`);
  return { routes, stale };
}
