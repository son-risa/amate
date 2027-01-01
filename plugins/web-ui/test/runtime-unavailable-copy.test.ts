import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { itemsToMessages, pollRun, type AssistantWork } from "../src/core-bridge.ts";
import { refreshLanguage } from "../src/i18n.ts";
import { ja } from "../src/i18n-ja.ts";
import { blankAssistant, drain, freshAcc, startClock, stubRuns } from "./core-bridge-fixture.ts";
import { item } from "./item-fixture.ts";

const core = (f: string) => readFileSync(new URL(`../../../src/${f}`, import.meta.url), "utf8");
const screen = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

const SENT = [
  ["api/runtime-config.ts", "that model is not enabled for the web UI"],
  ["api/runtime-config.ts", "that model isn't available on this deployment (its provider isn't configured)"],
  ["api/runtime-config.ts", "unsupported thinking level"],
  ["api/runtime-config.ts", "Selected model is unavailable; choose another model"],
  ["model/pi-models.ts", "Gateway model is unavailable; select another model or retry after discovery recovers"],
] as const;

test("the reasons core gives for refusing or withholding a model reach a person in Japanese", () => {
  for (const [file, text] of SENT) {
    assert.ok(core(file).includes(`"${text}"`), `${file} no longer sends ${JSON.stringify(text)}`);
    assert.ok(Object.hasOwn(ja, text), `${JSON.stringify(text)} has no Japanese entry`);
  }
  assert.match(screen("composer.ts"), /serverText\(activeRuntimeConfig\.unavailableReason\)/);
  assert.match(screen("core-fetch.ts"), /const msg = said \? serverText\(said\)/);
});

test("a refused run shows why in the screen's language, while it is followed and after a reload", async (context) => {
  const reason = "that model is not enabled for the web UI";
  const names = ["document", "localStorage"] as const;
  const kept = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  context.after(() => {
    names.forEach((name, at) => {
      Reflect.deleteProperty(globalThis, name);
      if (kept[at]) Object.defineProperty(globalThis, name, kept[at]);
    });
    refreshLanguage();
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {} });
  for (const [language, shown] of [
    ["en", reason],
    ["ja", ja[reason]],
  ]) {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: (key: string) => (key === "language" ? language : null) },
    });
    refreshLanguage();
    const clock = startClock(1_000_000);
    stubRuns([{ status: "done", result: { status: "refused", reason } }]);
    const stream = createAssistantMessageEventStream();
    await pollRun(stream, blankAssistant(), "run", freshAcc(clock.now));
    const reloaded = itemsToMessages([item("Error", { seq: 1, createdAt: 1, text: reason })]).at(-1) as AssistantWork;
    assert.deepEqual([(await drain(stream)).errorMessage, reloaded.errorMessage], [shown, shown]);
  }
});
