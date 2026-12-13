import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  base64ToBytes,
  base64ToText,
  bytesToBase64,
  insertIntoDraft,
  insertSpoken,
  pasteAttachesFiles,
  pasteChipLabel,
  textToBase64,
} from "../src/paste-text.ts";

test("text round-trips through base64, including multi-byte characters", () => {
  for (const text of ["plain ascii", "emoji 🎉 and accents éàü", "日本語のテキスト", "x".repeat(200_000)]) {
    assert.equal(base64ToText(textToBase64(text)), text);
  }
});

test("textToBase64 matches btoa for ascii", () => {
  assert.equal(textToBase64("hello"), btoa("hello"));
});

test("bytesToBase64 handles buffers larger than one chunk", () => {
  const bytes = new Uint8Array(0x8000 * 2 + 17).map((_, i) => i % 256);
  const decoded = atob(bytesToBase64(bytes));
  assert.equal(decoded.length, bytes.length);
  assert.equal(decoded.charCodeAt(0x8000 + 3), bytes[0x8000 + 3]);
});

test("base64ToBytes strips a data-URL prefix", () => {
  const b64 = btoa("hi");
  assert.deepEqual(base64ToBytes(`data:text/plain;base64,${b64}`), base64ToBytes(b64));
});

test("pasteChipLabel formats character counts", () => {
  assert.equal(pasteChipLabel(950), "Pasted text · 950 chars");
  assert.equal(pasteChipLabel(4200), "Pasted text · 4.2k chars");
  assert.equal(pasteChipLabel(9980), "Pasted text · 10k chars");
  assert.equal(pasteChipLabel(123_456), "Pasted text · 123k chars");
});

test("insertIntoDraft appends to an empty draft without padding", () => {
  assert.deepEqual(insertIntoDraft("", "pasted", null), { draft: "pasted", cursor: 6 });
});

test("insertIntoDraft pads with newlines so text never glues onto words", () => {
  const { draft, cursor } = insertIntoDraft("before after", "pasted", 6);
  assert.equal(draft, "before\npasted\n after");
  assert.equal(draft.slice(cursor - 6, cursor), "pasted");
});

test("insertIntoDraft skips padding at existing newlines", () => {
  assert.equal(insertIntoDraft("line\n", "pasted", 5).draft, "line\npasted");
});

test("insertIntoDraft treats an out-of-range cursor as end", () => {
  assert.equal(insertIntoDraft("draft", "pasted", 99).draft, "draft\npasted");
  assert.equal(insertIntoDraft("draft", "pasted", -1).draft, "draft\npasted");
});

function files(...types: string[]): Array<{ type: string; name: string }> {
  return types.map((type) => ({ type, name: "image.png" }));
}

test("a paste carrying text beside images, as Office copies a text box, pastes the text", () => {
  assert.equal(pasteAttachesFiles(files("image/png"), "売上は前年比 120%"), false);
  assert.equal(pasteAttachesFiles(files("image/png", "image/jpeg"), "x".repeat(5000)), false);
});

test("a paste attaches its files when it has no text or carries a file that is not an image", () => {
  assert.equal(pasteAttachesFiles(files("image/png"), ""), true);
  assert.equal(pasteAttachesFiles(files("image/png"), " \n\t"), true);
  assert.equal(pasteAttachesFiles(files("application/pdf"), "report.pdf"), true);
  assert.equal(pasteAttachesFiles(files("image/png", "application/pdf"), "report"), true);
  assert.equal(pasteAttachesFiles(files(""), "notes"), true);
});

test("a paste whose text is the names of its files, as Finder copies image files, attaches the files", () => {
  const shot = { type: "image/png", name: "スクリーンショット 2026-10-15 9.41.20.png" };
  assert.equal(pasteAttachesFiles([shot], shot.name), true);
  assert.equal(pasteAttachesFiles([shot], `${shot.name}\n`), true);
  assert.equal(pasteAttachesFiles([{ type: "image/jpeg", name: "photo.jpg" }, shot], shot.name), true);
  assert.equal(pasteAttachesFiles([shot], "スクリーンショット"), false);
  const photo = { type: "image/jpeg", name: "photo.jpg" };
  assert.equal(pasteAttachesFiles([shot, photo], `${shot.name}\r${photo.name}`), true);
  assert.equal(pasteAttachesFiles([shot, photo], `${shot.name}\n${photo.name}\n`), true);
  assert.equal(pasteAttachesFiles([shot, photo], `${shot.name}\r\n${photo.name}`), true);
  assert.equal(pasteAttachesFiles([shot, photo], `${shot.name}\n売上は前年比 120%`), false);
});

test("a paste whose text is only web or file addresses, as a browser copies an image, attaches the files", () => {
  assert.equal(pasteAttachesFiles(files("image/png"), "https://example.com/chart.png"), true);
  assert.equal(pasteAttachesFiles(files("image/png"), "http://example.com/a.png\nfile:///Users/someone/b.png"), true);
  assert.equal(pasteAttachesFiles(files("image/png"), "todo:check"), false);
  assert.equal(pasteAttachesFiles(files("image/png"), "https://example.com/chart.png\nこのグラフを見て"), false);
});

test("a paste with no files never attaches", () => {
  assert.equal(pasteAttachesFiles(files(), ""), false);
  assert.equal(pasteAttachesFiles(files(), "hello"), false);
});

test("the composer decides a paste's files with pasteAttachesFiles before the long-text path", () => {
  const composer = readFileSync(new URL("../src/composer.ts", import.meta.url), "utf8");
  const start = composer.indexOf("async function onComposerPaste");
  assert.ok(start >= 0);
  const paste = composer.slice(start, composer.indexOf("async function onFilesSelected", start));
  const collect = /const files = [^;]*;/.exec(paste)?.[0] ?? "";
  assert.match(collect, /\.filter\(\(item\) => item\.kind === "file"\)/);
  assert.doesNotMatch(collect, /image/);
  const decide = paste.indexOf("pasteAttachesFiles(files, text)");
  assert.ok(decide >= 0);
  assert.ok(decide < paste.indexOf("LARGE_PASTE_CHARS"));
});

test("insertSpoken joins dictated text to the words around the cursor with single spaces", () => {
  assert.deepEqual(insertSpoken("", "hello there", null), { draft: "hello there", cursor: 11 });
  assert.deepEqual(insertSpoken("before after", "spoken", 6), { draft: "before spoken after", cursor: 13 });
  assert.deepEqual(insertSpoken("beforeafter", "spoken", 6), { draft: "before spoken after", cursor: 13 });
  assert.deepEqual(insertSpoken("line\n", "spoken", null), { draft: "line\nspoken", cursor: 11 });
});
