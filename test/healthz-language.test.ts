import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createInsecureTestServer } from "../src/api/server.ts";
import { testCore } from "./support/build-app.ts";

async function healthz(defaultLanguage?: string): Promise<{ status: number; language: string | null; body: string }> {
  const server = createInsecureTestServer({} as Parameters<typeof createInsecureTestServer>[0], {
    ...testCore(),
    ...(defaultLanguage ? { defaultLanguage } : {}),
  });
  server.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/healthz`);
    return { status: response.status, language: response.headers.get("x-qm-language"), body: await response.text() };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("healthz names the language the running core took from DEFAULT_LANGUAGE, and keeps its body", async () => {
  const ja = await healthz("ja");
  assert.equal(ja.status, 200);
  assert.equal(ja.language, "ja");
  assert.equal(ja.body, '{"ok":true}', "a deploy check that matches the body must keep passing");
  assert.equal((await healthz()).language, "en", "an unset language reads as the English default");
});
