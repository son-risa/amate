import { test } from "node:test";
import assert from "node:assert/strict";
import { uploadFailureNote } from "../src/slack/attachments.ts";
import { translator } from "../src/util/i18n.ts";

test("a Slack upload failure in a Japanese deployment carries no English beyond the Slack code and scope", () => {
  const ja = translator("ja");
  const notes = [
    uploadFailureNote({ data: { error: "missing_scope", needed: "files:write" } }, ja),
    uploadFailureNote({ data: { error: "invalid_arguments" } }, ja),
    uploadFailureNote(new Error("socket hang up"), ja),
  ];
  for (const note of notes)
    assert.doesNotMatch(note.replace(/files:write|invalid_arguments|Slack/g, ""), /[A-Za-z]/, note);
  assert.match(notes[0]!, /files:write/);
  assert.match(notes[1]!, /invalid_arguments/);
});
