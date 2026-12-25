import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { REPO } from "./route-tables.ts";

const skip = existsSync(join(REPO, "node_modules", "typescript", "package.json"))
  ? false
  : "run `npm ci` first: this gate reads declarations with the TypeScript parser rather than a regex, because a hand-written scan of quotes cannot tell a string from a line comment or a regular expression literal";

function screens(): string[] {
  return execFileSync("git", ["ls-files", "plugins", "src"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .filter((name) => name.endsWith(".ts") && !name.includes("i18n-ja") && !name.includes("/test/"));
}

function bakedIn(source: string, name: string): number[] {
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const found: number[] = [];
  const evaluatesAtLoad = (node: ts.Node): boolean => {
    if (
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessor(node)
    )
      return false;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t") return true;
    return node.getChildren(tree).some(evaluatesAtLoad);
  };
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!declaration.initializer) continue;
      if (evaluatesAtLoad(declaration.initializer))
        found.push(tree.getLineAndCharacterOfPosition(declaration.getStart(tree)).line + 1);
    }
  }
  return found;
}

test("a translation is looked up when the screen renders, never baked in when the module loads", { skip }, () => {
  const names = screens();
  assert.ok(names.length > 0, "git ls-files found no sources; the walk has lost them");
  const offenders = names.flatMap((name) =>
    bakedIn(readFileSync(join(REPO, name), "utf8"), name).map((line) => `${name}:${line}`),
  );
  assert.deepEqual(
    offenders,
    [],
    "a t() call sits in a module-level declaration, so it runs once when the file loads and the reader keeps the language that happened to be current then. Switching language leaves the string behind, and nothing else notices: the floor still counts the call, the catalog still holds the key, and the type checker is happy. Make it a function and call it where the screen is built. Upstream has turned three of these from functions into constants across two syncs, so this is a shape to expect rather than a one-off. This walk reads the file's top-level statements, so a declaration nested inside a top-level `if` would not be seen; there are none today, and widening the walk is cheap when one appears. It also matches the name `t` rather than what `t` is bound to, so a module that aliases it would pass unseen; an independent scan of all 594 files, covering both local bindings and `import { t as … }`, found none",
  );
});
