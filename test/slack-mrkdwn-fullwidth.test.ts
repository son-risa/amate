import { test } from "node:test";
import assert from "node:assert/strict";
import { toSlackMrkdwn } from "../src/slack/lib.ts";

test("toSlackMrkdwn ends a bare URL at full-width punctuation but keeps kanji in the path", () => {
  assert.equal(
    toSlackMrkdwn("エラーの詳細（https://example.com/s/1）。もう一度"),
    "エラーの詳細（<https://example.com/s/1>）。もう一度",
  );
  assert.equal(
    toSlackMrkdwn("https://ja.wikipedia.org/wiki/日本 を見て"),
    "<https://ja.wikipedia.org/wiki/日本> を見て",
  );
  assert.equal(
    toSlackMrkdwn("https://ja.wikipedia.org/wiki/佐々木〜ｱｲ を見て"),
    "<https://ja.wikipedia.org/wiki/佐々木〜ｱｲ> を見て",
  );
});
