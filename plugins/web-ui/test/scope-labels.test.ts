import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScopeLabels, rememberScopeLabels, scopePersonName } from "../src/scope-labels.ts";

test("a scope whose label arrived without a name still has its name looked up", async () => {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes("/api/scope-labels"))
      return Response.json({
        labels: { "personal:u-0007": "personal:u-0007" },
        names: { "personal:u-0007": "山田 花子" },
      });
    throw new Error(`unexpected fetch: ${url}`);
  }) as typeof fetch;
  rememberScopeLabels({ "personal:u-0007": "personal:u-0007" });
  await loadScopeLabels(["personal:u-0007"]);
  assert.equal(scopePersonName("personal:u-0007"), "山田 花子");
  assert.equal(asked.length, 1);
});

test("overlapping loads for the same people send one request, and a failed one can be retried", async () => {
  const asked: string[] = [];
  let fail = true;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input));
    if (fail) return new Response("down", { status: 500 });
    await gate;
    return Response.json({ labels: { "personal:u-0101": "personal:u-0101" }, names: { "personal:u-0101": "Bo" } });
  }) as typeof fetch;
  await assert.rejects(loadScopeLabels(["personal:u-0101"]));
  fail = false;
  const first = loadScopeLabels(["personal:u-0101"]);
  const second = loadScopeLabels(["personal:u-0101"]);
  release();
  await second;
  assert.equal(scopePersonName("personal:u-0101"), "Bo");
  await first;
  assert.equal(asked.length, 2);
});

test("a load that overlaps a failing one receives the same failure", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  globalThis.fetch = (async () => {
    asked += 1;
    await gate;
    return new Response("names down", { status: 500 });
  }) as typeof fetch;
  const first = loadScopeLabels(["personal:u-0201"]);
  const second = loadScopeLabels(["personal:u-0201"]);
  release();
  const settled = await Promise.allSettled([first, second]);
  assert.deepEqual(
    settled.map((result) => result.status),
    ["rejected", "rejected"],
  );
  assert.equal(asked, 1);
});

test("a response without labels fails with the names message and can be asked again", async () => {
  let body = "null";
  let asked = 0;
  globalThis.fetch = (async () => {
    asked += 1;
    return new Response(body, { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  await assert.rejects(loadScopeLabels(["personal:u-0301"]), { message: "Could not load names." });
  body = "";
  await assert.rejects(loadScopeLabels(["personal:u-0301"]), { message: "Could not load names." });
  body = JSON.stringify({ labels: { "personal:u-0301": "personal:u-0301" }, names: { "personal:u-0301": "Cy" } });
  await loadScopeLabels(["personal:u-0301"]);
  assert.equal(asked, 3);
  assert.equal(scopePersonName("personal:u-0301"), "Cy");
});

test("a load that shares a failing request still waits for its own request, whose names arrive", async () => {
  let releaseA: () => void = () => {};
  let releaseB: () => void = () => {};
  const gateA = new Promise<void>((resolve) => (releaseA = resolve));
  const gateB = new Promise<void>((resolve) => (releaseB = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("u-0402")) {
      await gateB;
      return Response.json({ labels: { "personal:u-0402": "personal:u-0402" }, names: { "personal:u-0402": "Di" } });
    }
    await gateA;
    return new Response("names down", { status: 500 });
  }) as typeof fetch;
  const first = loadScopeLabels(["personal:u-0401"]);
  const second = loadScopeLabels(["personal:u-0401", "personal:u-0402"]);
  const nameWhenSecondSettled = second.then(
    () => scopePersonName("personal:u-0402"),
    () => scopePersonName("personal:u-0402"),
  );
  releaseA();
  await assert.rejects(first);
  releaseB();
  assert.equal(await nameWhenSecondSettled, "Di");
  await assert.rejects(second);
});

const failure = (message: string) => Response.json({ error: "internal", message }, { status: 500 });

test("a load whose own request fails still keeps the names its shared request brought", async () => {
  let releaseShared: () => void = () => {};
  const sharedGate = new Promise<void>((resolve) => (releaseShared = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("u-0502")) return failure("own down");
    await sharedGate;
    return Response.json({ labels: { "personal:u-0501": "personal:u-0501" }, names: { "personal:u-0501": "Ed" } });
  }) as typeof fetch;
  const first = loadScopeLabels(["personal:u-0501"]);
  const second = loadScopeLabels(["personal:u-0501", "personal:u-0502"]);
  releaseShared();
  const [one, two] = await Promise.allSettled([first, second]);
  assert.equal(one.status, "fulfilled");
  assert.equal(two.status === "rejected" && (two.reason as Error).message, "own down");
  assert.equal(scopePersonName("personal:u-0501"), "Ed");
});

test("a load whose own and shared requests both fail rejects with the shared failure, and both can be asked again", async () => {
  let releaseShared: () => void = () => {};
  const sharedGate = new Promise<void>((resolve) => (releaseShared = resolve));
  let fail = true;
  let asked = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked += 1;
    if (!fail)
      return Response.json({
        labels: { "personal:u-0601": "personal:u-0601", "personal:u-0602": "personal:u-0602" },
        names: { "personal:u-0601": "Fa", "personal:u-0602": "Gi" },
      });
    if (String(input).includes("u-0602")) return failure("own down");
    await sharedGate;
    return failure("shared down");
  }) as typeof fetch;
  const first = loadScopeLabels(["personal:u-0601"]);
  const second = loadScopeLabels(["personal:u-0601", "personal:u-0602"]);
  releaseShared();
  const settled = await Promise.allSettled([first, second]);
  assert.deepEqual(
    settled.map((result) => (result.status === "rejected" ? (result.reason as Error).message : "fulfilled")),
    ["shared down", "shared down"],
  );
  fail = false;
  await loadScopeLabels(["personal:u-0601", "personal:u-0602"]);
  assert.equal(scopePersonName("personal:u-0601"), "Fa");
  assert.equal(scopePersonName("personal:u-0602"), "Gi");
  assert.equal(asked, 3);
});
