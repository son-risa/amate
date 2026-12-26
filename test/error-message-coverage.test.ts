import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { ERROR_MESSAGES } from "../src/util/error-messages.ts";

const ROOT = join(import.meta.dirname, "..");
const SENT_CODES_FLOOR = 1000;

type Sent = { site: string; code: string; explained: boolean };

function sentCodes(): Sent[] {
  const sent: Sent[] = [];
  const files = readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" }).filter(
    (path) => path.endsWith(".ts") && !path.endsWith(".d.ts"),
  );
  for (const path of files) {
    const file = join(ROOT, "src", path);
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const body = ts.isCallExpression(node) ? node.arguments[2] : undefined;
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "sendJson" &&
        body &&
        ts.isObjectLiteralExpression(body)
      ) {
        const named = new Map<string, ts.Node>();
        for (const property of body.properties)
          if (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)))
            named.set(property.name.text, property);
        const error = named.get("error");
        if (error && ts.isPropertyAssignment(error) && ts.isStringLiteralLike(error.initializer)) {
          const code = error.initializer.text;
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          sent.push({
            site: `${relative(ROOT, file)}:${line}`,
            code,
            explained: named.has("message") || Object.hasOwn(ERROR_MESSAGES, code),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return sent;
}

test("the walk reaches the error codes src sends, so the gate below cannot pass by seeing none", () => {
  const sent = sentCodes();
  assert.ok(
    sent.length >= SENT_CODES_FLOOR,
    `the walk found ${sent.length} sendJson call(s) with a literal error code, below the floor of ${SENT_CODES_FLOOR}`,
  );
  assert.ok(sent.some((entry) => entry.code === "not_found" && entry.explained));
});

test("an error code sent without a message has a sentence in the error-message dictionary", () => {
  const unexplained = sentCodes().filter((entry) => !entry.explained);
  assert.deepEqual(
    unexplained.map((entry) => `${entry.site} ${entry.code}`),
    [],
    "add a sentence for the code to src/util/error-messages.ts and its Japanese to src/util/i18n-ja.ts, or send a message with it",
  );
});

test("every sentence in the error-message dictionary has a Japanese translation", async () => {
  const { ja } = await import("../src/util/i18n-ja.ts");
  assert.deepEqual(
    Object.entries(ERROR_MESSAGES).filter(([, sentence]) => !Object.hasOwn(ja, sentence)),
    [],
  );
});
