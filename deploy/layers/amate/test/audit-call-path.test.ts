import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INCOMING,
  appSources,
  RATCHET,
  incoming,
  incomingBase,
  judgeAudit,
  lineFor,
  ratchet,
  treeBase,
} from "./audit-path.ts";
import { routeSources } from "./route-tables.ts";

const JUDGED_FLOOR = 140;
const PREDICATE_CEILING = 11;
const DOOR_CEILING = 5;

test("a route that changes state writes an audit row itself or in what it calls, or is on the list that can only shrink", (t) => {
  const { judged, predicates } = judgeAudit(routeSources(), appSources());
  assert.ok(
    judged.length >= JUDGED_FLOOR,
    `only ${judged.length} state-changing routes were judged, down from ${JUDGED_FLOOR}; routes have left the walk's sight, and a route the walk cannot see is a route this gate cannot hold. Find what the walk stopped reading before lowering this number`,
  );
  assert.ok(
    predicates.length <= PREDICATE_CEILING,
    `${predicates.length} routes are registered by a predicate, up from ${PREDICATE_CEILING}; a predicate route has no method to read and is never judged, so each new one leaves the gate on its own. Judge the new ones or raise this number deliberately`,
  );
  const gaps = judged
    .filter((v) => v.reaches === null)
    .map((v) => lineFor(v.entry))
    .sort();
  const listed = ratchet().sort();
  const quarantined = incoming().sort();
  const unlisted = gaps.filter((g) => !listed.includes(g) && !quarantined.includes(g));
  const stale = listed.filter((l) => !gaps.includes(l));
  const staleIncoming = quarantined.filter((l) => !gaps.includes(l));
  assert.deepEqual(
    unlisted,
    [],
    `state-changing routes that write no audit row and are on neither ${RATCHET} nor ${INCOMING}:\n${unlisted.join("\n")}`,
  );
  assert.deepEqual(
    stale,
    [],
    `lines on ${RATCHET} that no longer name a gap (audited now, or renamed) — the list only shrinks, and this commit must shrink it:\n${stale.join("\n")}`,
  );
  assert.deepEqual(
    staleIncoming,
    [],
    `lines on ${INCOMING} that no longer name a gap; a route that started auditing leaves the door in the commit that audited it:\n${staleIncoming.join("\n")}`,
  );
  assert.deepEqual(
    quarantined.filter((l) => listed.includes(l)),
    [],
    `lines on both ${RATCHET} and ${INCOMING}; a route waits in one place, so its reason is read once`,
  );
  t.diagnostic(
    `${judged.length} state-changing routes judged, ${gaps.length} write no row (${listed.length} on the list, ${quarantined.length} waiting at the door), ${predicates.length} predicate routes not judged`,
  );
});

test("the door closes at the next sync: nothing may wait at it once the tree's upstream base has moved", () => {
  const waiting = incoming();
  const stamped = incomingBase();
  if (waiting.length === 0) {
    assert.equal(stamped, "", `${INCOMING} holds no line, so it must not claim a base either`);
    return;
  }
  assert.ok(
    waiting.length <= DOOR_CEILING,
    `${waiting.length} routes wait at the door, over the ${DOOR_CEILING} it holds. Every other kind is pinned to its exact count, and the door was the one place with no ceiling: an upstream sync that brings a crowd of unaudited routes should go red on the crowd itself, not slip through one line at a time`,
  );
  for (const line of waiting)
    assert.match(line, /^\S+ (POST|PUT|PATCH|DELETE) (?:\/\S+|[A-Z_]+) \S+$/, `unreadable line: ${line}`);
  assert.equal(new Set(waiting).size, waiting.length, `duplicate lines on ${INCOMING}`);
  assert.match(
    stamped,
    /^[0-9a-f]{40}$/,
    `${INCOMING} holds lines but names no base, so nothing can tell when it expired`,
  );
  const resolved = treeBase();
  assert.ok(
    "base" in resolved,
    `${INCOMING} holds ${waiting.length} line(s), so the door's expiry has to be checked, and the tree's upstream base could not be resolved: ${"why" in resolved ? resolved.why : ""}. A door whose expiry cannot be read is a door that never closes, so this fails rather than skipping. Fetch upstream (\`git fetch upstream main\`), or empty the file`,
  );
  assert.equal(
    (resolved as { base: string }).base,
    stamped,
    `${INCOMING} was stamped at ${stamped} and the tree's upstream base is now ${(resolved as { base: string }).base}: a sync has landed since these routes arrived, and they were meant to be judged before it. Audit them or move them to a reason section, and empty this file`,
  );
});

test("the list holds no duplicates and no line the gate cannot read", () => {
  const lines = ratchet();
  assert.equal(new Set(lines).size, lines.length, "duplicate lines on the list");
  for (const line of lines)
    assert.match(line, /^\S+ (POST|PUT|PATCH|DELETE) (?:\/\S+|[A-Z_]+) \S+$/, `unreadable line: ${line}`);
});

test("audit reached directly, through one callee, or not at all — a read is never asked, and a mention in a string or comment is not a call", () => {
  const sources = new Map<string, string>([
    [
      "shared.ts",
      'export function audit(deps, row) { deps.audit.record(row); }\nexport function noteChange(deps, id) { audit(deps, { action: "change", resource: id }); }\nexport function relay(deps, id) { noteChange(deps, id); }',
    ],
    [
      "things.ts",
      [
        'import { audit, noteChange, relay } from "./shared.ts";',
        'async function createThing(ctx) { const id = await ctx.app.create(); audit(ctx.deps, { action: "create", resource: id }); }',
        "async function renameThing(ctx) { noteChange(ctx.deps, ctx.params.id); }",
        "async function touchThing(ctx) { relay(ctx.deps, ctx.params.id); }",
        "async function listThings(ctx) { sendJson(ctx.res, 200, []); }",
        "const dropThing = async (ctx) => { await ctx.app.drop(ctx.params.id); };",
        'async function fakeThing(ctx) { const why = "noteChange( is done downstream"; await ctx.app.fake(why); }',
        "export const thingRoutes: ReadonlyArray<Route<ApiCtx>> = [",
        '  { method: "POST", path: "/v1/things", auth: "either", handle: createThing },',
        '  { method: "PATCH", path: "/v1/things/:id", auth: "either", handle: renameThing },',
        '  { method: "POST", path: "/v1/things/:id/touch", auth: "either", handle: touchThing },',
        '  { method: "GET", path: "/v1/things", auth: "either", handle: listThings },',
        '  { method: "DELETE", path: "/v1/things/:id", auth: "either", handle: dropThing },',
        '  { method: "POST", path: "/v1/things/inline", auth: "either", handle: ({ res }) => sendJson(res, 204, null) },',
        '  { method: "POST", path: "/v1/things/fake", auth: "either", handle: fakeThing },',
        '  { match: (m, p) => m === "POST" && p.startsWith("/v1/things/blob/"), auth: "either", handle: putBlob },',
        "];",
      ].join("\n"),
    ],
  ]);
  const { judged, predicates } = judgeAudit(sources);
  assert.deepEqual(
    judged.map((v) => [v.entry.label, v.reaches]),
    [
      ["POST /v1/things", "itself"],
      ["PATCH /v1/things/:id", "noteChange"],
      ["POST /v1/things/:id/touch", null],
      ["DELETE /v1/things/:id", null],
      ["POST /v1/things/inline", null],
      ["POST /v1/things/fake", null],
    ],
  );
  assert.equal(predicates.length, 1);
});

test("a route is followed one level into ctx.app, where recordAudit counts, and no further and through no other receiver", () => {
  const sources = new Map<string, string>([
    [
      "pins.ts",
      [
        "async function putPin(ctx) { const r = await ctx.app.pinThing(ctx.params.id); sendJson(ctx.res, 200, r); }",
        "async function dropPin(ctx) { await ctx.app.unpinThing(ctx.params.id); }",
        "async function movePin(ctx) { await ctx.app.relayPin(ctx.params.id); }",
        "async function bumpPin(ctx) { await ctx.deps.pins.pinThing(ctx.params.id); }",
        'async function namePin(ctx) { const why = "ctx.app.pinThing( is done downstream"; await ctx.app.unpinThing(why); }',
        "export const pinRoutes: ReadonlyArray<Route<ApiCtx>> = [",
        '  { method: "PUT", path: "/v1/pins/:id", auth: "either", handle: putPin },',
        '  { method: "DELETE", path: "/v1/pins/:id", auth: "either", handle: dropPin },',
        '  { method: "POST", path: "/v1/pins/:id/move", auth: "either", handle: movePin },',
        '  { method: "POST", path: "/v1/pins/:id/bump", auth: "either", handle: bumpPin },',
        '  { method: "POST", path: "/v1/pins/:id/name", auth: "either", handle: namePin },',
        "];",
      ].join("\n"),
    ],
  ]);
  const app = new Map<string, string>([
    [
      "app-pins.ts",
      [
        "export function pinApp(h) {",
        '  const pinThing: App["pinThing"] = async (id) => { await store.pin(id); h.recordAudit({ action: "pin.add", resource: id }); };',
        "  return {",
        "    pinThing,",
        "    async unpinThing(id) { await store.unpin(id); },",
        "    async relayPin(id) { await pinThing(id); },",
        "  };",
        "}",
      ].join("\n"),
    ],
  ]);
  assert.deepEqual(
    judgeAudit(sources, app).judged.map((v) => [v.entry.label, v.reaches]),
    [
      ["PUT /v1/pins/:id", "app.pinThing"],
      ["DELETE /v1/pins/:id", null],
      ["POST /v1/pins/:id/move", null],
      ["POST /v1/pins/:id/bump", null],
      ["POST /v1/pins/:id/name", null],
    ],
  );
});

test("an audit call inside an upper-case constant the handler is handed is not the route's own audit", () => {
  const sources = new Map<string, string>([
    [
      "hooks.ts",
      [
        'const HOOKS = { onFail: (ctx) => audit(ctx, { action: "hook.fail" }) };',
        'const AUTH = { aud: "hooks", bearer: true } as const;',
        "async function writeHook(ctx, hooks) { await ctx.app.write(ctx.params.id); }",
        "export const hookRoutes: ReadonlyArray<Route<ApiCtx>> = [",
        '  { method: "POST", path: "/v1/hooks", auth: AUTH, handle: (ctx) => writeHook(ctx, HOOKS) },',
        "];",
      ].join("\n"),
    ],
  ]);
  const { judged } = judgeAudit(sources);
  assert.deepEqual(
    judged.map((v) => [v.entry.label, v.entry.auth, v.reaches]),
    [["POST /v1/hooks", '{ aud: "hooks", bearer: true }', null]],
  );
});
