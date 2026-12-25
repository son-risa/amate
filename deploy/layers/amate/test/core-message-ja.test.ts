import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recordKey, routeFiles, shownMessages, translated } from "./core-messages.ts";

const ROUTE_FILE_FLOOR = 91;
const SHOWN_FLOOR = 671;
const UNTRANSLATED_CEILING = 264;

const recorded: string[] = JSON.parse(
  readFileSync(new URL("./core-messages-untranslated.json", import.meta.url), "utf8"),
);

test("the walk reaches every route file and the messages they send, so this gate cannot pass by looking at nothing", () => {
  const files = routeFiles().length;
  const shown = shownMessages().length;
  assert.ok(files >= ROUTE_FILE_FLOOR, `the walk found ${files} route file(s), below the floor of ${ROUTE_FILE_FLOOR}`);
  assert.ok(
    shown >= SHOWN_FLOOR,
    `the walk found ${shown} message(s) a screen shows, below the floor of ${SHOWN_FLOOR}. ` +
      "The web UI shows the first of message, reason and error that a failed response carries (core-fetch.ts); " +
      "the admin shows message and otherwise a fixed sentence of its own (index.html api() and its callers). The " +
      "walk counts that one field per response object, so a code sent beside a message is not counted. If the " +
      "count fell, the fields moved or the walk stopped seeing them.",
  );
});

test("every message a route can hand a screen is translated, or is recorded as not yet translated", () => {
  const missing = shownMessages()
    .filter((message) => !translated(message) && !recorded.includes(recordKey(message)))
    .map(recordKey);
  assert.deepEqual(
    missing,
    [],
    "a route sends this in a message, reason or error field, and a person can read it: the web UI passes it to " +
      "serverText(), the admin surface to its localizer. Add the exact string to plugins/web-ui/src/i18n-ja.ts " +
      "(plugins/web-ui/src/admin/i18n-ja.ts for routes under admin/ or named admin-*), or, if it reaches no person, " +
      "record it in core-messages-untranslated.json and raise UNTRANSLATED_CEILING by one, which shows in review as a raised ceiling.",
  );
});

test("the recorded list only shrinks, and every entry in it is still a message a route sends untranslated", () => {
  assert.ok(
    new Set(recorded).size === recorded.length,
    "core-messages-untranslated.json names an entry more than once; keep one",
  );
  assert.ok(
    recorded.length === UNTRANSLATED_CEILING,
    `core-messages-untranslated.json holds ${recorded.length} entries, but the ceiling is ${UNTRANSLATED_CEILING}. ` +
      "Translate an entry, delete it, and lower the ceiling in the same change; raising it is a reviewable act.",
  );
  const shown = shownMessages();
  const sent = new Set(shown.map(recordKey));
  assert.deepEqual(
    recorded.filter((key) => !sent.has(key)),
    [],
    "these entries name a message no route sends any more; delete them",
  );
  const done = new Set(shown.filter(translated).map(recordKey));
  assert.deepEqual(
    recorded.filter((key) => done.has(key)),
    [],
    "these entries have a Japanese translation now; delete them so the list keeps shrinking",
  );
});
