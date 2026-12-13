import { join } from "node:path";
import ts from "typescript";

export const PROGRAM_ROOT = "/tree";
const LIB = new Map<string, ts.SourceFile | undefined>();

export const MODULES: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
};

export function programOver(
  files: readonly string[],
  read: (path: string) => string | undefined,
  roots: readonly string[],
  libs: ts.CompilerOptions = { lib: ["lib.es5.d.ts"] },
): ts.Program {
  const options: ts.CompilerOptions = { ...libs, ...MODULES, types: [], strict: true, noEmit: true };
  const host = ts.createCompilerHost(options);
  const libSource = host.getSourceFile.bind(host);
  const known = new Set(files);
  const dirs = new Set(
    files.flatMap((f) =>
      f
        .split("/")
        .slice(0, -1)
        .map((_, i, a) => a.slice(0, i + 1).join("/")),
    ),
  );
  const inTree = (name: string) =>
    name.startsWith(`${PROGRAM_ROOT}/`) ? name.slice(PROGRAM_ROOT.length + 1) : undefined;
  const text = (name: string) => {
    const path = inTree(name);
    return path !== undefined && known.has(path) ? read(path) : undefined;
  };
  host.fileExists = (name) => (inTree(name) === undefined ? ts.sys.fileExists(name) : text(name) !== undefined);
  host.readFile = (name) => (inTree(name) === undefined ? ts.sys.readFile(name) : text(name));
  host.directoryExists = (dir) =>
    dir === PROGRAM_ROOT || dirs.has(inTree(dir) ?? "") || (inTree(dir) === undefined && ts.sys.directoryExists(dir));
  host.getSourceFile = (name, version) => {
    if (inTree(name) === undefined) {
      if (!LIB.has(name)) LIB.set(name, libSource(name, version));
      return LIB.get(name);
    }
    const body = text(name);
    return body === undefined ? undefined : ts.createSourceFile(name, body, version, true, ts.ScriptKind.TS);
  };
  return ts.createProgram(
    roots.map((r) => join(PROGRAM_ROOT, r)),
    options,
    host,
  );
}

export function sourceIn(program: ts.Program, file: string): ts.SourceFile {
  const source = program.getSourceFile(join(PROGRAM_ROOT, file));
  if (!source) throw new Error(`${file}: 型の検査の木に入らない。0 件と読まずに止める`);
  return source;
}

export function textsProgram(texts: Map<string, string>): ts.Program {
  const files = [...texts.keys()];
  return programOver(files, (path) => texts.get(path), files);
}

const SYMBOLS = new WeakMap<ts.TypeChecker, Map<ts.Node, ts.Symbol | undefined>>();

export function symbolOf(checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined {
  let known = SYMBOLS.get(checker);
  if (!known) SYMBOLS.set(checker, (known = new Map()));
  if (!known.has(node)) known.set(node, boundSymbol(checker, node));
  return known.get(node);
}

function boundSymbol(checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined {
  const symbol =
    ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
  if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias)) return symbol;
  const aliased = checker.getAliasedSymbol(symbol);
  return aliased.declarations?.length ? aliased : symbol;
}

export function declarationOf(
  checker: ts.TypeChecker,
  at: ts.Identifier,
): ts.ParameterDeclaration | ts.VariableDeclaration | undefined {
  const declared = symbolOf(checker, at)?.valueDeclaration;
  return declared && (ts.isParameter(declared) || ts.isVariableDeclaration(declared)) && ts.isIdentifier(declared.name)
    ? declared
    : undefined;
}

export function sourceOf(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

export function visit(node: ts.Node, see: (node: ts.Node) => void): void {
  see(node);
  node.forEachChild((child) => visit(child, see));
}

export function returnsOf(body: ts.Node): ts.ReturnStatement[] {
  const found: ts.ReturnStatement[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isReturnStatement(node)) found.push(node);
    if (!ts.isFunctionLike(node)) node.forEachChild(walk);
  };
  body.forEachChild(walk);
  return found;
}

export function stringOf(node: ts.Node | undefined): string | undefined {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}

export function stringsOf(list: ts.Expression): string[] | undefined {
  const node = bare(list);
  const items = ts.isArrayLiteralExpression(node) ? node.elements.map((e) => stringOf(e)) : [];
  return items.length && items.every((v) => v !== undefined) ? (items as string[]) : undefined;
}

export function templateFilled(node: ts.TemplateExpression, valuesOf: (hole: ts.Expression) => string[]): string[] {
  return node.templateSpans.reduce(
    (shapes, span) => {
      const values = valuesOf(span.expression);
      return shapes.flatMap((shape) => values.map((v) => shape + v + span.literal.text));
    },
    [node.head.text],
  );
}

export function propertyNameOf(name: ts.PropertyName | ts.BindingName | undefined): string | undefined {
  return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
}

export function isWrapper(
  node: ts.Node,
): node is
  ts.ParenthesizedExpression | ts.AsExpression | ts.TypeAssertion | ts.SatisfiesExpression | ts.NonNullExpression {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

export function bare(node: ts.Expression): ts.Expression {
  return isWrapper(node) ? bare(node.expression) : node;
}

export function routeMapped(
  expression: ts.Expression,
  unread: (node: ts.Node) => Error,
): { routes: ts.Expression; browser: ts.Expression | undefined } | undefined {
  if (
    !ts.isCallExpression(expression) ||
    !ts.isPropertyAccessExpression(expression.expression) ||
    expression.expression.name.text !== "map"
  )
    return undefined;
  const [mapper, ...rest] = expression.arguments;
  const arrow = mapper && ts.isArrowFunction(mapper) ? mapper : undefined;
  const body = arrow && !ts.isBlock(arrow.body) ? bare(arrow.body) : undefined;
  const [param] = arrow ? arrow.parameters : [];
  const [first, ...fields] = body && ts.isObjectLiteralExpression(body) ? body.properties : [];
  const browser = fields.map((field) =>
    ts.isPropertyAssignment(field) && propertyNameOf(field.name) === "browser" ? field.initializer : undefined,
  );
  if (
    rest.length ||
    !param ||
    !first ||
    !ts.isSpreadAssignment(first) ||
    first.expression.getText() !== param.name.getText() ||
    browser.length > 1 ||
    browser.includes(undefined)
  )
    throw unread(expression);
  return { routes: expression.expression.expression, browser: browser[0] };
}

export function isFunctionValue(node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression {
  return node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

export function methodsOf(raw: string): string[] {
  return raw.split("|");
}

export function objectStrings(node: ts.ObjectLiteralExpression): Map<string, string> {
  const strings = new Map<string, string>();
  for (const property of node.properties)
    if (ts.isPropertyAssignment(property)) {
      const key = propertyNameOf(property.name);
      const value = stringOf(property.initializer);
      if (key && value !== undefined) strings.set(key, value);
    }
  return strings;
}

export const isLiteral = (node: ts.Expression): boolean => ts.isStringLiteralLike(node) || ts.isNumericLiteral(node);

export function propertyOf(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const property of object.properties)
    if (ts.isPropertyAssignment(property) && propertyNameOf(property.name) === name) return property.initializer;
  return undefined;
}

export function mappedNames(fn: ts.Node | undefined): { names: string[]; slot: string } | undefined {
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return undefined;
  const call = fn.parent;
  const slot = fn.parameters[0]?.name;
  if (
    !call ||
    !ts.isCallExpression(call) ||
    call.arguments[0] !== fn ||
    !ts.isPropertyAccessExpression(call.expression) ||
    !["map", "flatMap"].includes(call.expression.name.text) ||
    !slot ||
    !ts.isIdentifier(slot)
  )
    return undefined;
  const names = stringsOf(call.expression.expression);
  return names && { names, slot: slot.text };
}

export function isWritten(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isDeleteExpression(parent)) return true;
  return (
    ts.isBinaryExpression(parent) &&
    parent.left === node &&
    parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

export function declaredValue(checker: ts.TypeChecker, at: ts.Identifier): ts.Expression | undefined {
  const declaration = declarationOf(checker, at);
  if (
    !declaration ||
    !ts.isVariableDeclaration(declaration) ||
    !ts.isVariableDeclarationList(declaration.parent) ||
    declaration.getSourceFile().isDeclarationFile ||
    (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) !== 0
  )
    return undefined;
  const statement = declaration.parent.parent;
  const constant = (declaration.parent.flags & ts.NodeFlags.Const) !== 0;
  return constant && ts.isVariableStatement(statement) && !isMutated(checker, statement.parent, symbolOf(checker, at)!)
    ? declaration.initializer
    : undefined;
}

const MUTATING = new Set(["push", "unshift", "splice"]);

function isMutated(checker: ts.TypeChecker, scope: ts.Node, symbol: ts.Symbol): boolean {
  let mutated = false;
  visit(scope, (node) => {
    const called =
      ts.isPropertyAccessExpression(node) &&
      MUTATING.has(node.name.text) &&
      ts.isCallExpression(node.parent) &&
      node.parent.expression === node;
    const written = (ts.isElementAccessExpression(node) || ts.isPropertyAccessExpression(node)) && isWritten(node);
    const assigned =
      ts.isCallExpression(node) && node.expression.getText() === "Object.assign" ? node.arguments[0] : undefined;
    const accessed =
      called || written ? (node as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression : undefined;
    const target = assigned ?? accessed;
    const root = target && bare(target);
    if (root && ts.isIdentifier(root) && symbolOf(checker, root) === symbol) mutated = true;
  });
  return mutated;
}
