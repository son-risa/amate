import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLedger, type Ledger } from "../requirements.ts";
import {
  PRM_FROM,
  promiseFrom,
  ROUTE_PROMISES,
  routeNames,
  routePromises,
  ROUTES,
  type PromiseFrom,
} from "../six-lists/links/build.ts";

const REGENERATE = "run node deploy/layers/amate/six-lists/links/build.ts";

test("prm-from.json is the current promises of promises.json, each reading operations and settings as from", () => {
  assert.deepEqual(
    JSON.parse(readFileSync(PRM_FROM, "utf8")) as PromiseFrom,
    promiseFrom(loadLedger().promises),
    `prm-from.json differs from promises.json; ${REGENERATE}`,
  );
});

test("a retired promise covers nothing, and a promise's from is its operations and settings without repeats", () => {
  const promise = (
    state: "current" | "retired",
    operations: string[],
    settings: string[],
    origin: "amate" | "upstream" = "amate",
  ) => ({
    name: "n",
    ja: "約束",
    requirement: "REQ-1",
    origin,
    state,
    operations,
    settings,
  });
  const promises: Ledger["promises"] = {
    "PRM-1": promise("current", ["A-001", "A-002", "A-001"], ["S-001", "A-001", "S-001"]),
    "PRM-2": promise("retired", ["A-003"], ["S-002"]),
    "PRM-3": promise("current", [], [], "upstream"),
  };
  assert.deepEqual(promiseFrom(promises), {
    PRM: [
      { id: "PRM-1", from: ["A-001", "A-002", "S-001"] },
      { id: "PRM-3", from: [] },
    ],
  });
});

test("routes.txt holds, one per line, the name of every route the core declares", async () => {
  assert.deepEqual(
    readFileSync(ROUTES, "utf8")
      .split("\n")
      .filter((l) => l !== ""),
    await routeNames(),
    `routes.txt differs from src/api/routes; ${REGENERATE}`,
  );
});

test("route-promises.json holds the current promises of every core route, and of the web and portal addresses that lead to one", async () => {
  const { promises } = loadLedger();
  const table = await routePromises(promises);
  assert.deepEqual(
    JSON.parse(readFileSync(ROUTE_PROMISES, "utf8")),
    table,
    `route-promises.json differs from the ledger or from src/api; ${REGENERATE}`,
  );
  const missing = (await routeNames()).filter((name) => !Object.hasOwn(table.routes, name));
  assert.deepEqual(missing, []);
  const app = table.routes["GET /v1/apps/:id"]!;
  assert.deepEqual(table.routes["GET /api/apps/:id"], { alias: "GET /v1/apps/:id", ...app });
  const [held] = app.promises;
  const without = await routePromises({ ...promises, [held!]: { ...promises[held!]!, state: "retired" } });
  assert.deepEqual(without.routes["GET /api/apps/:id"]!.promises, app.promises.slice(1));
  assert.deepEqual(table.routes["POST /auth/desktop"], table.routes["GET /auth/desktop"]);
  assert.deepEqual(table.routes["POST /v1/admin/sandboxes/:scopeId"]!.ops, ["A-471", "A-473", "A-474"]);
  assert.deepEqual(table.routes["GET /api/deliveries/events"]!.ops, ["A-153", "A-249", "A-453"]);
});

test("settled.json closes each row of the seven lists at most once, with a reason in both languages, and no current promise covers a closed row", () => {
  const dir = new URL("../six-lists/", import.meta.url);
  const ids = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x === null || typeof x !== "object") return;
    for (const [key, value] of Object.entries(x)) {
      if ((key === "id" || key === "did") && typeof value === "string") ids.add(value);
      walk(value);
    }
  };
  walk(JSON.parse(readFileSync(new URL("base.json", dir), "utf8")));
  walk(JSON.parse(readFileSync(new URL("steps.json", dir), "utf8")));
  const settled = (
    JSON.parse(readFileSync(new URL("links/settled.json", dir), "utf8")) as {
      ND: { id: string; ja: string; en: string }[];
    }
  ).ND;
  const covered = new Set(promiseFrom(loadLedger().promises).PRM.flatMap((p) => p.from));
  assert.deepEqual(
    settled.filter((row, i) => settled.findIndex((other) => other.id === row.id) !== i).map((row) => row.id),
    [],
  );
  assert.deepEqual(
    settled.filter((row) => !ids.has(row.id) || row.ja.trim() === "" || row.en.trim() === "").map((row) => row.id),
    [],
  );
  assert.deepEqual(
    settled.filter((row) => covered.has(row.id)).map((row) => row.id),
    [],
    "a closed row gained a promise; take it out of settled.json in the change that adds the promise",
  );
});
