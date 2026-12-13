import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { harness, SESSION } from "./deep-link-boot-fixture.ts";
import { item } from "./item-fixture.ts";

const css = readFileSync(new URL("../src/shell.css", import.meta.url), "utf8");

const said = (seq: number, text: string, author: { name?: string; authorId?: string }, extra = {}) =>
  item("UserMessage", {
    seq,
    createdAt: 1000 * (seq + 1),
    text,
    author: author.authorId ?? null,
    body: { overheard: true, ts: `${seq + 1}.000000`, ...(author.name ? { name: author.name } : {}), ...extra },
  });

async function rendered(entries: unknown[], principalId?: string) {
  const h = await harness({
    path: `/s/${SESSION.id}`,
    listSessions: [SESSION],
    items: entries,
    ...(principalId ? { principalId } : {}),
  });
  h.releaseSessions();
  await h.boot();
  await h.sessionsReady();
  const rows = [...document.querySelectorAll<HTMLElement>(".message-stack > .user-row")];
  const row = (text: string) =>
    rows.find(
      (candidate) => candidate.querySelector<HTMLElement & { content: string }>("qm-markdown")?.content === text,
    )!;
  return { h, rows, row };
}

test("in a group chat, the viewer's messages stay on the right and other people's sit on the left under their name", async () => {
  const { h, rows, row } = await rendered([
    item("UserMessage", { seq: 0, createdAt: 1000, text: "古い発言" }),
    said(1, "自分の発言", { authorId: "tester" }),
    said(2, "大文字の自分の発言", { authorId: "TESTER" }),
    said(3, "別の人の発言", { name: "Name member", authorId: "member" }),
    said(4, "名前の無い人の発言", { authorId: "nameless@example.com" }),
    item("AgentMessage", { seq: 5, createdAt: 6000, text: "AI の答え" }),
  ]);
  try {
    assert.equal(rows.length, 5);
    for (const own of ["古い発言", "自分の発言", "大文字の自分の発言"]) {
      assert.equal(row(own).classList.contains("other-speaker"), false, own);
      assert.equal(row(own).querySelector(".speaker-label"), null, own);
    }
    assert.equal(row("別の人の発言").classList.contains("other-speaker"), true);
    assert.equal(row("別の人の発言").querySelector(".speaker-label span[title]")?.getAttribute("title"), "Name member");
    assert.equal(row("名前の無い人の発言").classList.contains("other-speaker"), true);
    assert.equal(
      row("名前の無い人の発言").querySelector(".speaker-label span[title]")?.getAttribute("title"),
      "nameless@example.com",
    );
    assert.equal(document.querySelectorAll(".message-stack > .assistant-row").length, 1);
    assert.equal(document.querySelector(".message-stack > .assistant-row .speaker-label"), null);
  } finally {
    await h.close();
  }
});

test("the viewer is told apart by the id their sign-in is linked to as well as by the sign-in itself", async () => {
  const { h, row } = await rendered(
    [
      said(0, "正準の id の発言", { authorId: "Canonical@example.com" }),
      said(1, "別名の発言", { authorId: "tester" }),
      said(2, "別の人の発言", { name: "Name member", authorId: "member" }),
    ],
    "canonical@example.com",
  );
  try {
    assert.equal(row("正準の id の発言").classList.contains("other-speaker"), false);
    assert.equal(row("別名の発言").classList.contains("other-speaker"), false);
    assert.equal(row("別の人の発言").classList.contains("other-speaker"), true);
  } finally {
    await h.close();
  }
});

test("another person's attachments sit on the left with their message, and the viewer's stay on the right", async () => {
  const pdf = { attachments: [{ name: "資料.pdf", mimetype: "application/pdf", sizeBytes: 10 }] };
  const { h, row } = await rendered([
    said(0, "自分の資料", { authorId: "tester" }, pdf),
    said(1, "別の人の資料", { name: "Name member", authorId: "member" }, pdf),
  ]);
  try {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    const gallery = (text: string) => row(text).querySelector<HTMLElement>(":scope > .attachment-gallery")!;
    assert.equal(getComputedStyle(gallery("自分の資料")).alignItems, "flex-end");
    assert.equal(getComputedStyle(gallery("別の人の資料")).alignItems, "flex-start");
    assert.equal(getComputedStyle(row("別の人の資料")).alignItems, "flex-start");
    const files = (text: string) => gallery(text).firstElementChild as HTMLElement;
    assert.equal(getComputedStyle(files("自分の資料")).justifyContent, "flex-end");
    assert.equal(getComputedStyle(files("別の人の資料")).justifyContent, "flex-start");
  } finally {
    await h.close();
  }
});

test("another person's message put into a running turn sits on the left under their name, with its time", async () => {
  const tool = (seq: number) => [
    item("ToolCall", {
      seq,
      createdAt: seq * 1000,
      turnId: "run",
      tool: "execute",
      callId: String(seq),
      body: { command: "ls" },
    }),
    item("ToolResult", {
      seq: seq + 1,
      createdAt: (seq + 1) * 1000,
      turnId: "run",
      tool: "execute",
      callId: String(seq),
      body: { code: 0, stdout: "ok" },
    }),
  ];
  const { h } = await rendered([
    item("UserMessage", { seq: 0, createdAt: 0, turnId: "run", text: "最初の頼み", author: "tester" }),
    ...tool(1),
    item("SteeringMessage", {
      seq: 3,
      createdAt: 3000,
      turnId: "run",
      text: "割り込みます",
      author: "member",
      body: { name: "Name member" },
    }),
    ...tool(4),
    item("AgentMessage", { seq: 6, createdAt: 6000, turnId: "run", text: "Done" }),
  ]);
  try {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    const steer = document.querySelector<HTMLElement>(".inline-steer .user-row")!;
    assert.equal(steer.classList.contains("other-speaker"), true);
    assert.equal(steer.querySelector(".speaker-label span[title]")?.getAttribute("title"), "Name member");
    assert.equal(steer.querySelector<HTMLElement & { content: string }>("qm-markdown")?.content, "割り込みます");
    assert.notEqual(getComputedStyle(steer.querySelector<HTMLElement>(".message-meta")!).justifyContent, "flex-end");
  } finally {
    await h.close();
  }
});
