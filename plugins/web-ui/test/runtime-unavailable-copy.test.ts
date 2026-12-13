import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ja } from "../src/i18n-ja.ts";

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
