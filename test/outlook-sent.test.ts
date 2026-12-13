import assert from "node:assert/strict";
import { test } from "node:test";
import { outlookSent } from "../src/api/routes/connectors.ts";
import type { ApiCtx } from "../src/api/routes/route.ts";
import { getOutlookSentEmail, listOutlookSentEmails, OutlookReadError } from "../src/connectors/outlook-sent.ts";
import { testTenant } from "./support/test-tenant.ts";
import { personalScope } from "../src/types.ts";

test("Outlook sent mail reads only the Sent Items folder, newest first, and pages by offset", async () => {
  const calls: URL[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-token");
    if (url.pathname === "/v1.0/me") return Response.json({ mail: null, userPrincipalName: "info@example.co.jp" });
    return Response.json({
      value: [
        {
          id: "older",
          conversationId: "conv-old",
          subject: "Older",
          bodyPreview: "First",
          sentDateTime: "2026-10-01T00:00:00Z",
          toRecipients: [{ emailAddress: { name: "Bob", address: "bob@example.com" } }],
          webLink: "https://evil.example.com/owa",
        },
        {
          id: "newer",
          conversationId: "conv-new",
          subject: "Newer",
          bodyPreview: "Second",
          sentDateTime: "2026-10-02T00:00:00Z",
          toRecipients: [
            { emailAddress: { name: "Doe, Jane", address: "jane@example.com" } },
            { emailAddress: { address: "casey@example.com" } },
          ],
          webLink: "https://outlook.office365.com/owa/?ItemID=newer",
        },
      ],
      "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/mailFolders/sentitems/messages?$skip=50",
    });
  };
  const result = await listOutlookSentEmails("test-token", "25", fakeFetch);
  assert.equal(calls[0]!.pathname, "/v1.0/me/mailFolders/sentitems/messages");
  assert.equal(calls[0]!.searchParams.get("$top"), "25");
  assert.equal(calls[0]!.searchParams.get("$skip"), "25");
  assert.equal(calls[0]!.searchParams.get("$orderby"), "sentDateTime desc");
  assert.deepEqual(
    result.messages.map((message) => message.id),
    ["newer", "older"],
  );
  assert.equal(result.messages[0]!.threadId, "conv-new");
  assert.equal(result.messages[0]!.to, "jane@example.com, casey@example.com");
  assert.equal(result.messages[0]!.webLink, "https://outlook.office365.com/owa/?ItemID=newer");
  assert.equal(result.messages[1]!.webLink, undefined);
  assert.equal(result.nextPageToken, "27");
  assert.equal(result.accountEmail, "info@example.co.jp");
});

test("Outlook sent mail stops paging at the last page and refuses a cursor it did not issue", async () => {
  const fakeFetch: typeof fetch = async (input) =>
    new URL(String(input)).pathname === "/v1.0/me"
      ? Response.json({ mail: "a@example.com" })
      : Response.json({ value: [] });
  const last = await listOutlookSentEmails("t", undefined, fakeFetch);
  assert.equal(last.nextPageToken, undefined);
  assert.equal(last.accountEmail, "a@example.com");
  for (const cursor of ["-1", "1.5", "abc"])
    await assert.rejects(listOutlookSentEmails("t", cursor, fakeFetch), (error: unknown) => {
      assert.ok(error instanceof OutlookReadError);
      assert.equal(error.status, 400);
      return true;
    });
});

test("an Outlook message outside Sent Items is not shown as sent mail", async () => {
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/mailFolders/sentitems")) return Response.json({ id: "sent-folder" });
    return Response.json({ id: "inbox-message", parentFolderId: "inbox-folder" });
  };
  await assert.rejects(getOutlookSentEmail("t", "inbox-message", fakeFetch), (error: unknown) => {
    assert.ok(error instanceof OutlookReadError);
    assert.equal(error.status, 404);
    return true;
  });
});

test("an Outlook message is not shown as sent when Graph names no folder for it or for Sent Items", async () => {
  const fakeFetch: typeof fetch = async (input) =>
    new URL(String(input)).pathname.endsWith("/mailFolders/sentitems") ? Response.json({}) : Response.json({ id: "m" });
  await assert.rejects(getOutlookSentEmail("t", "m", fakeFetch), (error: unknown) => {
    assert.ok(error instanceof OutlookReadError);
    assert.equal(error.status, 404);
    return true;
  });
});

test("an Outlook sent message carries its sender, recipients, text body and attachment names", async () => {
  const calls: { url: URL; prefer: string | null }[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, prefer: new Headers(init?.headers).get("prefer") });
    if (url.pathname.endsWith("/mailFolders/sentitems")) return Response.json({ id: "sent-folder" });
    if (url.pathname.endsWith("/attachments")) return Response.json({ value: [{ name: "plan.pdf" }, {}] });
    return Response.json({
      id: "m1",
      conversationId: "conv-1",
      parentFolderId: "sent-folder",
      subject: "Plan",
      bodyPreview: "See attached",
      sentDateTime: "2026-10-02T00:00:00Z",
      from: { emailAddress: { name: "Info", address: "info@example.co.jp" } },
      toRecipients: [{ emailAddress: { name: "Bob", address: "bob@example.com" } }],
      ccRecipients: [{ emailAddress: { address: "casey@example.com" } }],
      internetMessageId: "<m1@example.co.jp>",
      hasAttachments: true,
      body: { contentType: "text", content: "See attached" },
    });
  };
  const message = await getOutlookSentEmail("t", "m1", fakeFetch);
  assert.equal(calls[0]!.prefer, 'outlook.body-content-type="text"');
  assert.equal(message.from, "Info <info@example.co.jp>");
  assert.equal(message.to, "bob@example.com");
  assert.equal(message.cc, "casey@example.com");
  assert.equal(message.threadId, "conv-1");
  assert.equal(message.rfcMessageId, "<m1@example.co.jp>");
  assert.equal(message.body, "See attached");
  assert.equal(message.html, false);
  assert.deepEqual(message.attachments, ["plan.pdf"]);
});

test("an Outlook answer that is not JSON keeps what came back in the error", async () => {
  const fakeFetch: typeof fetch = async () => new Response("<html>proxy sign-in</html>", { status: 200 });
  await assert.rejects(listOutlookSentEmails("t", undefined, fakeFetch), (error: unknown) => {
    assert.ok(!(error instanceof OutlookReadError));
    assert.match(String((error as Error).message), /not JSON: <html>proxy sign-in<\/html>/);
    return true;
  });
});

test("an Outlook answer whose body breaks off keeps why in the error", async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.error(new Error("terminated mid-body"));
        },
      }),
      { status: 200 },
    );
  await assert.rejects(listOutlookSentEmails("t", undefined, fakeFetch), /terminated mid-body/);
});

test("an Outlook refusal does not leak the upstream body", async () => {
  const fakeFetch: typeof fetch = async () => new Response("tenant secret detail", { status: 403 });
  await assert.rejects(listOutlookSentEmails("t", undefined, fakeFetch), (error: unknown) => {
    assert.ok(error instanceof OutlookReadError);
    assert.equal(error.message, "Reconnect Microsoft to read sent mail.");
    assert.doesNotMatch(error.message, /tenant secret/);
    return true;
  });
});

function sentCtx(path: string, auth: (host: string, accountType?: string) => { accessToken: string } | null) {
  const seen = { status: 0, body: "", hosts: [] as string[], errors: [] as { code: string; message: string }[] };
  const ctx = {
    actor: { p: "info@example.co.jp" },
    tenant: testTenant,
    url: new URL(`http://localhost${path}`),
    params: {},
    res: {
      setHeader() {},
      getHeader() {},
      writeHead(code: number) {
        seen.status = code;
      },
      end(value: string) {
        seen.body = value;
      },
    },
    deps: {
      errors: { record: (_tenant: unknown, event: { code: string; message: string }) => seen.errors.push(event) },
      connectorTokens: {
        async connectorDerivedAuth(host: string, _principal: string, accountType?: string) {
          seen.hosts.push(host);
          return auth(host, accountType);
        },
      },
    },
  } as unknown as ApiCtx;
  return { ctx, seen };
}

test("Outlook sent mail reads the Microsoft connection, and says so when it is missing", async () => {
  const missing = sentCtx("/v1/connectors/outlook/sent", () => null);
  await outlookSent(missing.ctx);
  assert.equal(missing.seen.status, 409);
  assert.deepEqual(new Set(missing.seen.hosts), new Set(["graph.microsoft.com"]));
  assert.deepEqual(JSON.parse(missing.seen.body), {
    error: "not_connected",
    message: "Connect Outlook in Settings to see sent mail.",
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) =>
    new URL(String(input)).pathname === "/v1.0/me"
      ? Response.json({ mail: "info@example.co.jp" })
      : Response.json({ value: [] });
  const connected = sentCtx("/v1/connectors/outlook/sent", (host) =>
    host === "graph.microsoft.com" ? { accessToken: "graph-token" } : null,
  );
  try {
    await outlookSent(connected.ctx);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(connected.seen.status, 200);
  assert.deepEqual(JSON.parse(connected.seen.body), {
    messages: [],
    accountEmail: "info@example.co.jp",
    accountType: "default",
  });
});

test("an Outlook read failure is reported as Outlook, and a forged cursor is a bad request", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({ error: { code: "ServiceUnavailable", message: "tenant detail" } }, { status: 503 });
  const failing = sentCtx("/v1/connectors/outlook/sent", () => ({ accessToken: "graph-token" }));
  const forged = sentCtx("/v1/connectors/outlook/sent?pageToken=abc", () => ({ accessToken: "graph-token" }));
  try {
    await outlookSent(failing.ctx);
    await outlookSent(forged.ctx);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(failing.seen.status, 502);
  assert.deepEqual(JSON.parse(failing.seen.body), {
    error: "outlook_unavailable",
    message: "Couldn't load sent mail from Outlook. Try again.",
    upstream: "ServiceUnavailable",
  });
  assert.deepEqual(failing.seen.errors, [
    {
      category: "connector",
      code: "outlook_sent_unavailable",
      message: "graph.microsoft.com answered 503 ServiceUnavailable",
      scopeLabel: personalScope("info@example.co.jp"),
    },
  ]);
  assert.doesNotMatch(failing.seen.body, /tenant detail/);
  assert.equal(forged.seen.status, 400);
  assert.deepEqual(forged.seen.errors, []);
});
