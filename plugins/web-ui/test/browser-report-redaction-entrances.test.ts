import assert from "node:assert/strict";
import test from "node:test";
import { harness, SESSION, settle } from "./deep-link-boot-fixture.ts";

type Json = Record<string, any>;

test("PRM-67: the error and timing reports the booted web UI sends to Sentry carry no exception text, cause, extra data, raw URL, user or org", async () => {
  const sent: Json[][] = [];
  const page = await harness({
    path: "/chats",
    api: (path, init) => {
      if (path.startsWith("https://sentry.example.com/")) {
        sent.push(
          String(init?.body)
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line) as Json),
        );
        return Response.json({});
      }
      if (path === "/me")
        return Response.json({
          user: "private-user",
          personalScope: "personal:private-user",
          org: "private-org",
          permissions: [],
          chatSurfaces: [],
          browserErrors: { dsn: "https://public@sentry.example.com/1", release: "release-1", tracesSampleRate: 1 },
        });
      return undefined;
    },
  });
  const items = () => sent.map((envelope) => envelope[2]!);
  const errors = () => sent.filter((envelope) => envelope[1]!.type === "event").map((envelope) => envelope[2]!);
  const timings = () => sent.filter((envelope) => envelope[1]!.type === "transaction").map((envelope) => envelope[2]!);
  try {
    const booted = page.boot();
    page.releaseSessions();
    await booted;
    await settle(() => typeof globalThis.onerror === "function");
    const cause = Object.assign(new Error("private-cause"), { detail: "private-cause-detail" });
    const error = Object.assign(new TypeError("private-message", { cause }), { body: "private-body" });
    globalThis.onerror!("private-message", "http://localhost/s/private-file?token=private-query", 1, 1, error);
    const linked = { ...SESSION, id: "private-session", title: "private-title" };
    await page.openSession(linked as Parameters<typeof page.openSession>[0]);
    await settle(() => errors().length >= 1 && timings().length >= 1);
    assert.ok(page.requests.some((path) => path.includes("/api/sessions/private-session")));

    assert.equal(errors().length, 1, JSON.stringify(sent));
    const [event] = errors() as [Json];
    assert.equal(event.exception.values.length, 2, "the cause is reported as a second exception");
    for (const exception of event.exception.values) assert.equal(exception.value, "Browser error; details omitted");
    assert.equal(event.extra, undefined);
    assert.equal(event.contexts, undefined);
    assert.ok(timings().length >= 1, "request timings were sent");
    for (const timing of timings()) {
      assert.deepEqual(Object.keys(timing.contexts), ["trace"]);
      assert.equal(timing.contexts.trace.data, undefined);
    }
    for (const item of items()) {
      assert.equal(item.user, undefined);
      assert.equal(item.request, undefined);
    }
    assert.doesNotMatch(JSON.stringify(sent), /private/);
  } finally {
    await page.close();
  }
});
