import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { VirtualConsole } from "jsdom";
import { browserEnv, type BrowserEnv } from "./browser-env.ts";

const domErrors: Error[] = [];
let env: BrowserEnv;
type Module = Awaited<ReturnType<BrowserEnv["vite"]["ssrLoadModule"]>>;
let sent: Module;
let lit: Module;
let host: HTMLElement;
let draw: () => void;
let urls: string[];

const notConnected = (service: string) =>
  Response.json({ error: "not_connected", message: `Connect ${service}` }, { status: 409 });

const listing = async (input: RequestInfo | URL) => {
  urls.push(String(input));
  if (String(input).includes("/api/inbox/outlook/sent")) return notConnected("Outlook");
  const next = String(input).includes("pageToken=");
  return Response.json({
    accountEmail: "sam@example.com",
    accountType: "company",
    messages: [
      {
        id: next ? "older" : "newer",
        threadId: "thread-1",
        to: "Alex",
        subject: "Hello",
        snippet: "A &amp; B",
        sentAt: next ? 1000 : 2000,
      },
    ],
    ...(next ? {} : { nextPageToken: "cursor" }),
  });
};

before(async () => {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => domErrors.push(error));
  env = await browserEnv({ dom: { url: "http://localhost/web-ui/", virtualConsole } });
  await env.vite.ssrLoadModule("/src/shell.ts");
  sent = await env.vite.ssrLoadModule("/src/sent-mail.ts");
  lit = await env.vite.ssrLoadModule("lit");
  host = document.getElementById("main")!;
  draw = () => lit.render(sent.sentMailTpl(draw), host);
});

afterEach(() => {
  sent.resetSentMail();
  urls = [];
});

after(async () => {
  assert.deepEqual(domErrors, []);
  await env.close();
});

test("sent view pages Gmail messages from the account the first page named", async () => {
  urls = [];
  globalThis.fetch = listing;
  await sent.loadSentMail(draw);
  assert.doesNotMatch(urls.at(-1)!, /accountType=/);
  assert.match(host.textContent!, /A & B/);
  assert.equal(host.querySelector("a"), null);
  await sent.loadSentMail(draw, true);
  assert.equal(host.querySelectorAll(".inbox-sent-row").length, 2);
  const sentRow = host.querySelector(".inbox-sent-row")!;
  assert.ok(sentRow.closest(".inbox-item")!.classList.contains("src-gmail"));
  assert.equal(sentRow.querySelector(".inbox-item-glyph svg")!.getAttribute("width"), "14");
  assert.match(urls.at(-1)!, /accountType=company/);
  assert.match(urls.at(-1)!, /pageToken=cursor/);
  assert.equal(host.querySelector(".inbox-sent-more"), null);
});

test("opening a sent email loads its detail and chat and links the matching Google account", async () => {
  urls = [];
  globalThis.fetch = listing;
  await sent.loadSentMail(draw);
  let chatRequest: Record<string, unknown> = {};
  globalThis.fetch = async (input, options) => {
    if (String(input).endsWith("/inbox/sent-chat")) {
      chatRequest = JSON.parse(String(options?.body));
      return Response.json({ item: { id: "company-chat", thread: [] } });
    }
    assert.match(String(input), /accountType=company$/);
    return Response.json({
      id: "newer",
      accountType: "company",
      threadId: "thread-1",
      from: "Sam",
      cc: "",
      body: "Full sent body",
      html: false,
      attachments: [],
    });
  };
  await sent.openSentEmail(
    {
      id: "newer",
      accountType: "company",
      threadId: "thread-1",
      to: "Alex",
      subject: "Hello",
      snippet: "",
      sentAt: 2000,
    },
    draw,
  );
  assert.equal(chatRequest.accountType, "company");
  assert.equal(chatRequest.messageId, "newer");
  lit.render(sent.sentEmailPageTpl(draw, lit.html`<div class="inbox-chat">Assistant</div>`), host);
  assert.equal(host.querySelector(".inbox-context-text")!.textContent, "Full sent body");
  assert.ok(host.querySelector(".pane-head.inbox-item-head"));
  assert.ok(host.querySelector(".inbox-surface.inbox-item-surface"));
  assert.equal(host.querySelector(".inbox-item-thread > .inbox-chat")!.textContent, "Assistant");
  assert.ok(host.querySelector(".inbox-item-thread > .inbox-sent-actions"));
  assert.match(host.querySelector("a")!.href, /authuser=sam%40example.com/);
  (host.querySelector(".context-back") as HTMLButtonElement).click();
  lit.render(sent.sentMailTpl(draw), host);
  assert.equal(host.querySelectorAll(".inbox-sent-row").length, 1);
});

test("a direct link loads an unlisted sent email and its chat", async () => {
  let detailRequest = "";
  let directChatAccountType: unknown;
  globalThis.fetch = async (input, options) => {
    if (String(input).endsWith("/inbox/sent-chat")) {
      directChatAccountType = JSON.parse(String(options?.body)).accountType;
      return Response.json({ item: { id: "chat", thread: [] } });
    }
    detailRequest = String(input);
    assert.equal(new URL(detailRequest, location.origin).searchParams.has("accountType"), false);
    return Response.json({
      accountType: "company",
      id: "unlisted",
      threadId: "thread-unlisted",
      to: "Alex",
      subject: "Direct link",
      snippet: "",
      sentAt: 2000,
      from: "Sam",
      cc: "",
      body: "Loaded without listing",
      html: false,
      attachments: [],
    });
  };
  await sent.openSentEmailById("unlisted", draw);
  assert.match(detailRequest, /\/api\/inbox\/sent\/unlisted$/);
  assert.equal(directChatAccountType, "company");
  lit.render(sent.sentEmailPageTpl(draw), host);
  assert.match(host.textContent!, /Direct link/);
  assert.match(host.textContent!, /Loaded without listing/);
  assert.equal(sent.selectedSentEmail().id, "unlisted");
  lit.render(
    sent.sentEmailPageTpl(
      draw,
      sent.sentChatTpl(draw, (item: { id: string }) => lit.html`<div class="verified-chat">Chat ${item.id}</div>`),
    ),
    host,
  );
  assert.equal(host.querySelector(".inbox-item-thread .verified-chat")!.textContent, "Chat chat");
});

test("a failed sent mail load shows the error and no rows", async () => {
  globalThis.fetch = async () => {
    throw new Error("Connect Google");
  };
  await sent.loadSentMail(draw);
  assert.match(host.querySelector('[role="alert"]')!.textContent!, /Connect Google/);
  assert.equal(host.querySelectorAll(".inbox-sent-row").length, 0);
});

test("sent view asks to connect Gmail or Outlook when neither is connected", async () => {
  globalThis.fetch = async (input) => notConnected(String(input).includes("outlook") ? "Outlook" : "Google");
  await sent.loadSentMail(draw);
  assert.match(
    host.querySelector('[role="alert"]')!.textContent!,
    /Connect Gmail or Outlook in Settings to see sent mail\./,
  );
});

test("sent view switches between Gmail and Outlook and opens Outlook mail through its own path", async () => {
  const requests: string[] = [];
  let outlookChat: Record<string, unknown> = {};
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    requests.push(url);
    if (url.endsWith("/inbox/sent-chat")) {
      outlookChat = JSON.parse(String(options?.body));
      return Response.json({ item: { id: "outlook-chat", thread: [] } });
    }
    const outlook = url.includes("/api/inbox/outlook/sent");
    if (/\/sent\/[^?]/.test(url))
      return Response.json({
        id: "outlook-sent",
        threadId: "conv-1",
        to: "bob@example.com",
        subject: "From Outlook",
        snippet: "",
        sentAt: 3000,
        from: "Info <info@example.co.jp>",
        cc: "",
        body: "Outlook body",
        html: false,
        attachments: [],
        webLink: "https://outlook.office365.com/owa/?ItemID=outlook-sent",
      });
    return Response.json({
      accountEmail: outlook ? "info@example.co.jp" : "old@example.co.jp",
      messages: [
        {
          id: outlook ? "outlook-sent" : "gmail-sent",
          threadId: outlook ? "conv-1" : "thread-old",
          to: "bob@example.com",
          subject: outlook ? "From Outlook" : "From the old Workspace",
          snippet: "",
          sentAt: outlook ? 3000 : 1000,
          ...(outlook ? { webLink: "https://outlook.office365.com/owa/?ItemID=outlook-sent" } : {}),
        },
      ],
    });
  };
  await sent.loadSentMail(draw);
  const chips = [...host.querySelectorAll<HTMLButtonElement>(".inbox-chips .inbox-chip")];
  assert.deepEqual(
    chips.map((chip) => chip.textContent!.trim()),
    ["Gmail", "Outlook"],
  );
  assert.equal(chips[1]!.getAttribute("aria-selected"), "true");
  assert.match(host.textContent!, /From Outlook/);
  assert.doesNotMatch(host.textContent!, /From the old Workspace/);
  assert.ok(host.querySelector(".inbox-sent-row")!.closest(".inbox-item")!.classList.contains("src-outlook"));
  chips[0]!.click();
  assert.match(host.textContent!, /From the old Workspace/);
  assert.doesNotMatch(host.textContent!, /From Outlook/);
  host.querySelectorAll<HTMLButtonElement>(".inbox-chips .inbox-chip")[1]!.click();
  (host.querySelector(".inbox-sent-row") as HTMLButtonElement).click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await sent.openSentEmail(sent.selectedSentEmail(), draw);
  assert.ok(requests.some((url) => url.startsWith("/api/inbox/outlook/sent/outlook-sent")));
  assert.ok(requests.some((url) => url.startsWith("/api/inbox/sent?")));
  assert.equal(outlookChat.provider, "outlook");
  assert.equal(outlookChat.threadId, "conv-1");
  lit.render(sent.sentEmailPageTpl(draw), host);
  assert.ok(host.querySelector(".pane-head")!.classList.contains("src-outlook"));
  assert.equal(host.querySelector("a")!.href, "https://outlook.office365.com/owa/?ItemID=outlook-sent");
  assert.match(host.querySelector("a")!.textContent!, /Open in Outlook/);
});

test("sent view opens on Gmail when it sent last, and shows Outlook alone without a switch", async () => {
  let gmailConnected = true;
  globalThis.fetch = async (input) => {
    const outlook = String(input).includes("/api/inbox/outlook/sent");
    if (!outlook && !gmailConnected) return notConnected("Google");
    const name = outlook ? "Outlook" : "Gmail";
    const message = { id: name, threadId: name, to: "", subject: `From ${name}`, snippet: "" };
    return Response.json({ accountEmail: "", messages: [{ ...message, sentAt: outlook ? 1000 : 3000 }] });
  };
  const shown = () => ({
    chosen: [...host.querySelectorAll(".inbox-chip")].map((chip) => chip.getAttribute("aria-selected")),
    rows: [...host.querySelectorAll(".inbox-sent-row")].map((row) => row.getAttribute("aria-label")),
    alert: host.querySelector('[role="alert"]'),
  });
  await sent.loadSentMail(draw);
  assert.deepEqual(shown(), { chosen: ["true", "false"], rows: ["Open sent email: From Gmail"], alert: null });
  sent.resetSentMail();
  gmailConnected = false;
  await sent.loadSentMail(draw);
  assert.deepEqual(shown(), { chosen: [], rows: ["Open sent email: From Outlook"], alert: null });
});
