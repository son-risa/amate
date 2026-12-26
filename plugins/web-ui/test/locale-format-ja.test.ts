import assert from "node:assert/strict";
import { test } from "node:test";
import { createInboxFixture } from "./inbox-composer-fixture.ts";

test("dates follow the app's language, whatever language the browser asks for", async (t) => {
  const f = await createInboxFixture();
  t.after(() => f.close());
  const { refreshLanguage, locale } = await f.vite.ssrLoadModule("/src/i18n.ts");
  const { formatMessageTime } = await f.vite.ssrLoadModule("/src/message-time.ts");
  const sent = new Date(2026, 8, 14, 15, 5).getTime();
  const now = new Date(2026, 8, 21, 19, 13).getTime();
  const shown = (browser: string, app: string | null) => {
    Object.defineProperty(globalThis.navigator, "language", { value: browser, configurable: true });
    if (app) globalThis.localStorage.setItem("language", app);
    else globalThis.localStorage.removeItem("language");
    refreshLanguage();
    return [formatMessageTime(sent, now).replace("\u202f", " "), locale()];
  };
  assert.deepEqual(shown("en-US", "ja"), ["9月14日 15:05", "ja"]);
  assert.deepEqual(shown("ja-JP", "en"), ["Sep 14 3:05 PM", "en"]);
  assert.deepEqual(shown("en-GB", null), ["14 Sept 15:05", "en-GB"]);
  assert.deepEqual(shown("fr-FR", null), ["Sep 14 3:05 PM", "en"]);
});
