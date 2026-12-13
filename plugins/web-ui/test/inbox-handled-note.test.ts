import assert from "node:assert/strict";
import { test } from "node:test";
import { createInboxFixture } from "./inbox-composer-fixture.ts";

const closed = (actionKind: string, actedAt: number | null = Date.now() - 3 * 60_000) => ({
  id: `item-${actionKind}`,
  loopId: "inbox-gmail",
  dedupeKey: "thread-1",
  source: "gmail",
  state: "dismissed",
  actionKind,
  ...(actedAt === null ? {} : { actedAt }),
  sourceAt: 1000,
  updatedAt: 1000,
  thread: [],
  sourcePayload: { title: "Deck", from: "Ada", snippet: "Thanks!" },
});

test("a closed item's note puts the time where the reader's language puts it", async () => {
  const f = await createInboxFixture();
  try {
    await f.vite.ssrLoadModule("/src/shell.ts");
    const inbox = await f.vite.ssrLoadModule("/src/inbox.ts");
    const { refreshLanguage } = await f.vite.ssrLoadModule("/src/i18n.ts");
    const { render } = await f.vite.ssrLoadModule("lit");
    globalThis.localStorage.setItem("language", "ja");
    refreshLanguage();
    try {
      render(inbox.handledNoteTpl(inbox.toInboxItem(closed("dismissed"))), f.host);
      assert.match(f.host.textContent ?? "", /3 分前 に見送り/);
      render(inbox.handledNoteTpl(inbox.toInboxItem(closed("dismissed", null))), f.host);
      assert.match(f.host.textContent ?? "", /見送り/);
      assert.doesNotMatch(f.host.textContent ?? "", /に見送り/);
    } finally {
      globalThis.localStorage.removeItem("language");
      refreshLanguage();
    }
  } finally {
    await f.close();
  }
});
