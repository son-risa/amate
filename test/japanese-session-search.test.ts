import { test } from "node:test";
import assert from "node:assert/strict";
import { searchSessionItems } from "../src/sessions/history-search.ts";
import { storedItem } from "../src/sessions/items.ts";

const said = (text: string) => [
  storedItem({ kind: "UserMessage", text }, { sessionId: "s1", seq: 1, createdAt: 1_700_000_000_000 }),
];

test("a word inside a Japanese sentence finds the message and anchors its excerpt", () => {
  for (const query of ["会議", "10時", "明日 会議", "amate", "qm", "mate"])
    assert.equal(searchSessionItems(said("明日の会議は10時から、新しいAMATEとqmの話です"), query).length, 1, query);
  const [hit] = searchSessionItems(said(`${"前置き ".repeat(300)}見積もりの締切は金曜`), "締切");
  assert.match(hit!, /締切は金曜/);
});
