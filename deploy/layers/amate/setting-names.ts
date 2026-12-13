import ts from "typescript";
import { bare, sourceIn, stringOf } from "./program.ts";
import { anchor, catalog, declaredAt, envProgramOf, type SurfaceKind, type Tree } from "./surfaces.ts";

const CONFIG_STORES = "src/resolution/config-store.ts";
const QM_CONFIG = "cli/src/config.ts";
const SETTING_KINDS = new Set<SurfaceKind>(["env", "admin-setting", "feature-flag", "user-setting"]);

export function configNamesIn(tree: Tree): string[] {
  const texts = tree.read([CONFIG_STORES, QM_CONFIG].filter((f) => tree.files.includes(f)));
  const stores = declaredAt(texts, CONFIG_STORES, "const CONFIG_STORE_TABLES");
  const table = ts.isVariableDeclaration(stores) && stores.initializer ? bare(stores.initializer) : undefined;
  if (!table || !ts.isObjectLiteralExpression(table))
    throw new Error(`${CONFIG_STORES}: CONFIG_STORE_TABLES がオブジェクトでなく読めない形。0 件と読まずに止める`);
  const tables = table.properties.map((p) => (ts.isPropertyAssignment(p) ? stringOf(p.initializer) : undefined));
  if (!tables.length || tables.some((t) => t === undefined))
    throw new Error(`${CONFIG_STORES}: CONFIG_STORE_TABLES の表の名が読めない。0 件と読まずに止める`);
  anchor(texts, QM_CONFIG, "export interface QmConfig {");
  const program = envProgramOf(tree);
  const checker = program.getTypeChecker();
  const module = checker.getSymbolAtLocation(sourceIn(program, QM_CONFIG));
  const symbol = module && checker.getExportsOfModule(module).find((s) => s.name === "QmConfig");
  const declarations = symbol?.declarations ?? [];
  if (declarations.length > 1)
    throw new Error(`${QM_CONFIG}: 型 QmConfig の宣言が ${declarations.length} つある。欄を数え漏らさずに止める`);
  const declared = declarations[0];
  if (!symbol || !declared || !ts.isInterfaceDeclaration(declared) || !declared.members.length)
    throw new Error(`${QM_CONFIG}: QmConfig の欄が読めない。0 件と読まずに止める`);
  const fields: string[] = [];
  const unreadable = (type: ts.Type, why = checker.typeToString(type)) =>
    new Error(`${QM_CONFIG}: 型 ${why} が読めない形。欄を数え漏らさずに止める`);
  const inLib = (d: ts.Declaration) => program.isSourceFileDefaultLibrary(d.getSourceFile());
  const holdsAll = (type: ts.Type) => {
    for (const d of type.symbol?.declarations ?? []) {
      if (ts.isInterfaceDeclaration(d))
        for (const t of d.heritageClauses?.flatMap((c) => c.types) ?? [])
          if (checker.getTypeAtLocation(t).flags & ts.TypeFlags.Any) throw unreadable(type, t.getText());
      if (ts.isInterfaceDeclaration(d) || ts.isTypeLiteralNode(d))
        for (const m of d.members)
          if (m.name && ts.isComputedPropertyName(m.name)) {
            const key = checker.getTypeAtLocation(m.name.expression).flags;
            if (!(key & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.UniqueESSymbol)))
              throw unreadable(type, m.getText());
          }
    }
  };
  const walk = (type: ts.Type, prefix: string, path: ts.Type[]): void => {
    if (type.flags & ts.TypeFlags.Any) throw unreadable(type);
    if (path.includes(type)) return;
    const next = [...path, type];
    if (type.isUnion()) return type.types.forEach((t) => walk(t, prefix, next));
    if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection))) return;
    const alias = type.aliasSymbol?.declarations?.some(inLib) ? type.aliasSymbol.name : undefined;
    const argument = alias && type.aliasTypeArguments?.[alias === "Record" ? 1 : 0];
    if (argument && ["Record", "Partial", "Required", "Readonly"].includes(alias)) return walk(argument, prefix, next);
    if (checker.isArrayType(type) || checker.isTupleType(type))
      return checker.getTypeArguments(type as ts.TypeReference).forEach((t) => walk(t, prefix, next));
    if (type.getCallSignatures().length || type.getConstructSignatures().length) return;
    for (const part of type.isIntersection() ? [type, ...type.types] : [type]) holdsAll(part);
    for (const info of checker.getIndexInfosOfType(type)) walk(info.type, prefix, next);
    for (const property of checker.getPropertiesOfType(type)) {
      if (property.declarations?.some(inLib)) throw unreadable(type);
      const name = prefix + property.name;
      if (!fields.includes(name)) fields.push(name);
      walk(checker.getNonNullableType(checker.getTypeOfSymbol(property)), `${name}.`, next);
    }
  };
  walk(checker.getDeclaredTypeOfSymbol(symbol), "", []);
  return [...tables.map((t) => `config-store:${t}`), ...fields.sort().map((f) => `qm-config:${f}`)];
}

export function settingNamesIn(tree: Tree, unreadEnvKeys: string[] = []): string[] {
  return [
    ...catalog(tree, unreadEnvKeys)
      .filter((s) => SETTING_KINDS.has(s.kind))
      .map((s) => `${s.kind}:${s.key}`),
    ...configNamesIn(tree),
  ].sort();
}
