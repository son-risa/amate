import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { pluginRoutesOf, type PluginRoute, type PluginRouteLedger } from "./plugin-routes.ts";
import {
  bare,
  declarationOf,
  declaredValue,
  isFunctionValue,
  isWrapper,
  isWritten,
  methodsOf,
  propertyNameOf,
  propertyOf,
  returnsOf,
  sourceIn,
  sourceOf,
  stringOf,
  stringsOf,
  symbolOf,
  templateFilled,
  textsProgram,
  visit,
} from "./program.ts";
import { closingBracket, tablesIn, topLevelPieces, type ReadFile } from "./test/route-tables.ts";

export const SURFACE_KINDS = [
  "route",
  "plugin-route",
  "tool",
  "tool-action",
  "agent-api",
  "web-ui-view",
  "web-ui-pane",
  "admin-view",
  "env",
  "oauth",
  "model-provider",
  "custom-protocol",
  "sandbox-backend",
  "trigger",
  "webhook-scheme",
  "loop-source",
  "sweeper",
  "plugin",
  "outbound-host",
  "dependency",
  "spawn",
  "identity-header",
  "feature-flag",
  "admin-setting",
  "user-setting",
] as const;
export type SurfaceKind = (typeof SURFACE_KINDS)[number];
export type Surface = { kind: SurfaceKind; key: string };
export type Tree = { files: string[]; read(paths: string[]): Map<string, string> };

const TEST_FILE = /(?:^|\/)test\/|\.test\.ts$/;
const TOOLS = "src/agent/agent-tools.ts";
const TOOL_PARTS = "src/agent/agent-tools/";
const AGENT_API = "src/api/agent-api-catalog.ts";
const WEB_UI_VIEWS = "plugins/web-ui/src/shell-state.ts";
const PANE_KINDS = "plugins/web-ui/src/pane-kinds.ts";
const ADMIN_PAGE = "plugins/web-ui/src/admin/sections.ts";
const OAUTH = "src/connectors/oauth.ts";
const MODELS = "src/model/provider-endpoints.ts";
const CUSTOM_PROVIDERS = "src/model/custom-providers.ts";
const SANDBOX_NAMES = "cli/src/sandbox-providers.ts";
const VERIFIERS = "src/webhooks/verifiers.ts";
const LOOP_SOURCES = "src/loops/sources/index.ts";
const TYPES = "src/triggers/types.ts";
const SWEEPER = "src/util/sweeper.ts";
const FEATURE_FLAGS = "src/feature-flags.ts";
const ADMIN_RESOURCES = "src/api/routes/admin-resources.ts";
const SECURITY_POSTURE = "src/security/security-posture.ts";
const SHARING_POSTURE = "src/resolution/sharing-posture.ts";
const MODEL_ACCOUNT = "src/resolution/config-store.ts";
const USER_MODEL_KEYS = "src/model/user-model-credential-store.ts";
export const ANCHORED = [
  TOOLS,
  AGENT_API,
  WEB_UI_VIEWS,
  PANE_KINDS,
  ADMIN_PAGE,
  OAUTH,
  MODELS,
  CUSTOM_PROVIDERS,
  SANDBOX_NAMES,
  VERIFIERS,
  LOOP_SOURCES,
  TYPES,
  SWEEPER,
  FEATURE_FLAGS,
  ADMIN_RESOURCES,
  SECURITY_POSTURE,
  SHARING_POSTURE,
  MODEL_ACCOUNT,
  USER_MODEL_KEYS,
];
const RUNTIME_TOOLS = new Set(["mcpTools", "clientTools"]);

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;

export const plain = (f: string): boolean => f.endsWith(".ts") && !f.endsWith(".d.ts") && !TEST_FILE.test(f);
export const isRouteSource = (f: string): boolean => f.startsWith("src/api/routes/") && plain(f);
const isEnvSource = (f: string): boolean => /^(?:src|cli\/src|plugins\/[^/]+\/(?:src|server))\//.test(f) && plain(f);
const isPluginServer = (f: string): boolean =>
  /^plugins\/[^/]+\/(?:src|server)\//.test(f) && !f.startsWith("plugins/web-ui/src/") && plain(f);
const pluginServers = (texts: Map<string, string>): Map<string, string> =>
  new Map([...texts].filter(([file]) => isPluginServer(file)));
const isPaneSource = (f: string): boolean => f.startsWith("plugins/web-ui/src/") && plain(f);
const isSweeperSource = (f: string): boolean =>
  /^(?:src|plugins\/[^/]+\/(?:src|server))\//.test(f) && f !== SWEEPER && plain(f);
const ROOT_PACKAGE = "package.json";
const isPackage = (f: string): boolean =>
  /(?:^|\/)package\.json$/.test(f) && !f.startsWith("deploy/layers/") && !TEST_FILE.test(f);
const isWalked = (f: string): boolean => /^(?:src|plugins|cli\/src)\//.test(f) || isPackage(f);

function textOf(texts: Map<string, string>, file: string): string {
  const text = texts.get(file);
  if (text === undefined) throw new Error(`${file}: 面の正本の file が木に無い。0 件と読まずに止める`);
  return text;
}

export function anchor(texts: Map<string, string>, file: string, mark: string): { text: string; at: number } {
  const text = textOf(texts, file);
  const at = text.indexOf(mark);
  if (at === -1) throw new Error(`${file}: 錨 ${mark} が見つからない。0 件と読まずに止める`);
  return { text, at };
}

function bracketAfter(text: string, at: number, open: "[" | "{" | "("): string {
  const start = text.indexOf(open, at);
  return text.slice(start + 1, closingBracket(text, start));
}

function nonEmpty(file: string, mark: string, keys: string[]): string[] {
  if (!keys.length) throw new Error(`${file}: 錨 ${mark} の後に面が 1 件も無い。0 件と読まずに止める`);
  return keys;
}

function listedNames(
  file: string,
  mark: string,
  nodes: readonly ts.Node[],
  keyOf: (node: ts.Node) => string | undefined = stringOf,
): string[] {
  const names = nodes.map((node) => {
    const name = /^[a-z][a-z0-9_-]*$/.exec(keyOf(node) ?? "")?.[0];
    if (name === undefined)
      throw new Error(`${file}: 錨 ${mark} の並びの ${node.getText().slice(0, 60)} は読めない形。0 件と読まずに止める`);
    return name;
  });
  return nonEmpty(file, mark, names);
}

export function declaredAt(
  texts: Map<string, string>,
  file: string,
  mark: string,
): ts.VariableDeclaration | ts.TypeAliasDeclaration {
  const { text, at } = anchor(texts, file, mark);
  for (const statement of sourceOf(file, text).statements) {
    if (statement.getStart() !== at) continue;
    if (ts.isTypeAliasDeclaration(statement)) return statement;
    const [declaration, ...rest] = ts.isVariableStatement(statement) ? statement.declarationList.declarations : [];
    if (declaration && !rest.length) return declaration;
  }
  throw new Error(`${file}: 錨 ${mark} で始まる宣言が見つからない。0 件と読まずに止める`);
}

function literalsAfter(texts: Map<string, string>, file: string, mark: string): string[] {
  const declared = declaredAt(texts, file, mark);
  const list = ts.isVariableDeclaration(declared) && declared.initializer ? bare(declared.initializer) : undefined;
  if (!list || !ts.isArrayLiteralExpression(list))
    throw new Error(`${file}: 錨 ${mark} の後が配列でなく読めない形。0 件と読まずに止める`);
  return listedNames(file, mark, list.elements);
}

function propertyKeysAfter(texts: Map<string, string>, file: string, mark: string): string[] {
  const declared = declaredAt(texts, file, mark);
  const object = ts.isVariableDeclaration(declared) && declared.initializer ? bare(declared.initializer) : undefined;
  if (!object || !ts.isObjectLiteralExpression(object))
    throw new Error(`${file}: 錨 ${mark} の後がオブジェクトでなく読めない形。0 件と読まずに止める`);
  return listedNames(file, mark, object.properties, (property) =>
    ts.isPropertyAssignment(property) ? propertyNameOf(property.name) : undefined,
  );
}

function objectKeysAfter(texts: Map<string, string>, file: string, mark: string): string[] {
  const { text, at } = anchor(texts, file, mark);
  const body = bracketAfter(text, text.indexOf("=", at), "{");
  return nonEmpty(
    file,
    mark,
    topLevelPieces(body, ",").flatMap((piece) => /^"?([a-z][a-z0-9-]*)"?\s*(?::|$)/.exec(piece)?.[1] ?? []),
  );
}

function envMember(node: ts.Node): ts.Expression | undefined {
  if (ts.isPropertyAccessExpression(node) && node.name.text === "env") return node.expression;
  if (ts.isElementAccessExpression(node) && stringOf(node.argumentExpression) === "env") return node.expression;
  return undefined;
}

function isEnvObject(expression: ts.Node): boolean {
  const node = isWrapper(expression) ? bare(expression) : expression;
  if (ts.isIdentifier(node)) return node.text === "env";
  const owner = envMember(node);
  return owner !== undefined && !ts.isMetaProperty(owner);
}

function neverRead(checker: ts.TypeChecker, name: ts.BindingName): boolean {
  if (!ts.isIdentifier(name)) return false;
  const symbol = checker.getSymbolAtLocation(name);
  let read = false;
  visit(name.getSourceFile(), (node) => {
    if (
      node !== name &&
      ts.isIdentifier(node) &&
      node.text === name.text &&
      checker.getSymbolAtLocation(node) === symbol
    )
      read = true;
  });
  return !read;
}

function bindsEnv(checker: ts.TypeChecker, node: ts.Node): boolean {
  const aliased = (target: ts.Node, value?: ts.Expression): boolean =>
    value !== undefined && isEnvObject(value) && !isEnvObject(target);
  if (ts.isVariableDeclaration(node) || ts.isParameter(node)) return aliased(node.name, node.initializer);
  if (ts.isBinaryExpression(node))
    return node.operatorToken.kind === ts.SyntaxKind.EqualsToken && aliased(node.left, node.right);
  if (ts.isBindingElement(node)) return propertyNameOf(node.propertyName) === "env" && !neverRead(checker, node.name);
  return (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) && propertyNameOf(node.propertyName) === "env";
}

function namesTakenFromEnv(node: ts.Node): string[] | undefined {
  if (!ts.isVariableDeclaration(node) || !node.initializer || !isEnvObject(node.initializer)) return undefined;
  if (!ts.isObjectBindingPattern(node.name)) return undefined;
  const names = node.name.elements.map((element) =>
    element.dotDotDotToken ? undefined : propertyNameOf(element.propertyName ?? element.name),
  );
  return names.every((name) => name !== undefined) ? names : undefined;
}

function refuseBinding(node: ts.Node): never {
  throw new Error(
    `${node.getSourceFile().fileName}: ${node.getText()} は束ねた名を通る読みを数えられない形。名を 1 つずつ書く形に直す`,
  );
}

type Helpers = Map<ts.Node, number>;

function signatureOf(node: ts.Node): ts.SignatureDeclaration | undefined {
  if (ts.isFunctionDeclaration(node)) return node;
  const constant =
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) !== 0;
  return constant && isFunctionValue(node.initializer) ? node.initializer : undefined;
}

function boundOf(node: ts.Node): ts.SignatureDeclaration | undefined {
  if (ts.isMethodDeclaration(node)) return node;
  const holds = ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node);
  return holds && isFunctionValue(node.initializer) ? node.initializer : undefined;
}

function paramsOf(checker: ts.TypeChecker, sig: ts.SignatureDeclaration): Array<[number, ts.Symbol]> {
  return sig.parameters.flatMap((p, at): Array<[number, ts.Symbol]> => {
    const symbol = ts.isIdentifier(p.name) ? checker.getSymbolAtLocation(p.name) : undefined;
    return symbol ? [[at, symbol]] : [];
  });
}

function implementsKnown(checker: ts.TypeChecker, sig: ts.SignatureDeclaration, known: Helpers): boolean {
  if (!ts.isMethodDeclaration(sig) || !ts.isObjectLiteralExpression(sig.parent)) return false;
  const member = checker.getContextualType(sig.parent)?.getProperty(propertyNameOf(sig.name) ?? "");
  return member?.declarations?.some((d) => known.has(d)) === true;
}

function secretSourceGetsIn(files: ReadonlyMap<string, ts.SourceFile>): Helpers {
  return new Map(
    [...files]
      .filter(([file]) => file.startsWith("src/"))
      .flatMap(([, source]) => source.statements)
      .flatMap((s) => (ts.isInterfaceDeclaration(s) && s.name.text === "SecretSource" ? s.members : []))
      .filter((m) => ts.isMethodSignature(m) && propertyNameOf(m.name) === "get")
      .map((m) => [m, 0] as const),
  );
}

function calleeName(callee: ts.Expression): ts.Identifier | ts.PrivateIdentifier | undefined {
  if (ts.isPropertyAccessExpression(callee)) return callee.name;
  return ts.isIdentifier(callee) ? callee : undefined;
}

function calleeDeclarations(checker: ts.TypeChecker, callee: ts.Expression): readonly ts.Declaration[] {
  const named = calleeName(callee);
  return (named && symbolOf(checker, named)?.declarations) ?? [];
}

function helperKeyAt(helpers: Helpers, declarations: readonly ts.Declaration[]): number | undefined {
  for (const d of declarations) {
    const at = helpers.get(signatureOf(d) ?? d);
    if (at !== undefined) return at;
  }
  return undefined;
}

function namesHelper(helpers: Helpers, declarations: readonly ts.Declaration[]): boolean {
  return helperKeyAt(helpers, declarations) !== undefined;
}

function keyAtCall(checker: ts.TypeChecker, helpers: Helpers, callee: ts.Expression): number | undefined {
  return helperKeyAt(helpers, calleeDeclarations(checker, callee));
}

function callsHelper(checker: ts.TypeChecker, helpers: Helpers, callee: ts.Expression): boolean {
  return keyAtCall(checker, helpers, callee) !== undefined;
}

function helpersOf(
  checker: ts.TypeChecker,
  sources: readonly ts.SourceFile[],
  uses: (node: ts.Node, param: ts.Symbol) => boolean,
  known: Helpers = new Map(),
  handed?: (call: ts.CallExpression | ts.NewExpression) => void,
): Helpers {
  const helpers: Helpers = new Map(known);
  const admit = (sig: ts.SignatureDeclaration, named: boolean, at: number): void => {
    helpers.set(named || implementsKnown(checker, sig, known) ? sig : refuseBinding(sig), at);
  };
  const forwarders: Array<[ts.SignatureDeclaration, boolean, number, Array<[readonly ts.Declaration[], number]>]> = [];
  for (const source of sources)
    visit(source, (node) => {
      const named = signatureOf(node);
      const sig = named ?? boundOf(node);
      const body = sig && (sig as ts.FunctionLikeDeclaration).body;
      if (!sig || !body) return;
      for (const [at, param] of paramsOf(checker, sig)) {
        let direct = false;
        const callees: Array<[readonly ts.Declaration[], number]> = [];
        visit(body, (inner) => {
          direct ||= uses(inner, param);
          if (direct || !ts.isCallExpression(inner)) return;
          inner.arguments.forEach((argument, handedAt) => {
            if (ts.isIdentifier(argument) && checker.getSymbolAtLocation(argument) === param)
              callees.push([calleeDeclarations(checker, inner.expression), handedAt]);
          });
        });
        if (direct) {
          admit(sig, named !== undefined, at);
          return;
        }
        if (callees.length) forwarders.push([sig, named !== undefined, at, callees]);
      }
    });
  for (let grew = true; grew;) {
    grew = false;
    for (const [sig, named, at, callees] of forwarders)
      if (
        !helpers.has(sig) &&
        callees.some(([declarations, handedAt]) => helperKeyAt(helpers, declarations) === handedAt)
      ) {
        admit(sig, named, at);
        grew = true;
      }
  }
  refuseHandedHelpers(checker, sources, helpers, handed);
  return helpers;
}

const DECLARING = [
  ts.isFunctionDeclaration,
  ts.isVariableDeclaration,
  ts.isMethodDeclaration,
  ts.isMethodSignature,
  ts.isPropertyAssignment,
  ts.isPropertyDeclaration,
  ts.isParameter,
  ts.isImportClause,
  ts.isNamespaceImport,
];

function declares(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (
    ts.isImportSpecifier(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isExportAssignment(parent) ||
    ts.isTypeQueryNode(parent) ||
    ts.isQualifiedName(parent) ||
    ((parent as { name?: ts.Node }).name === node && DECLARING.some((is) => is(parent)))
  );
}

function namesFunction(helpers: Helpers, symbol: ts.Symbol | undefined): boolean {
  return (
    symbol?.declarations?.some((d) => {
      const sig = signatureOf(d);
      return sig !== undefined && helpers.has(sig);
    }) === true
  );
}

function refuseHandedHelpers(
  checker: ts.TypeChecker,
  sources: readonly ts.SourceFile[],
  helpers: Helpers,
  handed?: (call: ts.CallExpression | ts.NewExpression) => void,
): void {
  const names = new Set(
    [...helpers.keys()].flatMap(
      (d) => ts.getNameOfDeclaration((isFunctionValue(d) ? d.parent : d) as ts.Declaration)?.getText() ?? [],
    ),
  );
  const isHelper = (symbol: ts.Symbol | undefined): boolean => namesHelper(helpers, symbol?.declarations ?? []);
  const refuseIfHelper = (symbol: ts.Symbol | undefined, use: ts.Node): void => {
    if (isHelper(symbol)) refuseBinding(use);
  };
  const spaces = new Set<ts.Symbol>();
  for (const source of sources)
    visit(source, (node) => {
      const local =
        ts.isImportSpecifier(node) || ts.isImportClause(node) || ts.isNamespaceImport(node) ? node.name : undefined;
      const symbol = local && symbolOf(checker, local);
      if (!local || !symbol) return;
      const space =
        (symbol.flags & ts.SymbolFlags.ValueModule) !== 0 &&
        checker
          .getExportsOfModule(symbol)
          .some((e) => isHelper(e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e));
      if (space) spaces.add(symbol);
      if (space || isHelper(symbol)) names.add(local.text);
    });
  for (const source of sources)
    visit(source, (node) => {
      if (ts.isElementAccessExpression(node) && names.has(stringOf(node.argumentExpression) ?? ""))
        refuseIfHelper(checker.getSymbolAtLocation(node.argumentExpression), node);
      const bound = ts.isBindingElement(node) ? propertyNameOf(node.propertyName ?? node.name) : undefined;
      if (bound !== undefined && names.has(bound))
        refuseIfHelper(checker.getTypeAtLocation(node.parent).getProperty(bound), node);
      if (!ts.isIdentifier(node) || declares(node)) return;
      const member = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
      const use = member ? node.parent : node;
      const call = use.parent;
      if (!names.has(node.text) || (ts.isCallExpression(call) && call.expression === use)) return;
      const symbol = symbolOf(checker, node);
      if (!member && symbol && spaces.has(symbol)) {
        const keyed =
          (ts.isPropertyAccessExpression(call) && call.expression === node) ||
          (ts.isElementAccessExpression(call) &&
            call.expression === node &&
            stringOf(call.argumentExpression) !== undefined);
        if (!keyed) refuseBinding(node);
        return;
      }
      const argument =
        (ts.isCallExpression(call) || ts.isNewExpression(call)) &&
        call.arguments?.includes(use as ts.Expression) === true;
      if (handed && argument && namesFunction(helpers, symbol)) handed(call);
      else refuseIfHelper(symbol, use);
    });
}

const ITERATING = new Set(["map", "filter", "some", "every", "forEach", "flatMap", "find"]);

function listOf(
  checker: ts.TypeChecker,
  written: ts.Expression | undefined,
  seen: ReadonlySet<ts.Node> = new Set(),
): string[] | undefined {
  if (!written || seen.has(written)) return undefined;
  const next = new Set(seen).add(written);
  const node = bare(written);
  const literal = stringOf(node);
  if (literal !== undefined) return [literal];
  if (ts.isArrayLiteralExpression(node)) return node.elements.length ? stringsOf(node) : [];
  if (ts.isObjectLiteralExpression(node)) {
    const values = node.properties.map((p) => (ts.isPropertyAssignment(p) ? stringOf(p.initializer) : undefined));
    return values.every((v) => v !== undefined) ? (values as string[]) : undefined;
  }
  if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression)) {
    const table = declaredValue(checker, node.expression);
    const init = table && bare(table);
    return init && ts.isObjectLiteralExpression(init) ? listOf(checker, init, next) : undefined;
  }
  if (ts.isIdentifier(node)) return listOf(checker, declaredValue(checker, node), next);
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "filter"
  )
    return listOf(checker, node.expression.expression, next);
  return undefined;
}

function keyNamesOf(checker: ts.TypeChecker, key: ts.Expression): string[] | undefined {
  if (!ts.isIdentifier(key)) return undefined;
  const declared = declarationOf(checker, key);
  if (!declared) return undefined;
  const list = declared.parent;
  if (ts.isVariableDeclarationList(list) && ts.isForOfStatement(list.parent))
    return listOf(checker, list.parent.expression);
  if (ts.isParameter(declared)) {
    const fn = declared.parent;
    const call = fn.parent;
    return fn.parameters[0] === declared &&
      isFunctionValue(fn) &&
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      ITERATING.has(call.expression.name.text)
      ? listOf(checker, call.expression.expression)
      : undefined;
  }
  return listOf(checker, declaredValue(checker, key));
}

function knownPartOf(checker: ts.TypeChecker, key: ts.Expression): string[] {
  const declared = ts.isIdentifier(key) ? declarationOf(checker, key) : undefined;
  const list = declared?.parent;
  if (!list || !ts.isVariableDeclarationList(list) || !ts.isForOfStatement(list.parent)) return [];
  const iterated = bare(list.parent.expression);
  if (!ts.isArrayLiteralExpression(iterated)) return [];
  return iterated.elements.flatMap(
    (e) => (ts.isSpreadElement(e) ? listOf(checker, e.expression) : listOf(checker, e)) ?? [],
  );
}

function isHelperParam(checker: ts.TypeChecker, key: ts.Expression, helpers: Helpers): boolean {
  const declared = ts.isIdentifier(key) ? declarationOf(checker, key) : undefined;
  return (
    declared !== undefined &&
    ts.isParameter(declared) &&
    helpers.get(declared.parent) === declared.parent.parameters.indexOf(declared)
  );
}

const ENV_PROGRAMS = new WeakMap<Tree, ts.Program>();

const envSourcesOf = (tree: Tree): string[] => tree.files.filter(isEnvSource).sort();
const ENV_TEXTS = new WeakMap<Tree, Map<string, string>>();

function envTextsOf(tree: Tree): Map<string, string> {
  const read = ENV_TEXTS.get(tree) ?? tree.read(envSourcesOf(tree));
  ENV_TEXTS.set(tree, read);
  return read;
}

export function envProgramOf(tree: Tree): ts.Program {
  const made = ENV_PROGRAMS.get(tree) ?? textsProgram(envTextsOf(tree));
  ENV_PROGRAMS.set(tree, made);
  return made;
}

function envReadsOf(tree: Tree, unread: string[] = []): Array<[string, string]> {
  const program = envProgramOf(tree);
  const checker = program.getTypeChecker();
  const files = new Map(envSourcesOf(tree).map((file) => [file, sourceIn(program, file)] as const));
  const fileOf = new Map([...files].map(([file, source]) => [source, file] as const));
  const unknown = (node: ts.Node): void => {
    unread.push(`${fileOf.get(node.getSourceFile())} ${node.getText().replace(/\s+/g, "")}`);
  };
  const helpers = helpersOf(
    checker,
    [...files.values()],
    (node, param) =>
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.argumentExpression) &&
      checker.getSymbolAtLocation(node.argumentExpression) === param &&
      isEnvObject(node.expression),
    secretSourceGetsIn(files),
    unknown,
  );
  const found: Array<[string, string]> = [];
  for (const [file, source] of files) {
    const names = new Set<string>();
    const read = (name: string | undefined): void => {
      if (name && ENV_NAME.test(name)) names.add(name);
    };
    const readKey = (key: ts.Expression | undefined, node: ts.Node): void => {
      const literal = stringOf(key);
      if (literal !== undefined) return read(literal);
      if (key && isHelperParam(checker, key, helpers)) return;
      const keys = key && keyNamesOf(checker, key);
      if (keys) return keys.forEach(read);
      if (key) knownPartOf(checker, key).forEach(read);
      unknown(node);
    };
    visit(source, (node) => {
      if (ts.isPropertyAccessExpression(node) && isEnvObject(node.expression) && !isWritten(node)) read(node.name.text);
      else if (ts.isElementAccessExpression(node) && isEnvObject(node.expression) && !isWritten(node))
        readKey(node.argumentExpression, node);
      else if (bindsEnv(checker, node)) (namesTakenFromEnv(node) ?? refuseBinding(node)).forEach(read);
      else if (
        ts.isCallExpression(node) &&
        node.expression.getText() === "Reflect.get" &&
        node.arguments[0] !== undefined &&
        isEnvObject(node.arguments[0])
      )
        unknown(node);
      else if (ts.isCallExpression(node) && callsHelper(checker, helpers, node.expression)) {
        const key = node.arguments[keyAtCall(checker, helpers, node.expression)!];
        const literal = stringOf(key);
        if (literal !== undefined && !ENV_NAME.test(literal)) unknown(node);
        else readKey(key, node);
      }
    });
    for (const name of names) found.push([name, file]);
  }
  return found;
}

function firstFile(pairs: Iterable<[string, string]>): Map<string, string> {
  const found = new Map<string, string>();
  for (const [key, file] of pairs) if (!found.has(key)) found.set(key, file);
  return found;
}

function routeKey(predicate: string | undefined, handle: string, label: string): string {
  if (predicate === undefined) return label;
  const literals = [...new Set([...predicate.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => (m[1] ?? m[2])!))];
  return `match ${handle.split(/[\s(]/)[0]} ${literals.length ? literals.join(" ") : predicate.replace(/\s+/g, " ")}`;
}

const TREE_READS = new WeakMap<Tree, ReadFile>();

export function readFromTree(tree: Tree): ReadFile {
  const known = TREE_READS.get(tree);
  if (known) return known;
  const files = new Set(tree.files);
  const others = new Map<string, string | undefined>();
  const read: ReadFile = (repoPath) => {
    if (!files.has(repoPath)) return undefined;
    const text = envTextsOf(tree).get(repoPath);
    if (text !== undefined) return text;
    if (!others.has(repoPath)) others.set(repoPath, tree.read([repoPath]).get(repoPath));
    return others.get(repoPath);
  };
  TREE_READS.set(tree, read);
  return read;
}

export function routeTextsIn(tree: Tree): Map<string, string> {
  const read = readFromTree(tree);
  return new Map(
    tree.files
      .filter(isRouteSource)
      .sort()
      .flatMap((file) => {
        const text = read(file);
        return text === undefined ? [] : [[file, text] as const];
      }),
  );
}

export function routesOf(texts: Map<string, string>, read: ReadFile): Map<string, string> {
  const pairs: Array<[string, string]> = [];
  for (const [file, body] of texts)
    if (isRouteSource(file))
      for (const table of tablesIn(file, body, read))
        for (const entry of table.entries)
          if (entry.form === "path" || entry.form === "match")
            pairs.push([routeKey(entry.predicate, entry.handle, entry.label), file]);
  return firstFile(pairs);
}

export function routesIn(tree: Tree): Map<string, string> {
  return routesOf(routeTextsIn(tree), readFromTree(tree));
}

export function envReadsIn(tree: Tree): Array<[string, string]> {
  return envReadsOf(tree);
}

export function unreadEnvKeysIn(tree: Tree): string[] {
  const unread: string[] = [];
  envReadsOf(tree, unread);
  return unread;
}

export function envsIn(tree: Tree): Map<string, string> {
  return firstFile(envReadsIn(tree));
}

export const routeShape = (key: string): string =>
  key
    .split("?")[0]!
    .split("/")
    .map((part) => (part.startsWith(":") || part.startsWith("${") ? ":" : part))
    .join("/");

function relaysOf(
  texts: Map<string, string>,
  read: ReadFile,
): {
  routes: string[];
  api: string[];
  plugin: string[];
  relayed: Map<string, string>;
} {
  const routes = [...routesOf(texts, read).keys()];
  const api = agentApi(texts);
  const core = new Map(routes.map((key) => [routeShape(key), `route:${key}`]));
  const relayed = new Map<string, string>();
  for (const key of api) {
    const target = core.get(routeShape(key));
    if (target) relayed.set(`agent-api:${key}`, target);
  }
  const plugin: string[] = [];
  for (const { key, relays } of pluginRoutesOf(pluginServers(texts)).routes) {
    plugin.push(key);
    const target = relays.length === 1 ? core.get(routeShape(relays[0]!)) : undefined;
    if (target) relayed.set(`plugin-route:${key}`, target);
  }
  return { routes, api, plugin, relayed };
}

export function relaysIn(tree: Tree): Map<string, string> {
  return relaysOf(readWalked(tree, tree.files), readFromTree(tree)).relayed;
}

export function pluginRoutesIn(tree: Tree, ledger?: PluginRouteLedger): { routes: PluginRoute[]; stale: string[] } {
  return pluginRoutesOf(pluginServers(readWalked(tree, tree.files)), ledger);
}

function assignmentOf(node: ts.Node): { name: string; value: ts.Expression | undefined } | undefined {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name))
    return { name: node.name.text, value: node.initializer };
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(node.left)
  )
    return { name: node.left.text, value: node.right };
  return undefined;
}

function definedTools(source: ts.SourceFile): Map<string, ts.ObjectLiteralExpression> {
  const defined = new Map<string, ts.ObjectLiteralExpression>();
  const definitionIn = (node: ts.Expression | undefined): ts.ObjectLiteralExpression | undefined => {
    if (!node) return undefined;
    if (bare(node) !== node) return definitionIn(bare(node));
    if (ts.isConditionalExpression(node)) return definitionIn(node.whenTrue) ?? definitionIn(node.whenFalse);
    const arg =
      ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "defineTool"
        ? node.arguments[0]
        : undefined;
    return arg && ts.isObjectLiteralExpression(arg) ? arg : undefined;
  };
  visit(source, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      const returns = returnsOf(node.body);
      const definition = returns.length === 1 ? definitionIn(returns[0]!.expression) : undefined;
      if (definition && !defined.has(node.name.text)) defined.set(node.name.text, definition);
      return;
    }
    const target = assignmentOf(node);
    const definition = target && definitionIn(target.value);
    if (target && definition && !defined.has(target.name)) defined.set(target.name, definition);
  });
  return defined;
}

function toolNameOf(definition: ts.ObjectLiteralExpression, source: ts.SourceFile): string | undefined {
  const name = definition.properties.find((p) => ts.isPropertyAssignment(p) && propertyNameOf(p.name) === "name");
  if (!name || !ts.isPropertyAssignment(name)) return undefined;
  const literal = stringOf(name.initializer);
  if (literal !== undefined) return literal;
  if (!ts.isIdentifier(name.initializer)) return undefined;
  const ident = name.initializer.text;
  let fallback: string | undefined;
  visit(source, (node) => {
    if (
      fallback === undefined &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === ident &&
      node.initializer &&
      ts.isBinaryExpression(node.initializer) &&
      node.initializer.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    )
      fallback = stringOf(node.initializer.right);
  });
  return fallback ?? ident;
}

function actionsOf(definition: ts.ObjectLiteralExpression): string[] {
  let action: ts.Expression | undefined;
  visit(definition, (node) => {
    if (!action && ts.isPropertyAssignment(node) && propertyNameOf(node.name) === "action") action = node.initializer;
  });
  const literals: string[] = [];
  if (action)
    visit(action, (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "Literal"
      ) {
        const value = stringOf(node.arguments[0]);
        if (value !== undefined) literals.push(value);
      }
    });
  return literals;
}

function arraysIn(node: ts.Expression): ts.ArrayLiteralExpression[] {
  if (ts.isArrayLiteralExpression(node)) return [node];
  if (bare(node) !== node) return arraysIn(bare(node));
  if (ts.isConditionalExpression(node)) return [...arraysIn(node.whenTrue), ...arraysIn(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...arraysIn(node.left), ...arraysIn(node.right)];
  return [];
}

function objectsIn(node: ts.Expression): ts.ObjectLiteralExpression[] {
  if (ts.isObjectLiteralExpression(node)) return [node];
  if (bare(node) !== node) return objectsIn(bare(node));
  if (ts.isConditionalExpression(node)) return [...objectsIn(node.whenTrue), ...objectsIn(node.whenFalse)];
  return [];
}

function tools(texts: Map<string, string>): { tools: string[]; actions: string[] } {
  const mark = "const tools = [";
  const { text } = anchor(texts, TOOLS, mark);
  const source = sourceOf(TOOLS, text);
  const parts = [source, ...[...texts].filter(([f]) => f.startsWith(TOOL_PARTS)).map(([f, s]) => sourceOf(f, s))];
  const definedIn = new Map<string, ts.SourceFile>();
  const defined = new Map<string, ts.ObjectLiteralExpression>();
  for (const part of parts)
    for (const [word, definition] of definedTools(part))
      if (!defined.has(word)) {
        defined.set(word, definition);
        definedIn.set(word, part);
      }
  const bound = new Map<string, ts.CallExpression>();
  for (const part of parts)
    visit(part, (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        !bound.has(node.name.text) &&
        node.initializer &&
        ts.isCallExpression(node.initializer) &&
        ts.isIdentifier(node.initializer.expression) &&
        node.initializer.expression.text === "resourceTool"
      )
        bound.set(node.name.text, node.initializer);
    });
  const returned = new Map<string, ts.ObjectLiteralExpression>();
  for (const part of parts)
    visit(part, (node) => {
      if (!ts.isFunctionDeclaration(node) || !node.name || !node.body) return;
      const last = node.body.statements.at(-1);
      if (last && ts.isReturnStatement(last) && last.expression && ts.isObjectLiteralExpression(bare(last.expression)))
        returned.set(node.name.text, bare(last.expression) as ts.ObjectLiteralExpression);
    });
  const declared = new Map<string, ts.Expression[]>();
  visit(source, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      declared.set(node.name.text, [...(declared.get(node.name.text) ?? []), node.initializer]);
  });
  const membersOf = (node: ts.Expression): ts.ObjectLiteralExpression[] => {
    const objects = objectsIn(node);
    if (objects.length) return objects;
    const value = bare(node);
    if (ts.isCallExpression(value) && value.expression.getText() === "Object.fromEntries") return [];
    const [one, ...more] = ts.isIdentifier(value) ? (declared.get(value.text) ?? []) : [];
    if (one && !more.length) return membersOf(one);
    const built =
      ts.isCallExpression(value) && ts.isIdentifier(value.expression) && returned.get(value.expression.text);
    if (built) return [built];
    throw new Error(`${TOOLS}: resourceTool の動き ${node.getText().slice(0, 60)} が読めない形。0 件と読まずに止める`);
  };
  let table: ts.ArrayLiteralExpression | undefined;
  visit(source, (node) => {
    if (
      !table &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "tools" &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    )
      table = node.initializer;
  });
  if (!table) throw new Error(`${TOOLS}: 錨 ${mark} が見つからない。0 件と読まずに止める`);
  const names = new Set<string>();
  const actions = new Set<string>();
  const used = new Set<string>();
  const element = (node: ts.Expression): void => {
    if (ts.isSpreadElement(node)) {
      const spread = node.expression;
      const runtime =
        ts.isCallExpression(spread) &&
        ts.isPropertyAccessExpression(spread.expression) &&
        spread.expression.name.text === "map"
          ? spread.expression.expression
          : spread;
      if (ts.isIdentifier(runtime) && RUNTIME_TOOLS.has(runtime.text)) return;
      const arrays = arraysIn(node.expression);
      if (!arrays.length)
        throw new Error(`${TOOLS}: tools の要素 ${node.getText()} が読めない形。0 件と読まずに止める`);
      for (const array of arrays) for (const item of array.elements) element(item);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "resourceTool"
    ) {
      const name = stringOf(node.arguments[0]);
      if (name === undefined) throw new Error(`${TOOLS}: resourceTool の名前 ${node.getText()} が読めない形`);
      names.add(name);
      const members = node.arguments[1];
      for (const object of members ? membersOf(members) : [])
        for (const member of object.properties) {
          if (ts.isSpreadAssignment(member)) {
            if (member.expression.getText().includes("Object.fromEntries")) continue;
            for (const object of objectsIn(member.expression))
              for (const inner of object.properties) {
                const key = inner.name && propertyNameOf(inner.name as ts.PropertyName);
                if (key) actions.add(`${name}.${key}`);
              }
          } else {
            const key = member.name && propertyNameOf(member.name as ts.PropertyName);
            if (key) actions.add(`${name}.${key}`);
          }
        }
    } else if (ts.isIdentifier(node) && bound.has(node.text)) element(bound.get(node.text)!);
    else if (ts.isIdentifier(node) && defined.has(node.text)) used.add(node.text);
    else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && defined.has(node.expression.text))
      used.add(node.expression.text);
    else if (ts.isConditionalExpression(node)) {
      element(node.whenTrue);
      element(node.whenFalse);
    } else if (ts.isObjectLiteralExpression(node) && node.properties.some(ts.isSpreadAssignment)) {
      for (const member of node.properties) if (ts.isSpreadAssignment(member)) element(member.expression);
    } else
      throw new Error(
        `${TOOLS}: tools の要素 ${node.getText()} は defineTool で作った道具に引き当たらない。0 件と読まずに止める`,
      );
  };
  for (const item of table.elements) element(item);
  for (const word of used) {
    const name = toolNameOf(defined.get(word)!, definedIn.get(word)!);
    if (name) names.add(name);
  }
  for (const [word, definition] of defined) {
    const name = toolNameOf(definition, definedIn.get(word)!);
    if (name && names.has(name)) for (const action of actionsOf(definition)) actions.add(`${name}.${action}`);
  }
  return { tools: nonEmpty(TOOLS, mark, [...names]), actions: nonEmpty(TOOLS, mark, [...actions]) };
}

function agentApi(texts: Map<string, string>): string[] {
  const mark = "const FAMILIES";
  const { text } = anchor(texts, AGENT_API, mark);
  return nonEmpty(
    AGENT_API,
    mark,
    [...text.matchAll(/\{\s*method:\s*"([A-Z|]+)",\s*path:\s*"([^"]+)"/g)].flatMap((m) =>
      methodsOf(m[1]!).map((method) => `${method} ${m[2]}`),
    ),
  );
}

function adminViews(texts: Map<string, string>): string[] {
  const sections = "export const ADMIN_SECTIONS = [";
  const extra = "const ADMIN_VIEWS = new Set([";
  const unread = (node: ts.Node): Error =>
    new Error(`${ADMIN_PAGE}: ${node.getText().slice(0, 60)} は読めない形。0 件と読まずに止める`);
  const valueAt = (mark: string): ts.Expression => {
    const declared = declaredAt(texts, ADMIN_PAGE, mark);
    if (ts.isVariableDeclaration(declared) && declared.initializer) return bare(declared.initializer);
    throw unread(declared);
  };
  const listed = valueAt(sections);
  if (!ts.isArrayLiteralExpression(listed)) throw unread(listed);
  const views = listed.elements.flatMap((section) => {
    if (!ts.isObjectLiteralExpression(section)) throw unread(section);
    const own = section.properties.filter((p) => propertyNameOf(p.name) === "views");
    const [one] = own;
    if (own.length !== 1 || !ts.isPropertyAssignment(one!)) throw unread(section);
    const value = bare(one.initializer);
    if (ts.isArrayLiteralExpression(value)) return listedNames(ADMIN_PAGE, sections, value.elements);
    const [keyed] = ts.isCallExpression(value) && value.expression.getText() === "Object.keys" ? value.arguments : [];
    if (!keyed || !ts.isIdentifier(keyed)) throw unread(section);
    const mark = `const ${keyed.text} = `;
    const table = valueAt(mark);
    if (!ts.isObjectLiteralExpression(table)) throw unread(table);
    return listedNames(ADMIN_PAGE, mark, table.properties, (p) =>
      ts.isPropertyAssignment(p) ? propertyNameOf(p.name) : undefined,
    );
  });
  const set = valueAt(extra);
  const items = ts.isNewExpression(set) && set.expression.getText() === "Set" ? set.arguments?.[0] : undefined;
  if (!items || !ts.isArrayLiteralExpression(items)) throw unread(set);
  const [head, ...tail] = items.elements;
  if (!head || head.getText() !== "...ADMIN_SECTIONS.flatMap((section) => section.views)") throw unread(head ?? set);
  return nonEmpty(ADMIN_PAGE, sections, [...views, ...(tail.length ? listedNames(ADMIN_PAGE, extra, tail) : [])]);
}

function panes(texts: Map<string, string>): Array<[string, string]> {
  anchor(texts, PANE_KINDS, "export function registerPaneKind(");
  const found: Array<[string, string]> = [];
  for (const [file, text] of texts)
    if (isPaneSource(file))
      for (const m of text.matchAll(/registerPaneKind\(\{\s*paramsKey:\s*"([A-Za-z]+)"/g)) found.push([m[1]!, file]);
  if (!found.length) throw new Error(`${PANE_KINDS}: registerPaneKind を呼ぶ枠が 1 つも無い。0 件と読まずに止める`);
  return found;
}

function loopSources(texts: Map<string, string>): string[] {
  const mark = "const SOURCE_ADAPTERS";
  const { text, at } = anchor(texts, LOOP_SOURCES, mark);
  return nonEmpty(
    LOOP_SOURCES,
    mark,
    topLevelPieces(bracketAfter(text, text.indexOf("=", at), "["), ",").flatMap(
      (piece) => /^([A-Za-z]+)Adapter$/.exec(piece)?.[1] ?? [],
    ),
  );
}

function triggers(texts: Map<string, string>): string[] {
  const mark = "interface TriggerBase";
  anchor(texts, TYPES, mark);
  return nonEmpty(
    TYPES,
    mark,
    [...texts]
      .filter(([file]) => file.startsWith("src/") && plain(file))
      .flatMap(([, body]) =>
        [...body.matchAll(/export interface ([A-Z]\w*) extends TriggerBase\b/g)].map((m) => m[1]!),
      ),
  );
}

function sweepers(texts: Map<string, string>): Array<[string, string]> {
  anchor(texts, SWEEPER, "export function createSweeper(");
  const found: Array<[string, string]> = [];
  for (const [file, text] of texts) {
    if (!isSweeperSource(file) || text.includes("function createSweeper(")) continue;
    for (const m of text.matchAll(/\bcreateSweeper\(/g)) {
      const open = m.index + m[0].length - 1;
      const args = text.slice(open, closingBracket(text, open));
      const label = /\blabel:\s*"([^"]+)"/.exec(args)?.[1];
      const before = text.slice(0, m.index);
      const callee = /^\(\s*([A-Za-z_$][\w$]*)\s*[,)]/.exec(args)?.[1];
      const calleeBody = callee
        ? [...before.matchAll(new RegExp(`\\bconst ${callee}\\s*=([^;]*)`, "g"))].at(-1)?.[1]
        : undefined;
      const lease = /leaderLease\.hold\(\s*(?:"([^"]+)"|([A-Z][A-Z0-9_]*))/.exec(calleeBody ?? args);
      const binding = [...before.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\b[^;{]*$/g)].at(-1)?.[1];
      const held = lease ? `lease:${lease[1] ?? lease[2]}` : undefined;
      const key = label ?? held ?? (binding ? `var:${binding}` : undefined);
      if (!key) throw new Error(`${file}: label も lease も変数も無い createSweeper。鍵が読めないので止める`);
      found.push([key, file]);
    }
  }
  if (!found.length) throw new Error(`${SWEEPER}: createSweeper を呼ぶ所が 1 つも無い。0 件と読まずに止める`);
  return found;
}

type Walk = { found: string[]; uncounted: number };
function literalOf(
  checker: ts.TypeChecker,
  node: ts.Expression | undefined,
  seen: ReadonlySet<ts.Node> = new Set(),
  withDefault = true,
): string | undefined {
  if (!node || seen.has(node)) return undefined;
  const literal = stringOf(node);
  if (literal !== undefined) return literal;
  if (
    withDefault &&
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  )
    return literalOf(checker, node.right, seen);
  return ts.isIdentifier(node)
    ? literalOf(checker, declaredValue(checker, node), new Set(seen).add(node), withDefault)
    : undefined;
}

const URL_START = /\b(?:https?|wss):\/\//gi;
const UNREAD = "\u0000";
const AUTHORITY = /^[\w\-.~%!$&'()*+,;=:@[\]\u0000]*/;
const HOST_PLACE = /^(?:\[[0-9a-f:.]*\]|[a-z0-9.-]*)/;
const HOST = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)+|\[[0-9a-f:.]+\])$/;
const DOCUMENT_HOST =
  /^(?:127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|www\.w3\.org)$|(?:^|\.)(?:example\.(?:com|net|org)|example|localhost|local|test|invalid)$/;

function hostsIn(text: string): Array<string | null> {
  const out: Array<string | null> = [];
  for (const m of text.matchAll(URL_START)) {
    const authority = AUTHORITY.exec(text.slice(m.index + m[0].length))![0];
    const place = authority.slice(authority.lastIndexOf("@") + 1).toLowerCase();
    const written = HOST_PLACE.exec(place)![0];
    const host = written.replace(/\.+$/, "");
    if (place[written.length] === UNREAD) out.push(null);
    else if (HOST.test(host) && !DOCUMENT_HOST.test(host)) out.push(host);
  }
  return out;
}

function templateText(checker: ts.TypeChecker, node: ts.TemplateExpression): string {
  return templateFilled(node, (hole) => [literalOf(checker, hole, new Set(), false) ?? UNREAD])[0]!;
}

function isValueScheme(checker: ts.TypeChecker, node: ts.Node): boolean {
  return (
    ts.isTemplateSpan(node) &&
    node.literal.text.startsWith("://") &&
    literalOf(checker, node.expression, new Set(), false) === undefined
  );
}

function outboundHosts(tree: Tree): Walk {
  const program = envProgramOf(tree);
  const checker = program.getTypeChecker();
  const found: string[] = [];
  let uncounted = 0;
  for (const file of envSourcesOf(tree)) {
    const source = sourceIn(program, file);
    if (!source.text.includes("://")) continue;
    visit(source, (node) => {
      if (isValueScheme(checker, node)) uncounted++;
      const literal = ts.isTemplateExpression(node) ? templateText(checker, node) : stringOf(node);
      if (literal !== undefined)
        for (const host of hostsIn(literal))
          if (host === null) uncounted++;
          else found.push(host);
    });
  }
  return { found, uncounted };
}

const CHILD_PROCESS = new Set(["node:child_process", "child_process"]);
const SHELLS = new Set(["exec", "execSync"]);
const SPAWNERS = new Set(["spawn", "spawnSync", "execFile", "execFileSync", ...SHELLS]);

function isPromisify(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && node.text === "promisify";
}

function fromChildProcess(specifier: ts.Node | undefined): boolean {
  return CHILD_PROCESS.has(stringOf(specifier) ?? "");
}

function spawnerName(
  checker: ts.TypeChecker,
  callee: ts.Expression,
  seen: ReadonlySet<ts.Node> = new Set(),
): string | undefined {
  const declared = ts.isIdentifier(callee) ? symbolOf(checker, callee)?.declarations?.[0] : undefined;
  if (!declared || seen.has(declared)) return undefined;
  if (ts.isImportSpecifier(declared)) {
    const name = (declared.propertyName ?? declared.name).text;
    return fromChildProcess(ts.findAncestor(declared, ts.isImportDeclaration)?.moduleSpecifier) && SPAWNERS.has(name)
      ? name
      : undefined;
  }
  const made = ts.isVariableDeclaration(declared) && declared.initializer ? bare(declared.initializer) : undefined;
  return made && ts.isCallExpression(made) && isPromisify(made.expression) && made.arguments[0]
    ? spawnerName(checker, made.arguments[0], new Set(seen).add(declared))
    : undefined;
}

function looseUse(checker: ts.TypeChecker, node: ts.Node): number {
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  )
    return fromChildProcess(node.arguments[0]) ? refuseBinding(node) : 0;
  if (!ts.isIdentifier(node) || !spawnerName(checker, node)) return 0;
  const parent = node.parent;
  const called = (call: ts.Node, callee: ts.Node): boolean => ts.isCallExpression(call) && call.expression === callee;
  if (called(parent, node)) return 0;
  if ((ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) && parent.name === node) return 0;
  if (ts.isCallExpression(parent) && isPromisify(parent.expression)) return 0;
  return 1;
}

function looseIn(checker: ts.TypeChecker, source: ts.SourceFile): number {
  let loose = 0;
  for (const statement of source.statements)
    if (ts.isImportDeclaration(statement)) {
      if (fromChildProcess(statement.moduleSpecifier) && bindsWholeModule(statement)) refuseBinding(statement);
    } else if (rebindsChildProcess(statement)) refuseBinding(statement);
    else visit(statement, (node) => (loose += looseUse(checker, node)));
  return loose;
}

function rebindsChildProcess(statement: ts.Statement): boolean {
  if (ts.isExportDeclaration(statement)) return fromChildProcess(statement.moduleSpecifier);
  return (
    ts.isImportEqualsDeclaration(statement) &&
    ts.isExternalModuleReference(statement.moduleReference) &&
    fromChildProcess(statement.moduleReference.expression)
  );
}

function bindsWholeModule(statement: ts.ImportDeclaration): boolean {
  const clause = statement.importClause;
  return (
    clause?.name !== undefined || (clause?.namedBindings !== undefined && ts.isNamespaceImport(clause.namedBindings))
  );
}

function spawns(tree: Tree): Walk {
  const program = envProgramOf(tree);
  const checker = program.getTypeChecker();
  const files = envSourcesOf(tree).map((file) => sourceIn(program, file));
  const helpers = helpersOf(
    checker,
    files,
    (node, param) =>
      ts.isCallExpression(node) &&
      node.arguments[0] !== undefined &&
      ts.isIdentifier(node.arguments[0]) &&
      checker.getSymbolAtLocation(node.arguments[0]) === param &&
      spawnerName(checker, node.expression) !== undefined,
  );
  const spawner = (callee: ts.Expression): boolean =>
    spawnerName(checker, callee) !== undefined || callsHelper(checker, helpers, callee);
  const found: string[] = [];
  let uncounted = 0;
  for (const source of files) {
    uncounted += looseIn(checker, source);
    visit(source, (node) => {
      if (!ts.isCallExpression(node) || !spawner(node.expression)) return;
      const named = spawnerName(checker, node.expression);
      const binaryAt = node.arguments[named !== undefined ? 0 : keyAtCall(checker, helpers, node.expression)!];
      if (binaryAt && isHelperParam(checker, binaryAt, helpers)) return;
      const binary = SHELLS.has(named ?? "") ? undefined : literalOf(checker, binaryAt);
      if (binary) found.push(binary);
      else uncounted++;
    });
  }
  return { found, uncounted };
}

const IDENTITY_WORDS = new Set([
  "actor",
  "principal",
  "identity",
  "user",
  "owner",
  "clicker",
  "capability",
  "session",
  "token",
  "key",
  "auth",
  "signature",
  "timestamp",
  "sha256",
  "ip",
  "host",
  "forwarded",
]);
const IDENTITY_STANDARD = new Set(["authorization", "proxy-authorization", "cookie", "set-cookie", "forwarded"]);
const X_HEADER = /^x-[a-z0-9-]+$/;
const HEADER_CALLS = new Set(["get", "getAll", "set", "has", "delete", "append"]);
const HEADER_METHODS = new Set(["setHeader", "getHeader", "removeHeader", "hasHeader", "appendHeader"]);

export function bearsIdentity(name: string): boolean {
  return (
    IDENTITY_STANDARD.has(name) ||
    (X_HEADER.test(name) &&
      name
        .split("-")
        .slice(1)
        .some((w) => IDENTITY_WORDS.has(w)))
  );
}

function innerOf(node: ts.Node): ts.Expression[] {
  if (isWrapper(node)) return [node.expression];
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  )
    return [node.right];
  return [];
}

function isHeaders(written: ts.Expression): boolean {
  let node = written;
  for (let inner = innerOf(node); inner.length === 1; inner = innerOf(node)) node = inner[0]!;
  return (
    (ts.isIdentifier(node) && node.text === "headers") ||
    (ts.isPropertyAccessExpression(node) && node.name.text === "headers")
  );
}

function headerObject(literal: ts.ObjectLiteralExpression): boolean {
  let node: ts.Expression = literal;
  while (innerOf(node.parent).includes(node)) node = node.parent as ts.Expression;
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent))
    return parent.initializer === node && propertyNameOf(parent.name) === "headers";
  if (
    ts.isCallExpression(parent) &&
    ts.isPropertyAccessExpression(parent.expression) &&
    parent.expression.name.text === "writeHead"
  )
    return parent.arguments.indexOf(node) >= 1;
  return (
    ts.isNewExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === "Headers" &&
    parent.arguments?.[0] === node
  );
}

function objectNames(node: ts.ObjectLiteralExpression): Array<ts.Expression | string> {
  return node.properties.flatMap((property): Array<ts.Expression | string> => {
    if (ts.isSpreadAssignment(property)) return [property.expression];
    if (!property.name) return [];
    if (ts.isComputedPropertyName(property.name)) return [property.name.expression];
    const written = propertyNameOf(property.name);
    return written === undefined ? [] : [written];
  });
}

function namesHeader(checker: ts.TypeChecker, names: Array<ts.Expression | string | null>): boolean {
  return names.some((name) => {
    const written = (typeof name === "string" ? name : name && literalOf(checker, name))?.toLowerCase();
    return written !== undefined && (X_HEADER.test(written) || IDENTITY_STANDARD.has(written));
  });
}

function bindingNames(node: ts.ObjectBindingPattern): Array<ts.Expression | string | null> {
  return node.elements.map((element) => {
    const name = element.propertyName ?? element.name;
    if (element.dotDotDotToken) return null;
    if (ts.isComputedPropertyName(name)) return name.expression;
    return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : null;
  });
}

function headerNames(checker: ts.TypeChecker, node: ts.Node): Array<ts.Expression | string | null> {
  if (ts.isElementAccessExpression(node) && isHeaders(node.expression)) return [node.argumentExpression];
  if (ts.isPropertyAccessExpression(node) && isHeaders(node.expression)) return [node.name.text];
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { expression: owner, name } = node.expression;
    if ((isHeaders(owner) && HEADER_CALLS.has(name.text)) || HEADER_METHODS.has(name.text))
      return node.arguments[0] ? [node.arguments[0]] : [];
  }
  if (ts.isObjectLiteralExpression(node)) {
    const names = objectNames(node);
    return headerObject(node) || namesHeader(checker, names) ? names : [];
  }
  if (ts.isArrayLiteralExpression(node)) {
    const names = node.elements.map((element) => (ts.isSpreadElement(element) ? element.expression : element));
    return namesHeader(checker, names) ? names : [];
  }
  if (
    ts.isVariableDeclaration(node) &&
    ts.isObjectBindingPattern(node.name) &&
    node.initializer &&
    isHeaders(node.initializer)
  )
    return bindingNames(node.name);
  return [];
}

function identityHeaders(tree: Tree): Walk {
  const program = envProgramOf(tree);
  const checker = program.getTypeChecker();
  const found: string[] = [];
  let uncounted = 0;
  for (const file of envSourcesOf(tree)) {
    const source = sourceIn(program, file);
    const keep = (name: string): void => {
      if (bearsIdentity(name.toLowerCase())) found.push(name.toLowerCase());
    };
    visit(source, (node) => {
      const literal = stringOf(node);
      if (literal !== undefined && X_HEADER.test(literal.toLowerCase())) keep(literal);
      for (const name of headerNames(checker, node)) {
        const written = typeof name === "string" || name === null ? (name ?? undefined) : literalOf(checker, name);
        if (written === undefined) uncounted++;
        else keep(written);
      }
    });
  }
  return { found, uncounted };
}

function dependencies(texts: Map<string, string>): string[] {
  textOf(texts, ROOT_PACKAGE);
  const found: string[] = [];
  for (const [file, text] of texts)
    if (isPackage(file))
      for (const name of Object.keys((JSON.parse(text) as { dependencies?: object }).dependencies ?? {}))
        found.push(name);
  if (!found.length) throw new Error(`${ROOT_PACKAGE}: dependencies が 1 件も無い。0 件と読まずに止める`);
  return found;
}

function readWalked(tree: Tree, files: string[]): Map<string, string> {
  return tree.read(
    [
      ...new Set([
        ...files.filter(
          (f) => isEnvSource(f) || isRouteSource(f) || isPluginServer(f) || isSweeperSource(f) || isPackage(f),
        ),
        ...ANCHORED.filter((f) => files.includes(f)),
        ...files.filter((f) => f.startsWith(TOOL_PARTS) && f.endsWith(".ts")),
      ]),
    ].sort(),
  );
}

export function uncountedIn(tree: Tree): { "outbound-host": number; spawn: number; "identity-header": number } {
  return {
    "outbound-host": outboundHosts(tree).uncounted,
    spawn: spawns(tree).uncounted,
    "identity-header": identityHeaders(tree).uncounted,
  };
}

export const KNOB_GRID = "GRD-9";
export const GRID_KNOB_KINDS: readonly string[] = ["feature-flag", "admin-setting", "user-setting"];
const ON_OFF = ["on", "off"] as const;
const LISTED_SETTINGS: Record<string, readonly [string, string]> = {
  "security-posture": [SECURITY_POSTURE, "export const SECURITY_POSTURES = ["],
  "sharing-posture": [SHARING_POSTURE, "export const SHARING_POSTURES = ["],
};

function unionAfter(texts: Map<string, string>, file: string, mark: string): string[] {
  const declared = declaredAt(texts, file, mark);
  if (!ts.isTypeAliasDeclaration(declared))
    throw new Error(`${file}: 錨 ${mark} の後が型でなく読めない形。0 件と読まずに止める`);
  const members = ts.isUnionTypeNode(declared.type) ? declared.type.types : [declared.type];
  return listedNames(
    file,
    mark,
    members.map((member) => (ts.isLiteralTypeNode(member) ? member.literal : member)),
  );
}

function boundString(node: ts.Expression, name: string, value: string | undefined): string {
  const unfolded = bare(node);
  const literal = stringOf(unfolded);
  if (literal !== undefined) return literal;
  if (ts.isConditionalExpression(unfolded) && ts.isIdentifier(unfolded.condition) && unfolded.condition.text === name)
    return boundString(value ? unfolded.whenTrue : unfolded.whenFalse, name, value);
  if (
    ts.isTemplateExpression(unfolded) &&
    value !== undefined &&
    unfolded.templateSpans.every((span) => ts.isIdentifier(span.expression) && span.expression.text === name)
  )
    return templateFilled(unfolded, () => [value])[0]!;
  throw new Error(`${ADMIN_RESOURCES}: 設定の id ${unfolded.getText()} は読めない形。0 件と読まずに止める`);
}

function adminSettings(texts: Map<string, string>, program: ts.Program): Map<string, string> {
  const mark = "export const ADMIN_RESOURCES";
  anchor(texts, ADMIN_RESOURCES, mark);
  const checker = program.getTypeChecker();
  let list: ts.ArrayLiteralExpression | undefined;
  visit(sourceIn(program, ADMIN_RESOURCES), (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      propertyNameOf(node.name) === "ADMIN_RESOURCES" &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    )
      list = node.initializer;
  });
  if (!list) throw new Error(`${ADMIN_RESOURCES}: 錨 ${mark} の配列が見つからない。0 件と読まずに止める`);
  const out = new Map<string, string>();
  const take = (object: ts.Expression, name: string, value: string | undefined): void => {
    const unfolded = bare(object);
    const id = ts.isObjectLiteralExpression(unfolded) ? propertyOf(unfolded, "id") : undefined;
    if (!id) throw new Error(`${ADMIN_RESOURCES}: id の無い設定 ${unfolded.getText().slice(0, 60)} は読めない形`);
    out.set(boundString(id, name, value), stringOf(propertyOf(unfolded as ts.ObjectLiteralExpression, "kind")) ?? "");
  };
  for (const element of list.elements) {
    if (ts.isObjectLiteralExpression(element)) {
      take(element, "", undefined);
      continue;
    }
    if (ts.isIdentifier(element)) {
      const defined = declarationOf(checker, element)?.initializer;
      if (!defined)
        throw new Error(`${ADMIN_RESOURCES}: 設定 ${element.text} の定義が引き当たらない。0 件と読まずに止める`);
      take(defined, "", undefined);
      continue;
    }
    const call = ts.isSpreadElement(element) ? bare(element.expression) : undefined;
    const map = call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) ? call : undefined;
    const source = map ? bare((map.expression as ts.PropertyAccessExpression).expression) : undefined;
    const named = source && ts.isIdentifier(source) ? declarationOf(checker, source)?.initializer : source;
    const over = named ? bare(named) : undefined;
    const each = map?.arguments[0];
    const param = each && ts.isArrowFunction(each) ? each.parameters[0]?.name : undefined;
    if (!over || !ts.isArrayLiteralExpression(over) || !each || !ts.isArrowFunction(each) || ts.isBlock(each.body))
      throw new Error(`${ADMIN_RESOURCES}: 設定の並びの ${element.getText().slice(0, 60)} は読めない形`);
    if (param && ts.isObjectBindingPattern(param)) {
      const body = bare(each.body);
      const boundId =
        ts.isObjectLiteralExpression(body) &&
        body.properties.some((p) => ts.isShorthandPropertyAssignment(p) && p.name.text === "id") &&
        param.elements.some((p) => !p.propertyName && ts.isIdentifier(p.name) && p.name.text === "id");
      if (!boundId || !ts.isObjectLiteralExpression(body))
        throw new Error(`${ADMIN_RESOURCES}: 設定の並びの ${element.getText().slice(0, 60)} は読めない形`);
      const rowsOf = (array: ts.ArrayLiteralExpression): ts.Expression[] =>
        array.elements.flatMap((row) => {
          if (!ts.isSpreadElement(row)) return [row];
          const spread = bare(row.expression);
          const defined = ts.isIdentifier(spread) ? declarationOf(checker, spread)?.initializer : undefined;
          const inner = defined ? bare(defined) : undefined;
          if (!inner || !ts.isArrayLiteralExpression(inner))
            throw new Error(`${ADMIN_RESOURCES}: 設定の並びの値 ${row.getText()} は読めない形`);
          return rowsOf(inner);
        });
      for (const row of rowsOf(over)) {
        const idOf = ts.isObjectLiteralExpression(row) ? propertyOf(row, "id") : undefined;
        const id = idOf && stringOf(idOf);
        if (id === undefined) throw new Error(`${ADMIN_RESOURCES}: 設定の並びの値 ${row.getText()} は読めない形`);
        out.set(id, stringOf(propertyOf(body, "kind")) ?? "");
      }
      continue;
    }
    if (!param || !ts.isIdentifier(param))
      throw new Error(`${ADMIN_RESOURCES}: 設定の並びの ${element.getText().slice(0, 60)} は読めない形`);
    for (const value of over.elements) {
      const literal = stringOf(value);
      if (literal === undefined && !(ts.isIdentifier(value) && value.text === "undefined"))
        throw new Error(`${ADMIN_RESOURCES}: 設定の並びの値 ${value.getText()} は読めない形`);
      take(each.body, param.text, literal);
    }
  }
  if (!out.size) throw new Error(`${ADMIN_RESOURCES}: 錨 ${mark} の後に面が 1 件も無い。0 件と読まずに止める`);
  return out;
}

function knobsOf(texts: Map<string, string>, program: ts.Program): Map<string, readonly string[] | null> {
  const out = new Map<string, readonly string[] | null>();
  for (const name of propertyKeysAfter(texts, FEATURE_FLAGS, "export const FEATURES = {"))
    out.set(`feature-flag:${name}`, ON_OFF);
  const settings = adminSettings(texts, program);
  for (const [id, kind] of settings) out.set(`admin-setting:${id}`, kind === "boolean" ? ON_OFF : null);
  for (const [id, [file, mark]] of Object.entries(LISTED_SETTINGS)) {
    if (!settings.has(id)) throw new Error(`${ADMIN_RESOURCES}: 設定 ${id} が無い。値の並びを読む先が引き当たらない`);
    out.set(`admin-setting:${id}`, literalsAfter(texts, file, mark));
  }
  out.set("user-setting:model-account", unionAfter(texts, MODEL_ACCOUNT, "export type ModelAccount ="));
  out.set("user-setting:model-key", unionAfter(texts, USER_MODEL_KEYS, "type UserCredentialKind ="));
  return out;
}

export function knobsIn(tree: Tree): Map<string, readonly string[] | null> {
  return knobsOf(readWalked(tree, tree.files), envProgramOf(tree));
}

export function catalog(tree: Tree, unreadEnvKeys: string[] = []): Surface[] {
  const files = tree.files;
  const texts = readWalked(tree, files);
  const out = new Map<string, Surface>();
  const add = (kind: SurfaceKind, key: string): void => {
    out.set(`${kind}:${key}`, { kind, key });
  };
  const { routes, api, plugin, relayed } = relaysOf(texts, readFromTree(tree));
  for (const key of routes) add("route", key);
  for (const key of plugin) if (!relayed.has(`plugin-route:${key}`)) add("plugin-route", key);
  const tooling = tools(texts);
  for (const key of tooling.tools) add("tool", key);
  for (const key of tooling.actions) add("tool-action", key);
  for (const key of api) if (!relayed.has(`agent-api:${key}`)) add("agent-api", key);
  for (const key of literalsAfter(texts, WEB_UI_VIEWS, "const VIEWS = [")) add("web-ui-view", key);
  for (const [key] of panes(texts)) add("web-ui-pane", key);
  for (const key of adminViews(texts)) add("admin-view", key);
  for (const [key] of envReadsOf(tree, unreadEnvKeys)) add("env", key);
  for (const key of objectKeysAfter(texts, OAUTH, "export const PROVIDERS")) add("oauth", key);
  for (const key of literalsAfter(texts, MODELS, "export const MODEL_PROVIDERS = [")) add("model-provider", key);
  for (const key of literalsAfter(texts, CUSTOM_PROVIDERS, "export const CUSTOM_PROVIDER_PROTOCOLS = ["))
    add("custom-protocol", key);
  for (const key of literalsAfter(texts, SANDBOX_NAMES, "export const SANDBOX_BACKEND_NAMES = ["))
    add("sandbox-backend", key);
  for (const key of triggers(texts)) add("trigger", key);
  for (const key of objectKeysAfter(texts, VERIFIERS, "const VERIFIERS")) add("webhook-scheme", key);
  for (const key of loopSources(texts)) add("loop-source", key);
  for (const [key] of sweepers(texts)) add("sweeper", key);
  for (const plugin of [...new Set(files.filter((f) => f.startsWith("plugins/")).map((f) => f.split("/")[1]!))])
    add("plugin", plugin);
  for (const key of outboundHosts(tree).found) add("outbound-host", key);
  for (const key of dependencies(texts)) add("dependency", key);
  for (const key of spawns(tree).found) add("spawn", key);
  for (const key of identityHeaders(tree).found) add("identity-header", key);
  for (const knob of knobsOf(texts, envProgramOf(tree)).keys()) {
    const at = knob.indexOf(":");
    add(knob.slice(0, at) as SurfaceKind, knob.slice(at + 1));
  }
  return [...out.values()];
}

export function fileTree(files: Record<string, string>): Tree {
  return {
    files: Object.keys(files).sort(),
    read: (paths) => new Map(paths.filter((p) => Object.hasOwn(files, p)).map((p) => [p, files[p]!])),
  };
}

export function workTree(root: string): Tree {
  return {
    files: execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\n")
      .filter(isWalked),
    read: (paths) => new Map(paths.map((p) => [p, readFileSync(join(root, p), "utf8")])),
  };
}

export function fileAt(commit: string, at: string, repo: string): string | null {
  const git = (args: string[]): string =>
    execFileSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  if (git(["ls-tree", "--name-only", commit, "--", at]) === "") return null;
  return git(["show", `${commit}:${at}`]);
}

export function gitTree(repo: string, sha: string): Tree {
  const git = (args: string[], input?: string): Buffer =>
    execFileSync("git", args, { cwd: repo, input, maxBuffer: 1024 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
  return {
    files: git(["ls-tree", "-r", "--name-only", sha]).toString("utf8").split("\n").filter(isWalked),
    read: (paths) => {
      const read = new Map<string, string>();
      if (!paths.length) return read;
      const out = git(["cat-file", "--batch"], paths.map((p) => `${sha}:${p}`).join("\n") + "\n");
      let at = 0;
      for (const path of paths) {
        const end = out.indexOf(10, at);
        const head = out.subarray(at, end).toString("utf8");
        at = end + 1;
        if (head.endsWith(" missing")) continue;
        const size = Number(head.split(" ")[2]);
        read.set(path, out.subarray(at, at + size).toString("utf8"));
        at += size + 1;
      }
      return read;
    },
  };
}
