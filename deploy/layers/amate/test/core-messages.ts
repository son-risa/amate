import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ja as adminJa } from "../../../../plugins/web-ui/src/admin/i18n-ja.ts";
import { ja as webJa } from "../../../../plugins/web-ui/src/i18n-ja.ts";

const REPO = new URL("../../../../", import.meta.url);
export const ROUTES = new URL("src/api/routes/", REPO);
export const SHOWN_FIELDS = ["message", "reason", "error", "invalid"];
export const ADMIN_SHOWN_FIELDS = ["message"];

export function routeFiles(): URL[] {
  const found: URL[] = [];
  const walk = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(child);
    }
  };
  walk(ROUTES);
  return found;
}

function relative(file: URL): string {
  return fileURLToPath(file).slice(fileURLToPath(ROUTES).length);
}

export function readsAdminDictionary(path: string): boolean {
  return path.startsWith("admin/") || path.startsWith("admin-");
}

export type Shown = { file: string; text: string };

type Bindings = { values: Map<string, ts.Expression[]>; imports: Map<string, { from: URL; name: string }> };

const bindingsByFile = new Map<string, Bindings>();

function bindingsOf(file: URL): Bindings {
  const known = bindingsByFile.get(file.href);
  if (known) return known;
  const source = ts.createSourceFile(file.pathname, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found: Bindings = { values: new Map(), imports: new Map() };
  const bind = (name: string, value: ts.Expression): void => {
    found.values.set(name, [...(found.values.get(name) ?? []), value]);
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isIdentifier(node.name) && node.initializer)
      bind(node.name.text, node.initializer);
    else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left)
    )
      bind(node.left.text, node.right);
    else if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.startsWith(".") &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    )
      for (const element of node.importClause.namedBindings.elements)
        found.imports.set(element.name.text, {
          from: new URL(node.moduleSpecifier.text, file),
          name: (element.propertyName ?? element.name).text,
        });
    ts.forEachChild(node, visit);
  };
  visit(source);
  bindingsByFile.set(file.href, found);
  return found;
}

export function shownMessages(): Shown[] {
  const shown = new Map<string, Shown>();
  for (const file of routeFiles()) {
    const path = relative(file);
    const source = ts.createSourceFile(path, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const followed = new Set<string>();
    const follow = (name: string, from: URL): void => {
      const key = from.href + "\0" + name;
      if (followed.has(key)) return;
      followed.add(key);
      const bindings = bindingsOf(from);
      for (const value of bindings.values.get(name) ?? []) take(value, from);
      const imported = bindings.imports.get(name);
      if (imported) follow(imported.name, imported.from);
    };
    const take = (e: ts.Expression, from: URL): void => {
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
        if (/[A-Za-z]/.test(e.text)) shown.set(path + "\0" + e.text, { file: path, text: e.text });
      } else if (ts.isIdentifier(e)) follow(e.text, from);
      else if (ts.isConditionalExpression(e)) {
        take(e.whenTrue, from);
        take(e.whenFalse, from);
      } else if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) take(e.expression, from);
      else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
        take(e.left, from);
        take(e.right, from);
      }
    };
    const fields = readsAdminDictionary(path) ? ADMIN_SHOWN_FIELDS : SHOWN_FIELDS;
    const visit = (node: ts.Node): void => {
      if (ts.isObjectLiteralExpression(node)) {
        const named = new Map<string, ts.Expression>();
        for (const prop of node.properties) {
          if (ts.isPropertyAssignment(prop))
            named.set(prop.name.getText().replace(/^["']|["']$/g, ""), prop.initializer);
          else if (ts.isShorthandPropertyAssignment(prop)) named.set(prop.name.text, prop.name);
        }
        const first = fields.find((field) => named.has(field));
        if (first) take(named.get(first)!, file);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return [...shown.values()].sort((a, b) => a.file.localeCompare(b.file) || a.text.localeCompare(b.text));
}

const CHROME_ONLY_MAX_LENGTH = Number(
  /const CHROME_ONLY_MAX_LENGTH = (\d+);/.exec(
    readFileSync(new URL("plugins/web-ui/src/admin/i18n.ts", REPO), "utf8"),
  )?.[1],
);

export function translated({ file, text }: Shown): boolean {
  if (readsAdminDictionary(file)) return Object.hasOwn(adminJa, text) && text.length > CHROME_ONLY_MAX_LENGTH;
  return Object.hasOwn(webJa, text);
}

export function recordKey({ file, text }: Shown): string {
  return file + ": " + text;
}
