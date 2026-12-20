import "./support/auto-fake-sprites.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { currentInstaller, installerBytes } from "../src/api/routes/desktop-download.ts";
import { buildApp, stopAtEnd } from "./support/build-app.ts";
import { browserSessionDeps } from "./support/browser-session.ts";
import { testConfig } from "./support/test-config.ts";

const config = testConfig({ signingSecret: "desktop-download-signing-secret-0123456789" });
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, { ...built, ...browserSessionDeps });
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
after(() => new Promise<void>((resolve) => server.close(() => resolve())));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test("Download for Mac follows the desktop update feed to its installer", async () => {
  const feed =
    (body: unknown, status = 200) =>
    async () =>
      new Response(JSON.stringify(body), { status });
  const installer = "https://github.com/yc-software/qm/releases/download/desktop-v0.1.7/Install-QM.dmg";
  const sha256 = "a".repeat(64);
  assert.deepEqual(await currentInstaller(feed({ installer: { url: installer, sha256, size: 9 } })), {
    url: installer,
    sha256,
    size: 9,
  });
  for (const [other, reason] of [
    [undefined, /names no installer/],
    [{ url: "https://example.com/Install-QM.dmg", sha256, size: 9 }, /invalid installer url/],
    [{ url: installer, size: 9 }, /no sha256/],
    [{ url: installer, sha256 }, /invalid size undefined/],
  ] as const)
    await assert.rejects(currentInstaller(feed({ installer: other })), reason);
  await assert.rejects(currentInstaller(feed({}, 404)), /HTTP 404/);
});

test("every download serves the verified installer or a 503", async (t) => {
  const installer = "https://github.com/yc-software/qm/releases/download/desktop-v0.1.8/Install-QM.dmg";
  const bytes = Buffer.from("Install QM 0.1.8");
  const good = { url: installer, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
  const original = globalThis.fetch;
  const logged = t.mock.method(console, "error", () => {});
  let feedStatus = 200;
  let entry: unknown;
  let installerStatus = 404;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/RELEASES.json"))
      return new Response(JSON.stringify({ installer: entry }), { status: feedStatus });
    if (url === installer)
      return new Response(installerStatus === 200 ? bytes : "missing", { status: installerStatus });
    return original(input, init);
  });
  const outcome = async (path: string) => {
    const response = await fetch(`${base}${path}`, { redirect: "manual" });
    const body = await response.text();
    if (response.status === 200) return body;
    assert.equal(response.status, 503);
    assert.match(body, /installer couldn't be downloaded/);
    assert.equal(response.headers.get("retry-after"), "60");
    return 503;
  };
  const both = async () => [await outcome("/api/desktop/download?company=42"), await outcome("/api/desktop/download")];
  for (const [broken, reason] of [
    [undefined, "names no installer"],
    [{ ...good, sha256: undefined }, "no sha256"],
    [good, "HTTP 404"],
  ] as const) {
    entry = broken;
    logged.mock.resetCalls();
    assert.deepEqual(await both(), [503, 503]);
    assert.ok(logged.mock.calls.some((c) => c.arguments.map(String).join(" ").includes(reason)));
  }
  feedStatus = 500;
  logged.mock.resetCalls();
  assert.deepEqual(await both(), [503, 503]);
  assert.ok(logged.mock.calls.some((c) => c.arguments.map(String).join(" ").includes("HTTP 500")));
  feedStatus = 200;
  installerStatus = 200;
  entry = { ...good, sha256: createHash("sha256").update("Install QM 0.1.9").digest("hex") };
  assert.deepEqual(await both(), [503, 503]);
  entry = good;
  assert.deepEqual(await both(), ["Install QM 0.1.8", "Install QM 0.1.8"]);
});

test("an installer stream past its feed size is refused without reading it all", async () => {
  const url = "https://github.com/yc-software/qm/releases/download/desktop-v0.1.7/Install-QM.dmg";
  const bytes = Buffer.from("installer");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const once = async () => new Response(new Blob([bytes]).stream());
  assert.deepEqual(await installerBytes({ url, sha256, size: bytes.length }, once), bytes);
  await assert.rejects(installerBytes({ url, sha256: "c".repeat(64), size: 4 }, once), /larger than expected/);
  const chunk = new Uint8Array(1024 * 1024);
  let pulled = 0;
  const endless = async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          pulled++;
          controller.enqueue(chunk);
        },
      }),
    );
  await assert.rejects(
    installerBytes({ url, sha256: "b".repeat(64), size: 3 * chunk.length }, endless),
    /larger than expected/,
  );
  assert.ok(pulled <= 5);
});

test("a stalled installer download gives up within the retry window", async (t) => {
  const url = "https://github.com/yc-software/qm/releases/download/desktop-v0.1.9/Install-QM.dmg";
  const bytes = Buffer.from("installer 0.1.9");
  const exact = { url, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
  const deadlines: AbortController[] = [];
  const timeout = t.mock.method(AbortSignal, "timeout", () => {
    const deadline = new AbortController();
    deadlines.push(deadline);
    return deadline.signal;
  });
  const trickle = async (_url: string | URL | Request, init?: RequestInit) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 1));
          init?.signal?.addEventListener("abort", () => controller.error(init.signal!.reason));
        },
      }),
    );
  const stalled = installerBytes(exact, trickle);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    timeout.mock.calls.map((c) => c.arguments[0]),
    [60_000],
  );
  deadlines[0]!.abort(new DOMException("stalled", "TimeoutError"));
  await assert.rejects(stalled, /stalled/);
});
