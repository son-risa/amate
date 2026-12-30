import "./support/auto-fake-sprites.ts";
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isUserItem, type Item } from "../src/sessions/items.ts";
import { isTerminal } from "../src/runs/run-store.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { gatedSse, sse, textReplyEvents } from "./support/gateway-stream.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";

const { built, signed } = signedServer("shared-speaker", {
  config: { memoryCapture: "off", securityScreen: "off", maxAttempts: 1, openaiApiKey: "plain-openai-test" },
  app: { agent: undefined },
});

before(async () => {
  built.runtime.start();
  await seedMembers(built.app, [testMember("owner", "Owner"), testMember("member", "Name member")]);
  await built.principalLinks.link({ principalId: "tester", canonicalId: "member", evidence: "t", linkedBy: "t" });
});

test("PRM-331: a shared web conversation records who wrote every message, and the screen puts the viewer's own on the right and other people's on the left under their name", async (t) => {
  const prompts: string[] = [];
  let next: (() => Response) | undefined;
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const host = new URL(url instanceof Request ? url.url : String(url)).hostname;
    if (host === "127.0.0.1" || host === "localhost") return real(url, init);
    if (host !== "api.anthropic.com" && host !== "api.openai.com") return new Response("closed", { status: 503 });
    const body = JSON.parse(String(init?.body ?? "{}")) as Json;
    if (!body.tools?.length) return sse(textReplyEvents("aside"));
    prompts.push(JSON.stringify(body.messages));
    const respond = next;
    next = undefined;
    return respond ? respond() : sse(textReplyEvents("answered"));
  });

  const threadRef = `web:owner:${randomUUID()}`;
  const internal = (...ids: string[]) => ids.map((externalId) => ({ externalId, type: "internal" as const }));
  const request = (person: string, text: string, conversation: Json) => ({
    surface: "web",
    actor: { externalId: person },
    conversation,
    text,
    origin: { kind: "human" },
  });
  const group = { kind: "group", channelRef: threadRef, threadRef, audience: internal("owner", "member") };
  const submit = async (person: string, text: string, conversation: Json = group) => {
    const body = { ...request(person, text, conversation), async: true };
    const res = await signed(person, "POST", "/v1/turns", body);
    assert.ok(res.status === 202 || res.status === 200, JSON.stringify(res.json));
    return res.json.runId as string | undefined;
  };
  const finished = async (runId: string) => {
    await settle(async () => isTerminal((await built.runs.get(runId))!.status));
    return (await built.runs.get(runId))!;
  };

  await finished((await submit("owner", "opening", { kind: "dm", threadRef, audience: internal("owner") }))!);
  const { id } = (await built.sessions.getByThread(threadRef))!;
  const joined = await signed("owner", "POST", `/v1/sessions/${id}/participants`, {
    principalId: "owner",
    memberIds: ["member"],
    audience: ["member"],
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.json));
  const items = () => built.sessions.getItems(id);
  const recorded = async (text: string) => {
    const found = (await items()).filter((item) => isUserItem(item) && item.text === text);
    return found.map((item) => [item.kind, item.author, item.body.name]);
  };

  const plain = await submit("member", "no mention of the AI");
  if (plain) await finished(plain);
  await settle(async () => (await recorded("no mention of the AI")).length > 0, 5_000).catch(() => {});
  assert.deepEqual(await recorded("no mention of the AI"), [["UserMessage", "member", "Name member"]]);

  next = () =>
    new Response('{"type":"error","error":{"type":"invalid_request_error","message":"no"}}', { status: 400 });
  const failed = await finished((await submit("owner", "@QM this one fails"))!);
  assert.equal(failed.status, "failed");
  assert.deepEqual(await recorded("@QM this one fails"), [["UserMessage", "owner", "Owner"]]);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  next = () => gatedSse(textReplyEvents("first"), gate);
  const seen = prompts.length;
  const live = (await submit("owner", "@QM start"))!;
  await settle(() => prompts.length > seen);
  const steer = async (person: string, text: string, withRequest: boolean) => {
    const res = await signed(person, "POST", `/v1/runs/${live}/signal`, {
      kind: "steer",
      text,
      ...(withRequest ? { request: request(person, text, group) } : {}),
    });
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  await steer("member", "with a request", true);
  await steer("member", "without a request", false);
  await steer("tester", "from the linked sign-in", true);
  release();
  assert.equal((await finished(live)).status, "done");
  assert.deepEqual(await recorded("@QM start"), [["UserMessage", "owner", "Owner"]]);
  const steered = ["with a request", "without a request", "from the linked sign-in"];
  for (const text of steered)
    assert.deepEqual(await recorded(text), [["SteeringMessage", "member", "Name member"]], text);
  for (const text of steered) assert.ok(prompts.at(-1)!.includes(`This message is from @Name member.\\n${text}`), text);

  await finished((await submit("owner", "@QM and after"))!);
  for (const text of steered)
    assert.ok(prompts.at(-1)!.includes(`This message is from @Name member.\\n${text}`), `replayed ${text}`);

  const status = await signed("tester", "GET", "/v1/user-model-auth/status?principalId=tester");
  assert.equal(status.status, 200, JSON.stringify(status.json));
  assert.equal(status.json.principalId, "member");

  const webUi = new URL("../plugins/web-ui/", import.meta.url);
  const home = process.cwd();
  process.chdir(webUi.pathname);
  t.after(() => process.chdir(home));
  const { harness, SESSION } = await import(new URL("test/deep-link-boot-fixture.ts", webUi).href);
  const css = readFileSync(new URL("src/shell.css", webUi), "utf8");
  const page = globalThis as unknown as Json;
  const screen = async (entries: unknown[]) => {
    const h = await harness({
      path: `/s/${SESSION.id}`,
      listSessions: [SESSION],
      items: entries,
      principalId: status.json.principalId,
    });
    h.releaseSessions();
    await h.boot();
    await h.sessionsReady();
    const style = page.document.createElement("style");
    style.textContent = css;
    page.document.head.append(style);
    const row = (text: string): Json =>
      ([...page.document.querySelectorAll(".user-row")] as Json[]).find(
        (found: Json) => found.querySelector("qm-markdown")?.content === text,
      )!;
    const side = (text: string) => [
      row(text).classList.contains("other-speaker"),
      row(text).querySelector(".speaker-label span[title]")?.getAttribute("title") ?? null,
    ];
    return { h, row, side };
  };
  const real331 = await screen(await items());
  try {
    for (const text of ["@QM start", "@QM this one fails"]) assert.deepEqual(real331.side(text), [true, "Owner"], text);
    for (const text of ["no mention of the AI", ...steered]) assert.equal(real331.side(text)[0], false, text);
  } finally {
    await real331.h.close();
  }

  const pdf = { attachments: [{ name: "plan.pdf", mimetype: "application/pdf", sizeBytes: 10 }] };
  const said = (seq: number, text: string, author: string | null, body: Json = {}) =>
    ({
      sessionId: id,
      seq,
      kind: "UserMessage",
      createdAt: 1000 * (seq + 1),
      text,
      author,
      body: { overheard: true, ts: `${seq + 1}.000000`, ...body },
    }) as unknown as Item;
  const tool = (seq: number) =>
    ["ToolCall", "ToolResult"].map((kind, at) => ({
      sessionId: id,
      seq: seq + at,
      kind,
      createdAt: (seq + at) * 1000,
      turnId: "run",
      tool: "execute",
      callId: String(seq),
      body: at ? { code: 0, stdout: "ok" } : { command: "ls" },
    }));
  const older = await screen([
    said(0, "no author", null),
    said(1, "own before the link", "tester"),
    said(2, "own in capitals", "MEMBER"),
    said(3, "unnamed person", "nameless@example.com"),
    said(4, "own files", "member", pdf),
    said(5, "their files", "owner", { name: "Owner", ...pdf }),
    { ...said(6, "begin", "member"), turnId: "run", body: {} },
    ...tool(7),
    { ...said(9, "their steer", "owner"), kind: "SteeringMessage", turnId: "run", body: { name: "Owner" } },
    ...tool(10),
    { ...said(12, "done", null), kind: "AgentMessage", turnId: "run", body: {} },
  ]);
  try {
    for (const text of ["no author", "own before the link", "own in capitals", "own files"])
      assert.deepEqual(older.side(text), [false, null], text);
    assert.deepEqual(older.side("unnamed person"), [true, "nameless@example.com"]);
    assert.deepEqual(older.side("their files"), [true, "Owner"]);
    assert.deepEqual(older.side("their steer"), [true, "Owner"]);
    const gallery = (text: string) => older.row(text).querySelector(":scope > .attachment-gallery");
    const placed = (text: string) => [
      page.getComputedStyle(gallery(text)).alignItems,
      page.getComputedStyle(gallery(text).firstElementChild).justifyContent,
    ];
    assert.deepEqual(placed("own files"), ["flex-end", "flex-end"]);
    assert.deepEqual(placed("their files"), ["flex-start", "flex-start"]);
    assert.equal(page.getComputedStyle(older.row("their files")).alignItems, "flex-start");
    const time = older.row("their steer").querySelector(".message-meta");
    assert.notEqual(page.getComputedStyle(time).justifyContent, "flex-end");
  } finally {
    await older.h.close();
  }
});
