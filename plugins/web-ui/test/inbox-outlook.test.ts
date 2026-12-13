import assert from "node:assert/strict";
import { test } from "node:test";
import { createInboxFixture } from "./inbox-composer-fixture.ts";

const entry = (over: Record<string, unknown> = {}) => ({
  id: "outlook-1",
  loopId: "inbox-outlook",
  dedupeKey: "conv-1",
  source: "outlook",
  state: "held",
  sourceAt: 1000,
  updatedAt: 1000,
  thread: [],
  proposal: { by: "agent", at: 1000, data: { body: "Yes, by Friday." } },
  sourcePayload: {
    title: "Quote",
    from: "Ada",
    fromDetail: "ada@example.com",
    snippet: "Can you send the quote by Friday?",
    externalUrl: "https://outlook.office.com/mail/id/m1",
    outlook: {
      conversationId: "conv-1",
      messageId: "m1",
      subject: "Quote",
      to: ["ada@example.com"],
      cc: ["bob@example.com"],
    },
  },
  ...over,
});

test("an Outlook item is mail: it fills the reply's recipients and subject from the message, opens in Outlook, and lists under Email", async () => {
  const f = await createInboxFixture();
  try {
    await f.vite.ssrLoadModule("/src/shell.ts");
    const inbox = await f.vite.ssrLoadModule("/src/inbox.ts");
    const { render } = await f.vite.ssrLoadModule("lit");
    const item = inbox.toInboxItem(entry());
    assert.equal(item.source, "outlook");
    assert.equal(item.status, "open");
    assert.deepEqual(item.outlook.to, ["ada@example.com"]);

    render(inbox.draftMessageTpl(item), f.host);
    const draft = f.host.querySelector(".inbox-draft")!;
    assert.ok(draft.classList.contains("email"));
    assert.match(f.host.querySelector(".inbox-external-link")!.textContent!, /Open in Outlook/);
    assert.equal(
      f.host.querySelector(".inbox-external-link")!.getAttribute("href"),
      "https://outlook.office.com/mail/id/m1",
    );
    assert.match(f.host.querySelector(".inbox-draft-headers-peek")!.textContent!, /ada@example\.com · Quote/);

    inbox.resetInboxState();
    inbox.inboxState.items = [
      item,
      inbox.toInboxItem(
        entry({
          id: "slack-1",
          source: "slack",
          sourcePayload: { from: "Sam", snippet: "hi", slack: { channelId: "D1", ts: "1.0" } },
        }),
      ),
    ];
    assert.deepEqual(
      inbox.itemsFor("gmail", "open").map((i: { id: string }) => i.id),
      ["outlook-1"],
    );

    assert.equal(inbox.toInboxItem(entry({ state: "actioned" })).status, "sent");
  } finally {
    await f.close();
  }
});

test("an Outlook conversation the owner answered shows as replied in Outlook, and a leftover calendar item shows as a plain item", async () => {
  const f = await createInboxFixture();
  try {
    await f.vite.ssrLoadModule("/src/shell.ts");
    const inbox = await f.vite.ssrLoadModule("/src/inbox.ts");
    const { render } = await f.vite.ssrLoadModule("lit");
    const replied = inbox.toInboxItem(
      entry({ state: "dismissed", actionKind: "replied", actionResult: "Sent it", actedAt: Date.now() - 60_000 }),
    );
    assert.equal(replied.status, "replied");
    render(inbox.handledNoteTpl(replied), f.host);
    assert.match(f.host.textContent!, /You replied in Outlook 1m ago/);

    const leftover = inbox.toInboxItem(
      entry({
        id: "calendar-1",
        loopId: "inbox-calendar",
        dedupeKey: "event-1",
        source: "outlook-calendar",
        state: "actioned",
        actionKind: "accept",
        proposal: { by: "human", at: 1000, data: { answer: "accept", comment: "" } },
        sourcePayload: { title: "Weekly sync", calendar: { messageId: "m1", eventId: "event-1" } },
      }),
    );
    assert.equal(leftover.source, "generic");
    render(inbox.draftMessageTpl(leftover), f.host);
    render(inbox.handledNoteTpl(leftover), f.host);
    assert.equal(f.host.querySelector(".inbox-draft-body"), null);
  } finally {
    await f.close();
  }
});
