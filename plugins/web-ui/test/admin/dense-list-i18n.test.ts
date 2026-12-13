import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { startLocalizer } from "../../src/admin/i18n.ts";

const bundle = buildSync({
  stdin: {
    contents: 'export { denseList, segments, table } from "./src/admin/shared.ts"; export { render } from "lit";',
    resolveDir: new URL("../..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  loader: { ".css": "empty" },
  write: false,
  format: "iife",
  globalName: "dense",
  logLevel: "silent",
}).outputFiles[0]!.text;

async function shown(template: string, selector: string, data: unknown): Promise<string[]> {
  const dom = new JSDOM("<!doctype html><html><body><main></main></body></html>", {
    url: "https://admin.test/",
    runScripts: "outside-only",
  });
  dom.window.localStorage.setItem("language", "ja");
  startLocalizer(dom.window as never);
  dom.window.eval(bundle);
  (dom.window as unknown as { __data: unknown }).__data = data;
  dom.window.eval(`dense.render(${template}, document.querySelector("main"))`);
  await new Promise((done) => setTimeout(done, 50));
  return [...dom.window.document.querySelectorAll(selector)].map((el) =>
    (el.textContent ?? "").replace(/\s+/g, " ").trim(),
  );
}

test("a row name that is operator data is left as typed, while the same word as UI copy is translated", async () => {
  const [data, copy] = await shown('dense.denseList(window.__data, (r) => r, () => {}, "empty")', ".dense-name", [
    { id: "a", name: "Errors", raw: true },
    { id: "b", name: "Errors" },
  ]);
  assert.equal(copy, "エラー", "the UI-copy row is the control: if it stays English the localizer never ran");
  assert.equal(
    data,
    "Errors",
    "a cron titled Errors rendered as エラー. The history list puts cron titles, message text, environment " +
      "names and scope ids in the same span as UI labels, so a row whose name is operator data must mark " +
      "itself raw and the list must opt that span out of the localizer",
  );
});

test("a table cell that is operator data opts out the same way as a list row", async () => {
  const [data, copy] = await shown('dense.table(["Name"], window.__data, "empty")', "td", [
    [{ text: "Errors", raw: true }],
    ["Errors"],
  ]);
  assert.equal(copy, "エラー", "the UI-copy cell is the control: if it stays English the localizer never ran");
  assert.equal(data, "Errors", "a scope, model or person named Errors rendered as エラー in an admin table");
});

test("a preview joined from operator text and UI copy translates only the UI copy", async () => {
  const [text] = await shown("dense.segments(window.__data)", "main", [
    ["ops", true],
    ["Run test", false],
    ["Run test", true],
  ]);
  assert.equal(
    text,
    "ops · 試験を実行 · Run test",
    "the cron list joined the scope, the status and the first line of the cron's action into one string with " +
      '" · ", and the localizer translates each segment, so an action that reads "Run test" rendered as ' +
      "試験を実行. Operator text must sit in its own opted-out element; only the UI segment may translate",
  );
});
