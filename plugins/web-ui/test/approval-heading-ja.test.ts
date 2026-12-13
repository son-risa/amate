import assert from "node:assert/strict";
import { test } from "node:test";
import { browserEnv } from "./browser-env.ts";

test("an approval heading core wrote reads in the reader's language, and a model-written one stays as written even where the brand is not QM", async () => {
  const env = await browserEnv();
  try {
    const { approvalHeading } = await env.vite.ssrLoadModule("/src/approval-call.ts");
    const { refreshLanguage } = await env.vite.ssrLoadModule("/src/i18n.ts");
    const heading = (summary: string) => approvalHeading({ id: "a1", summary, reason: "" }, null);
    globalThis.localStorage.setItem("language", "ja");
    refreshLanguage();
    try {
      assert.equal(
        heading("Let through a message held by the security screen"),
        "セキュリティ検査が止めたメッセージを通す",
      );
      assert.equal(heading("Send the weekly report to the team"), "Send the weekly report to the team");
    } finally {
      globalThis.localStorage.removeItem("language");
      refreshLanguage();
    }
    assert.equal(
      heading("Let through a message held by the security screen"),
      "Let through a message held by the security screen",
    );
    globalThis.document.head.insertAdjacentHTML("beforeend", '<meta name="brand-self-label" content="AMATE">');
    assert.equal(heading("Restart the QM worker on staging"), "Restart the QM worker on staging");
    globalThis.localStorage.setItem("language", "ja");
    refreshLanguage();
    try {
      assert.equal(heading("Restart the QM worker on staging"), "Restart the QM worker on staging");
      assert.equal(
        heading("Let through a message held by the security screen"),
        "セキュリティ検査が止めたメッセージを通す",
      );
    } finally {
      globalThis.localStorage.removeItem("language");
      refreshLanguage();
    }
  } finally {
    await env.close();
  }
});
