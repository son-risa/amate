import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { refreshLanguage } from "../src/i18n.ts";
import { webFetch } from "../src/core-fetch.ts";

const realFetch = globalThis.fetch;
const saved = ["document", "navigator", "localStorage"].map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  refreshLanguage();
});

function chooseLanguage(browser: string, stored: string | null): void {
  Object.defineProperty(globalThis, "document", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { language: browser }, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => stored }, configurable: true });
  refreshLanguage();
}

function recordRequests(): Headers[] {
  const seen: Headers[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)));
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  return seen;
}

test("a request carries the language the person chose in the web UI, not the browser's", async () => {
  chooseLanguage("en-US", "ja");
  const seen = recordRequests();
  await webFetch("https://qm.example.com/api/sessions", { headers: { "x-other": "kept" } });
  assert.equal(seen[0]!.get("accept-language"), "ja");
  assert.equal(seen[0]!.get("x-other"), "kept");
});

test("a caller that names a language keeps it, and a Request keeps its own headers", async () => {
  chooseLanguage("ja-JP", null);
  const seen = recordRequests();
  await webFetch("https://qm.example.com/api/sessions", { headers: { "accept-language": "en" } });
  await webFetch(new Request("https://qm.example.com/api/sessions", { headers: { "x-other": "kept" } }));
  assert.equal(seen[0]!.get("accept-language"), "en");
  assert.equal(seen[1]!.get("accept-language"), "ja-JP");
  assert.equal(seen[1]!.get("x-other"), "kept");
});
