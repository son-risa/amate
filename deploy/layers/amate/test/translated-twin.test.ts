import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

const LABELLERS = ["effortLabel"];

function tracked(): string[] {
  return execFileSync("git", ["ls-files"], { cwd: REPO, encoding: "utf8" }).split("\n");
}

function sources(): string[] {
  return tracked().filter(
    (f) => f.startsWith("plugins/") && f.endsWith(".ts") && !f.endsWith(".d.ts") && !f.includes("/test/"),
  );
}

function declarationOf(source: string, called: string): string {
  const at = source.search(new RegExp(`\\b(?:const|let|function)\\s+${called}\\b`));
  if (at === -1) return "";
  const isFunction = /^\s*function\b/.test(source.slice(at));
  let body = at;
  if (isFunction) {
    let depth = 0;
    for (let i = at; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")" && (depth -= 1) === 0) {
        body = source.indexOf("=>", i) >= 0 && source.indexOf("=>", i) < source.indexOf("{", i) ? i : i;
        break;
      }
    }
    let brace = -1;
    let typeDepth = 0;
    for (let i = body; i < source.length; i += 1) {
      const c = source[i]!;
      if (c === "{") {
        if (typeDepth === 0 && !/[:<,|&]\s*$/.test(source.slice(Math.max(0, i - 40), i))) {
          brace = i;
          break;
        }
        typeDepth += 1;
      } else if (c === "}") typeDepth -= 1;
    }
    if (brace === -1) return "";
    let depth2 = 0;
    for (let i = brace; i < source.length; i += 1) {
      if (source[i] === "{") depth2 += 1;
      else if (source[i] === "}" && (depth2 -= 1) === 0) return source.slice(at, i + 1);
    }
    return source.slice(at);
  }
  let depth = 0;
  for (let i = at; i < source.length; i += 1) {
    const c = source[i]!;
    if ("{[(".includes(c)) depth += 1;
    else if ("}])".includes(c)) depth -= 1;
    else if (c === ";" && depth === 0) return source.slice(at, i);
  }
  return source.slice(at);
}

function definitionsOf(name: string): string[] {
  const pattern = new RegExp(`^\\s*(?:export\\s+)?function\\s+${name}\\s*\\(`, "m");
  return sources().filter((file) => pattern.test(readFileSync(join(REPO, file), "utf8")));
}

test("a function that turns a value into copy the reader sees exists once, not once per language", () => {
  assert.ok(
    sources().length >= 204,
    `only ${sources().length} sources walked, down from the 204 this layer holds. A floor set far below what the walk returns lets the walk shrink without anyone seeing it — which is how this same gate went from 366 files to 198 while its message said it had widened.`,
  );
  for (const name of LABELLERS) {
    const homes = definitionsOf(name);
    assert.deepEqual(
      homes.length,
      1,
      `${name} is defined in ${homes.length} places: ${homes.join(", ")}. Two definitions of the same labeller is how this layer used to carry a translated one beside upstream's English one, and how a new import silently picked the English half. The floor cannot see it — t() is inside the helper, so no call-site count moves.`,
    );
  }
});

test("the one definition routes its copy through t(), so the label follows the reader's language", () => {
  for (const name of LABELLERS) {
    const [home] = definitionsOf(name);
    assert.ok(home, `${name} has no definition; the walk has lost it or it was retired without dropping this row`);
    const source = readFileSync(join(REPO, home!), "utf8");
    const at = source.search(new RegExp(`^\\s*(?:export\\s+)?function\\s+${name}\\s*\\(`, "m"));
    const open = source.indexOf("{", source.indexOf("(", at));
    let depth = 0;
    let close = open;
    for (; close < source.length; close += 1) {
      if (source[close] === "{") depth += 1;
      else if (source[close] === "}" && (depth -= 1) === 0) break;
    }
    const body = source.slice(open, close + 1);
    assert.ok(body.length > 10 && body.length < 2000, `${home}: could not read ${name}'s body (${body.length} chars)`);
    const reaches =
      /\bt\(/.test(body) ||
      [...body.matchAll(/([A-Z][A-Z0-9_]*|[a-z][\w$]*)\s*[[(.]/g)]
        .map((m) => m[1]!)
        .some((called) => /\bt\(/.test(declarationOf(source, called)));
    assert.ok(
      reaches,
      `${home} defines ${name} without reaching t(). A labeller that returns a load-time constant renders English whichever language the reader asked for.`,
    );
  }
});
