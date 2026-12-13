import "./support/auto-fake-sprites.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { currentDesktopDownload } from "../src/api/routes/desktop-download.ts";
import { buildApp, stopAtEnd } from "./support/build-app.ts";
import { browserSessionDeps } from "./support/browser-session.ts";
import { testConfig } from "./support/test-config.ts";

const config = testConfig({ signingSecret: "desktop-download-signing-secret-0123456789" });
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, { ...built, ...browserSessionDeps });
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
after(() => new Promise<void>((resolve) => server.close(() => resolve())));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test("Download for Mac follows the desktop update feed to its current release", async () => {
  const zip = "https://github.com/yc-software/qm/releases/download/desktop-v0.1.7/QM-mac-arm64.zip";
  const feed =
    (body: unknown, status = 200) =>
    async () =>
      new Response(JSON.stringify(body), { status });
  const current = { currentRelease: "0.1.7", releases: [{ version: "0.1.7", updateTo: { url: zip } }] };
  assert.equal(await currentDesktopDownload(feed(current)), zip);
  await assert.rejects(currentDesktopDownload(feed(current, 404)), /HTTP 404/);
  await assert.rejects(
    currentDesktopDownload(
      feed({ ...current, releases: [{ version: "0.1.7", updateTo: { url: "https://example.com/x.zip" } }] }),
    ),
    /no download for 0.1.7/,
  );
  const response = await fetch(`${base}/api/desktop/download`, { redirect: "manual" });
  assert.equal(response.status, 302);
  assert.ok(response.headers.get("location")?.startsWith("https://github.com/yc-software/qm/releases"));
});
