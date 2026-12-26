import assert from "node:assert/strict";
import { test } from "node:test";
import { browserEnv } from "./browser-env.ts";
import { metadata } from "./model-metadata.ts";

const NAMES = {
  "Shared gateway": "共用の中継先",
  "Company Anthropic key": "会社の Anthropic の API キー",
  "Company OpenAI key": "会社の OpenAI の API キー",
  "Company OpenRouter key": "会社の OpenRouter の API キー",
  "Company Claude subscription": "会社の Claude の契約",
  "Company ChatGPT subscription": "会社の ChatGPT の契約",
  "Personal Anthropic key": "個人の Anthropic の API キー",
  "Personal OpenAI key": "個人の OpenAI の API キー",
  "Personal OpenRouter key": "個人の OpenRouter の API キー",
  "Personal Claude subscription": "個人の Claude の契約",
  "Personal ChatGPT subscription": "個人の ChatGPT の契約",
};

test("the model list names who pays in the reader's language", async () => {
  const env = await browserEnv();
  try {
    const { runtimeModelOptions } = await env.vite.ssrLoadModule("/src/model-options.ts");
    const { groupModelsByProvider } = await env.vite.ssrLoadModule("/src/composer-loadout.ts");
    const { refreshLanguage } = await env.vite.ssrLoadModule("/src/i18n.ts");
    const headings = () =>
      Object.keys(NAMES).map((source) => {
        const options = runtimeModelOptions(["future"], {
          future: { ...metadata("future", "Future API Model"), source },
        });
        return groupModelsByProvider(options)[0]?.label;
      });
    assert.deepEqual(headings(), Object.keys(NAMES));
    globalThis.localStorage.setItem("language", "ja");
    refreshLanguage();
    try {
      assert.deepEqual(headings(), Object.values(NAMES));
    } finally {
      globalThis.localStorage.removeItem("language");
      refreshLanguage();
    }
  } finally {
    await env.close();
  }
});
