import assert from "node:assert/strict";
import test from "node:test";
import { seededAppPage } from "./seeded-app-page.ts";

const page = await seededAppPage("todos", "ja");

test("the to-dos app speaks Japanese when its frame is Japanese", () => {
  assert.equal(page.title, "やること");
  assert.equal(page.querySelector("h1")!.textContent, "たまっていることを片づけましょう");
  assert.ok(page.querySelector(".todos-status")!.textContent!.includes("「やること」を開いてください"));
});
