import assert from "node:assert/strict";
import test from "node:test";
import { harness } from "./deep-link-boot-fixture.ts";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { ja } from "../src/i18n-ja.ts";

test("unavailable connections produce one setup message and recover together", async () => {
  const h = await harness({ path: "/", welcome: true });
  const previousFetch = globalThis.fetch;
  let unavailable = true;
  globalThis.fetch = async (input, init) => {
    if (unavailable && String(input).includes("/api/composio/"))
      return Response.json(
        { message: "App connections aren’t available for your account yet. Ask your administrator to enable them." },
        { status: 403 },
      );
    return previousFetch(input, init);
  };
  try {
    h.releaseSessions();
    await h.boot();
    for (let i = 0; i < 100 && !h.mainText().includes("App connections aren’t available"); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(h.mainText().split("App connections aren’t available").length - 1, 1);
    assert.doesNotMatch(h.mainText(), /Could not check connected apps|Link your Slack account/);
    unavailable = false;
    const retry = [...document.querySelectorAll<HTMLButtonElement>(".welcome-load button")][0];
    assert.ok(retry);
    retry.click();
    for (let i = 0; i < 100 && !h.mainText().includes("Link your Slack account"); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.match(h.mainText(), /Link your Slack account/);
    assert.doesNotMatch(h.mainText(), /App connections aren’t available|Could not check connected apps/);
  } finally {
    globalThis.fetch = previousFetch;
    await h.close();
  }
});

const FOR_THE_AGENT = new Set([
  "Use your connected apps in your own conversation, or explicitly open sharing to this conversation.",
  "Supply tool, accountId, a concrete version, and arguments only.",
  "No such tool at this version. Search the toolkit's tools for its current slug and version.",
]);

test("every message core's app-connection routes send a person has a Japanese entry, and the screens pass it through t()", () => {
  const route = readFileSync(new URL("../../../src/api/routes/composio.ts", import.meta.url), "utf8");
  const sf = ts.createSourceFile("composio.ts", route, ts.ScriptTarget.Latest, true);
  const sent = new Set<string>();
  const take = (e: ts.Expression): void => {
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) sent.add(e.text);
    else if (ts.isConditionalExpression(e)) {
      take(e.whenTrue);
      take(e.whenFalse);
    } else if (ts.isParenthesizedExpression(e)) take(e.expression);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAssignment(n) && n.name.getText() === "message") take(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  assert.ok(sent.size >= 15, `only ${sent.size} messages found; the walk has lost the route`);
  const untranslated = [...sent].filter((m) => !FOR_THE_AGENT.has(m) && !Object.hasOwn(ja, m));
  assert.deepEqual(
    untranslated,
    [],
    "core sends this to a person in English; add it to i18n-ja.ts, or to FOR_THE_AGENT with why no person reads it",
  );
  assert.deepEqual(
    [...FOR_THE_AGENT].filter((m) => !sent.has(m)),
    [],
    "FOR_THE_AGENT names a message core no longer sends",
  );
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  assert.match(src("core-fetch.ts"), /const msg = said \? serverText\(said\)/);
  assert.equal(src("onboarding-welcome.ts").split("serverText(result.message)").length - 1, 1);
  assert.equal(src("slack-account.ts").split("serverText(result.message)").length - 1, 2);
  assert.ok(src("slack-account.ts").includes("known ? serverText(known)"));
});
