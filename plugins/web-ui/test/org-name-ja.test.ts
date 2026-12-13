import assert from "node:assert/strict";
import { test } from "node:test";
import { browserEnv } from "./browser-env.ts";

test("an organization with no company name is named in the reader's language", async () => {
  const env = await browserEnv();
  try {
    const { appState, orgName } = await env.vite.ssrLoadModule("/src/shell-state.ts");
    const { refreshLanguage } = await env.vite.ssrLoadModule("/src/i18n.ts");
    appState.me = { user: "tester", personalScope: "personal:tester", org: "acme", companyName: " " };
    assert.equal(orgName(), "your organization");
    globalThis.localStorage.setItem("language", "ja");
    refreshLanguage();
    try {
      assert.equal(orgName(), "あなたの組織");
    } finally {
      globalThis.localStorage.removeItem("language");
      refreshLanguage();
    }
  } finally {
    await env.close();
  }
});
