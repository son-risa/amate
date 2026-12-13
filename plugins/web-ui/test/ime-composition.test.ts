import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compositionEnded,
  compositionStarted,
  confirmsComposition,
  isComposing,
  guardImplicitSubmit,
  watchComposition,
} from "../src/ime-composition.ts";

function keydown(init: { key: string; isComposing?: boolean; keyCode?: number }): KeyboardEvent {
  return {
    key: init.key,
    isComposing: init.isComposing ?? false,
    keyCode: init.keyCode ?? 0,
  } as KeyboardEvent;
}

function idle(): void {
  compositionEnded(Number.NEGATIVE_INFINITY);
}

test("Enter that confirms an IME conversion is not a plain Enter", () => {
  idle();
  assert.equal(confirmsComposition(keydown({ key: "Enter", isComposing: true }), 0), true);
});

test("Enter outside composition stays actionable", () => {
  idle();
  assert.equal(confirmsComposition(keydown({ key: "Enter" }), 0), false);
});

test("an open composition holds back the keys that would confirm it", () => {
  idle();
  compositionStarted();
  for (const key of ["Enter", "Tab"]) {
    assert.equal(confirmsComposition(keydown({ key }), 0), true, key);
  }
  idle();
});

test("an open composition still lets navigation and cancellation through", () => {
  idle();
  compositionStarted();
  for (const key of ["Escape", "ArrowUp", "ArrowDown", "a"]) {
    assert.equal(confirmsComposition(keydown({ key }), 0), false, key);
  }
  idle();
});

test("Safari ends the composition before the confirming keydown and is still caught", () => {
  idle();
  compositionStarted();
  compositionEnded(1_000);
  const confirming = keydown({ key: "Enter" });
  assert.equal(confirming.isComposing, false, "the confirming keydown carries no composition flag");
  assert.equal(confirmsComposition(confirming, 1_001), true);
  idle();
});

test("a deliberate second Enter after confirming does send", () => {
  idle();
  compositionStarted();
  compositionEnded(1_000);
  assert.equal(confirmsComposition(keydown({ key: "Enter" }), 1_200), false);
  idle();
});

test("an Android soft keyboard reporting keyCode 229 does not swallow real keys", () => {
  idle();
  for (const key of ["Enter", "Escape", "ArrowDown", "Tab"]) {
    assert.equal(confirmsComposition(keydown({ key, keyCode: 229 }), 0), false, key);
    assert.equal(isComposing(keydown({ key, keyCode: 229 }), 0), false, key);
  }
});

test("composition is watched globally so no single input has to opt in", () => {
  const registered: string[] = [];
  const target = {
    addEventListener(type: string, _handler: () => void, capture?: boolean) {
      registered.push(`${type}/${String(capture)}`);
    },
  } as unknown as EventTarget;
  watchComposition(target);
  assert.deepEqual(registered, ["compositionstart/true", "compositionend/true", "blur/true", "focusin/true"]);
});

test("a composition abandoned mid-flight expires instead of killing Enter forever", () => {
  idle();
  compositionStarted(1_000);
  assert.equal(confirmsComposition(keydown({ key: "Enter" }), 1_500), true, "still composing moments later");
  assert.equal(
    confirmsComposition(keydown({ key: "Enter" }), 1_000 + 30_000),
    false,
    "an element torn down mid-composition must not disable Enter for the rest of the session",
  );
  idle();
});

test("a long but genuine composition is not cut short", () => {
  idle();
  compositionStarted(0);
  for (const at of [5_000, 15_000, 25_000]) {
    assert.equal(confirmsComposition(keydown({ key: "Enter" }), at), true, `still composing at ${at}ms`);
  }
  idle();
});

test("compositionend clears the open-composition latch, not just the timestamp", () => {
  idle();
  compositionStarted(1_000);
  compositionEnded(1_100);
  assert.equal(confirmsComposition(keydown({ key: "Enter" }), 1_300), false, "the grace window has passed");
  idle();
});

test("Tab is never taken away from the page — focus must keep working during composition", () => {
  idle();
  compositionStarted(0);
  let prevented = false;
  const tab = { key: "Tab", isComposing: false, preventDefault: () => (prevented = true) } as unknown as KeyboardEvent;
  guardImplicitSubmit(tab, 100);
  assert.equal(prevented, false, "a page-wide Tab guard breaks form traversal and dialog focus traps");
});

test("the implicit-submit guard only ever suppresses Enter", () => {
  idle();
  compositionStarted(0);
  for (const key of ["Tab", "Escape", "ArrowDown", "a"]) {
    let prevented = false;
    const e = { key, isComposing: false, preventDefault: () => (prevented = true) } as unknown as KeyboardEvent;
    assert.equal(guardImplicitSubmit(e, 100), false, key);
    assert.equal(prevented, false, key);
  }
  let prevented = false;
  const enter = {
    key: "Enter",
    isComposing: false,
    preventDefault: () => (prevented = true),
  } as unknown as KeyboardEvent;
  assert.equal(guardImplicitSubmit(enter, 100), true);
  assert.equal(prevented, true);
  idle();
});

test("the guard is attached per input, never to the document", () => {
  const source = readFileSync(new URL("../src/ime-composition.ts", import.meta.url), "utf8");
  assert.doesNotMatch(
    source,
    /guardImplicitSubmit\(document\)/,
    "a document-wide capture guard turns one missed compositionend into a frozen keyboard",
  );
});

test("Escape always reaches the surface so a discarded draft is never committed by blur", () => {
  const rename = readFileSync(new URL("../src/sessions.ts", import.meta.url), "utf8");
  assert.doesNotMatch(rename, /cancelsComposition/, "Escape must cancel the edit even mid-composition");
});

test("losing or moving focus releases the composition latch immediately", () => {
  const registered: string[] = [];
  const target = {
    addEventListener(type: string, _handler: () => void, _capture?: boolean) {
      registered.push(type);
    },
  } as unknown as EventTarget;
  watchComposition(target);
  assert.deepEqual(registered, ["compositionstart", "compositionend", "blur", "focusin"]);
});

test("the latch clears on blur without waiting out the 30s expiry", () => {
  idle();
  compositionStarted(0);
  assert.equal(confirmsComposition(keydown({ key: "Enter" }), 100), true, "still composing");
  compositionEnded(Number.NEGATIVE_INFINITY);
  assert.equal(
    confirmsComposition(keydown({ key: "Enter" }), 101),
    false,
    "an element torn down mid-composition must not hold Enter hostage until the timeout",
  );
});

test("a composition left open in one input does not disable Enter in the rest of the app", () => {
  idle();
  const abandoned = {} as EventTarget;
  const elsewhere = {} as EventTarget;
  compositionStarted(1_000, abandoned);

  const here = { ...keydown({ key: "Enter" }), target: abandoned } as KeyboardEvent;
  const there = { ...keydown({ key: "Enter" }), target: elsewhere } as KeyboardEvent;

  assert.equal(isComposing(here, 1_100), true, "the input still composing keeps its Enter");
  assert.equal(isComposing(there, 1_100), false, "every other input keeps working immediately");
  idle();
});

test("a composition whose element was never identified still holds, as before", () => {
  idle();
  compositionStarted(1_000, null);
  const e = { ...keydown({ key: "Enter" }), target: {} as EventTarget } as KeyboardEvent;
  assert.equal(isComposing(e, 1_100), true);
  idle();
});
