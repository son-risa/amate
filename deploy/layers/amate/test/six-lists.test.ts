import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { testBareDatabaseUrl } from "../../../../test/support/test-database.ts";
import { migrateDatabase, pgvectorAvailable } from "../../../../src/persistence/pg-pool.ts";
import { loadLedger, type Ledger } from "../requirements.ts";
import { HELD, HOLDING, NONE, renderPage } from "../six-lists-page.ts";
import { loadBase, syncSixLists, untenantedTables, type SixLists } from "../six-lists.ts";
import { TENANCY, tenancyText, type Child } from "../tenancy.ts";

const BASE = await loadBase();
const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const PAGE = readFileSync(join(REPO, "deploy/layers/amate/six-lists/page.html"), "utf8");
const REAL_LEDGER = loadLedger();
const { lists: REAL } = syncSixLists(BASE, REAL_LEDGER);
const REAL_PAGE = renderPage(PAGE, REAL, REAL_LEDGER);

function lists(over: Partial<SixLists>): SixLists {
  return {
    PA: {},
    PV: {},
    XPV: {},
    ST: [],
    ROWS: [],
    RT: [],
    DMR: [],
    UT: {},
    TJ: [],
    SCREENS: [],
    XS: [],
    XOR: [],
    NR: [],
    ...over,
  };
}

function ledger(over: Partial<Ledger>): Ledger {
  return { requirements: {}, promises: {}, tests: {}, mutations: [], ...over };
}

const promise = (
  ja: string,
  requirement = "REQ-1",
  state: "current" | "retired" = "current",
  operations: string[] = [],
  settings: string[] = [],
): Ledger["promises"][string] => ({ name: "n", ja, requirement, origin: "amate", state, operations, settings });

test("operations and settings take their promises from the ledger's fields, current promises only", () => {
  const { lists: out } = syncSixLists(
    lists({
      PA: {
        "A-001": { t: "なし", s: [], w: [] },
        "A-002": { t: "なし", s: [], w: [] },
        "A-003": { t: "未確認", s: [], w: [] },
        "A-004": { t: "未確認", s: [], w: [] },
      },
      ST: [{ id: "S-001" }, { id: "S-002" }, { id: "S-003" }],
      PV: {
        "S-001": { t: "あり（親を通して）", p: [] },
        "S-002": { t: "なし", p: [] },
        "S-003": { t: "要らない", p: [] },
      },
    }),
    ledger({
      promises: {
        "PRM-10": promise("ten", "REQ-1", "current", ["A-001", "A-004"], ["S-001"]),
        "PRM-2": promise("two", "REQ-1", "current", ["A-001"], []),
        "PRM-3": promise("gone", "REQ-1", "retired", ["A-002"], ["S-002"]),
      },
    }),
  );
  assert.deepEqual(out.PA, {
    "A-001": { t: "あり", s: ["PRM-2", "PRM-10"], w: [] },
    "A-002": { t: "なし", s: [], w: [] },
    "A-003": { t: "未確認", s: [], w: [] },
    "A-004": { t: "あり", s: ["PRM-10"], w: [] },
  });
  assert.deepEqual(out.PV, {
    "S-001": { t: "あり（直）", p: ["PRM-10"] },
    "S-002": { t: "なし", p: [] },
    "S-003": { t: "要らない", p: [] },
  });
});

test("promises written into base.json for an operation or a setting stop the sync with the row", () => {
  const ledgerWithNone = ledger({ promises: { "PRM-1": promise("kept") } });
  assert.throws(
    () => syncSixLists(lists({ PA: { "A-001": { t: "あり", s: ["PRM-1"], w: [] } } }), ledgerWithNone),
    /A-001/,
  );
  assert.throws(
    () =>
      syncSixLists(
        lists({ ST: [{ id: "S-001" }], PV: { "S-001": { t: "あり（直）", p: ["PRM-1"] } } }),
        ledgerWithNone,
      ),
    /S-001/,
  );
});

test("a retired promise leaves the screens and the external lists, and a row it alone held turns to なし", () => {
  const { lists: out, counts } = syncSixLists(
    lists({
      PV: {
        "S-0001": { t: "あり（親を通して）", p: ["PRM-1"] },
        "S-0002": { t: "あり（直）", p: ["PRM-1", "PRM-2"] },
        "X-01": { t: "あり（親を通して）", p: [] },
      },
      XPV: { "XO-001": { t: "あり（親を通して）", p: ["PRM-1"] } },
    }),
    ledger({ promises: { "PRM-1": promise("old", "REQ-1", "retired"), "PRM-2": promise("kept") } }),
  );
  assert.deepEqual(out.PV["S-0001"], { t: "なし", p: [] });
  assert.deepEqual(out.PV["S-0002"], { t: "あり（直）", p: ["PRM-2"] });
  assert.deepEqual(out.PV["X-01"], { t: "あり（親を通して）", p: [] });
  assert.deepEqual(out.XPV["XO-001"], { t: "なし", p: [] });
  assert.equal(counts.retired_refs_removed, 3);
});

test("a promise's Japanese sentence with $ characters reaches the page unchanged", () => {
  const page = renderPage(
    "<script>const PA = __PA__;\nconst PN = __PN__;</script>",
    lists({ PA: { "A-001": { t: "あり", s: ["PRM-1"], w: [] } } }),
    ledger({ promises: { "PRM-1": promise("costs $$ and $' and $&") } }),
  );
  assert.match(page, /const PN = \{"PRM-1":"costs \$\$ and \$' and \$&"\};/);
});

test("each script block of the page names exactly the promises its own lists hold", () => {
  const page = renderPage(
    "<p>x</p><script>const PA = __PA__;\nconst PN = __PN__;</script><script>const PV = __PV__;\nconst PN = __PN__;</script>",
    lists({
      PA: { "A-001": { t: "あり", s: ["PRM-2", "PRM-10"], w: [] } },
      PV: { "S-001": { t: "あり（直）", p: ["PRM-3"] } },
    }),
    ledger({ promises: { "PRM-2": promise("two"), "PRM-3": promise("three"), "PRM-10": promise("ten") } }),
  );
  const [first, second] = page.split("<script>").slice(1);
  assert.match(first!, /const PN = \{"PRM-2":"two","PRM-10":"ten"\};/);
  assert.match(second!, /const PN = \{"PRM-3":"three"\};/);
  assert.throws(() => renderPage("<script>const X = __GONE__;</script>", lists({}), ledger({})), /GONE/);
});

test("a promise the lists name but the ledger does not hold stops the sync with its id instead of counting as retired", () => {
  assert.throws(
    () =>
      syncSixLists(
        lists({ PV: { "S-001": { t: "あり（直）", p: ["PRM-1", "PRM-7"] } } }),
        ledger({ promises: { "PRM-1": promise("kept") } }),
      ),
    /PRM-7/,
  );
});

test("a promise the lists name but the ledger does not hold stops the page with its id", () => {
  assert.throws(
    () =>
      renderPage(
        "<script>const PA = __PA__;\nconst PN = __PN__;</script>",
        lists({ PA: { "A-001": { t: "あり", s: ["PRM-1", "PRM-7"], w: [] } } }),
        ledger({ promises: { "PRM-1": promise("kept") } }),
      ),
    /PRM-7/,
  );
});

test("the page built from the committed lists and the ledger fills every slot, names every current promise that holds an operation or a setting, and no other", () => {
  const real = REAL_LEDGER;
  const page = REAL_PAGE;
  assert.doesNotMatch(page, /__[A-Z_]+__/);
  const ids = new Set(page.match(/PRM-\d+/g));
  const holding = Object.entries(real.promises)
    .filter(([, p]) => p.state === "current" && p.operations.length + p.settings.length > 0)
    .map(([id]) => id);
  assert.ok(holding.length > 0, "no current promise in the ledger holds an operation or a setting");
  assert.deepEqual(
    holding.filter((id) => !ids.has(id)),
    [],
  );
  assert.deepEqual(
    [...ids].filter((id) => real.promises[id]?.state !== "current"),
    [],
  );
});

test("every committed setting row has the classification the settings tab reads for it", () => {
  const classified = BASE.SCL as Record<string, unknown>;
  assert.deepEqual(
    BASE.ST.filter((row) => !Object.hasOwn(classified, row.id)),
    [],
  );
});

const step = (
  id: string,
  refs: Partial<Record<"ops" | "screens" | "settings" | "ext" | "xops" | "dm", string[]>> = {},
) => ({
  id,
  stage: "物×処理",
  who: "人",
  proof: "prod",
  ops: [],
  screens: [],
  settings: [],
  ext: [],
  xops: [],
  dm: [],
  ...refs,
});

const row = (id: string, cells: string[], children: Child[] = []) => ({
  id,
  via: "直接",
  status: "",
  cells,
  children,
});

const known = (): SixLists =>
  lists({
    PA: { "A-001": { t: "なし", s: [], w: [] } },
    ROWS: [row("A-001", ["該当しない", "該当しない", "可", ...Array<string>(14).fill("断")])],
    ST: [
      { id: "S-001", who: "運用者" },
      { id: "S-002", who: "組織の管理者" },
    ],
    PV: { "S-001": { t: "なし", p: [] }, "S-002": { t: "なし", p: [] } },
    SCREENS: [{ id: "S-0001" }],
    XS: [{ id: "X-01" }],
    XOR: [{ id: "XO-001" }],
    DMR: [{ did: "D-001", id: "channel", kind: "外の物" }],
  });

test("a step that names a row of each list the six lists hold passes the sync and reaches the page", () => {
  const goals = [
    {
      id: "T-01",
      steps: [
        {
          ...step("T-01-1", {
            ops: ["A-001"],
            screens: ["S-0001"],
            settings: ["S-001"],
            ext: ["X-01"],
            xops: ["XO-001"],
            dm: ["D-001"],
          }),
          rel: "持",
        },
      ],
    },
  ];
  const { lists: out } = syncSixLists({ ...known(), TJ: goals }, ledger({}));
  assert.equal(
    renderPage("<script>const TJ = __TJ__;</script>", out, ledger({})),
    `<script>const TJ = ${JSON.stringify(goals)};</script>`,
  );
});

test("a step that names a row no list holds, repeats an id, or carries an unknown proof stops the sync with the step", () => {
  for (const [list, ref] of [
    ["ops", "A-999"],
    ["screens", "S-9999"],
    ["settings", "S-999"],
    ["ext", "X-99"],
    ["xops", "XO-999"],
    ["dm", "D-999"],
    ["screens", "S-001"],
  ] as const) {
    assert.throws(
      () => syncSixLists({ ...known(), TJ: [{ id: "T-01", steps: [step("T-01-1", { [list]: [ref] })] }] }, ledger({})),
      new RegExp(`T-01-1 names ${ref}`),
    );
  }
  assert.throws(
    () => syncSixLists({ ...known(), TJ: [{ id: "T-01", steps: [step("T-01-1"), step("T-01-1")] }] }, ledger({})),
    /T-01-1 twice/,
  );
  assert.throws(
    () =>
      syncSixLists({ ...known(), TJ: [{ id: "T-01", steps: [{ ...step("T-01-1"), proof: "maybe" }] }] }, ledger({})),
    /T-01-1 has proof maybe/,
  );
});

test("a step whose actor the permission table does not allow, or whose stage, actor, relation or prerequisite is unknown, stops the sync with the step", () => {
  const sync = (steps: Array<ReturnType<typeof step> & { rel?: string }>, needs?: string[]) => () =>
    syncSixLists({ ...known(), TJ: [{ id: "T-01", needs, steps }] }, ledger({}));
  assert.doesNotThrow(sync([{ ...step("T-01-1", { ops: ["A-001"] }), rel: "持" }]));
  assert.throws(
    sync([{ ...step("T-01-1", { ops: ["A-001"] }), rel: "作" }]),
    /T-01-1 names A-001, which does not allow 人/,
  );
  for (const who of ["運用者", "管理者", "AI（頼まれた回）", "AI（自分で動く回）", "仕組み"]) {
    assert.throws(
      sync([{ ...step("T-01-1", { ops: ["A-001"] }), who, rel: "作" }]),
      new RegExp(`T-01-1 names A-001, which does not allow ${who}`),
    );
  }
  assert.doesNotThrow(() =>
    syncSixLists(
      {
        ...known(),
        ROWS: [row("A-001", [...Array<string>(16).fill("断"), "可"])],
        TJ: [{ id: "T-01", steps: [{ ...step("T-01-1", { ops: ["A-001"] }), who: "仕組み" }] }],
      },
      ledger({}),
    ),
  );
  assert.throws(sync([step("T-01-1", { ops: ["A-001"] })]), /T-01-1 names A-001 without rel/);
  assert.throws(sync([{ ...step("T-01-1", { ops: ["A-001"] }), rel: "作持" }]), /T-01-1 has rel 作持/);
  assert.doesNotThrow(() =>
    syncSixLists(
      {
        ...known(),
        ROWS: [row("A-001", ["可", ...Array<string>(16).fill("該当しない")])],
        TJ: [{ id: "T-01", steps: [{ ...step("T-01-1", { ops: ["A-001"] }), who: "運用者" }] }],
      },
      ledger({}),
    ),
  );
  assert.throws(
    () =>
      syncSixLists(
        {
          ...known(),
          ROWS: [row("A-001", ["可", "可", "可"])],
          TJ: [{ id: "T-01", steps: [{ ...step("T-01-1", { ops: ["A-001"] }), rel: "持" }] }],
        },
        ledger({}),
      ),
    /A-001 has 3 permission cells, not 17/,
  );
  assert.doesNotThrow(sync([{ ...step("T-01-1", { settings: ["S-001"] }), who: "運用者" }]));
  assert.throws(
    sync([{ ...step("T-01-1", { settings: ["S-002"] }), who: "運用者" }]),
    /T-01-1 is the operator's step but S-002 is set by 組織の管理者/,
  );
  assert.throws(
    () => syncSixLists({ ...known(), ST: [{ id: "S-001", who: "運用者（資格情報を置く人）" }] }, ledger({})),
    /S-001 is set by 運用者（資格情報を置く人）/,
  );
  assert.throws(sync([{ ...step("T-01-1"), stage: "段 1" }]), /T-01-1 has stage 段 1/);
  assert.throws(sync([{ ...step("T-01-1"), who: "本人" }]), /T-01-1 has who 本人/);
  assert.throws(sync([{ ...step("T-01-1"), who: "toString" }]), /T-01-1 has who toString/);
  assert.throws(sync([{ ...step("T-01-1"), rel: "所" }]), /T-01-1 has rel 所/);
  assert.throws(sync([step("T-01-1")], ["T-09"]), /T-01 needs T-09/);
});

test("a row whose trace, cell count or child tenancy is not one the rules name stops the sync with the row", () => {
  const cells = Array<string>(17).fill("断");
  const child = (tenant?: string) => ({ kind: "AI の道具", name: "x_tool", cells, tenant });
  const sync = (r: ReturnType<typeof row>) => () => syncSixLists(lists({ ROWS: [r] }), ledger({}));
  assert.doesNotThrow(sync(row("A-001", cells, [child("名乗り")])));
  assert.doesNotThrow(sync(row("A-001", cells, [{ ...child("持ち主の権限"), kind: "運用の道具（CLI）" }])));
  assert.throws(
    sync(row("A-001", cells, [child("持ち主の権限")])),
    /A-001 x_tool has tenant "持ち主の権限" as AI の道具/,
  );
  assert.throws(sync({ ...row("A-001", cells), via: "全体" }), /A-001 has via 全体/);
  assert.throws(sync(row("A-001", cells.slice(1))), /A-001 has 16 permission cells, not 17/);
  assert.throws(
    sync(row("A-001", cells, [{ ...child("名乗り"), cells: cells.slice(1) }])),
    /A-001 x_tool has 16 permission cells/,
  );
  assert.throws(sync(row("A-001", cells, [child()])), /A-001 x_tool has tenant undefined as AI の道具/);
  assert.throws(
    sync(row("A-001", cells, [child("鍵で引く（webhook）")])),
    /x_tool has tenant "鍵で引く（webhook）" as AI の道具/,
  );
});

test("the summary counts parents, entries and cells from the rows, not from base.json, and tallies the rows by the label each carries", () => {
  const cells = (v: string) => Array<string>(17).fill(v);
  const { lists: out } = syncSixLists(
    lists({
      SUM: { parents: 99 },
      ROWS: [
        { ...row("A-001", cells("可"), [{ kind: "API の道", name: "GET /a", cells: cells("可") }]) },
        { ...row("A-002", cells("断")), status: "欠け", label: "実装なし（機能の欠け）", differ: ["x"] },
        { ...row("A-003", cells("断")), status: "座標が無い", label: "内部のきっかけで動く" },
        { ...row("A-004", cells("断")), status: "画面から辿れない", label: "入口が無い口" },
      ],
      RT: [{ name: "GET /a" }],
    }),
    ledger({}),
  );
  assert.deepEqual(out.SUM, {
    parents: 4,
    labels: { "実装なし（機能の欠け）": 1, 内部のきっかけで動く: 1, 入口が無い口: 1 },
    entries: 1,
    kinds: { "API の道": 1 },
    cells: { 可: 17 },
    diff_parents: 1,
  });
});

const tables = () => [
  { id: "channel", kind: "外の物" },
  { id: "sessions", kind: "専用の列" },
  { id: "qm_settings", kind: "専用の列" },
];

test("the data model marks the tables UNTENANTED names as one per deployment with the reason, and every other table as tenanted", () => {
  const { lists: out } = syncSixLists(lists({ DMR: tables(), UT: { qm_settings: "install-level" } }), ledger({}));
  assert.deepEqual(out.DMR, [
    { id: "channel", kind: "外の物" },
    { id: "sessions", kind: "専用の列", tenancy: "分かれる" },
    { id: "qm_settings", kind: "専用の列", tenancy: "配備で 1 つ", tenancy_why: "install-level" },
  ]);
  const { lists: dropped } = syncSixLists(lists({ DMR: tables(), UT: {} }), ledger({}));
  assert.equal((dropped.DMR as Array<{ tenancy?: string }>)[2]!.tenancy, "分かれる");
  assert.throws(
    () => syncSixLists(lists({ DMR: tables(), UT: { app_hosts: "maps hosts" } }), ledger({})),
    /UNTENANTED names app_hosts, which the data model does not hold/,
  );
});

const NOT_IN_DB: Record<string, string> = {
  e2b_deploy_bodies:
    "src/wiring.ts names it for the e2b deploy provider, but neither db/schema.sql nor any migration creates it",
  auto_flagger_configs: "no store creates it",
};
const VECTORS = "memory_fact_vectors";

test("the data model holds exactly the tables the core migrations create, naming each table that only some installations create", async () => {
  const url = testBareDatabaseUrl();
  await migrateDatabase(url, { vector: await pgvectorAvailable(url) });
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const { rows } = await db.query(
      "SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p')",
    );
    const vector = await db.query("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'");
    const absent: Record<string, string> =
      vector.rows.length > 0
        ? NOT_IN_DB
        : {
            ...NOT_IN_DB,
            [VECTORS]:
              "test/support/test-template.ts builds the vector store only where Postgres offers the vector extension",
          };
    const modelled = BASE.DMR.filter((t) => t.kind !== "外の物").map((t) => t.id);
    assert.deepEqual(
      new Set(rows.map((row) => String(row.name))),
      new Set(modelled.filter((name) => !(name in absent))),
      Object.entries(absent)
        .map(([name, why]) => `${name} is left out: ${why}`)
        .join("\n"),
    );
    assert.deepEqual(
      [...Object.keys(NOT_IN_DB), VECTORS].filter((name) => !modelled.includes(name)),
      [],
    );
  } finally {
    await db.end();
  }
});

const routed = (...names: string[]) =>
  lists({
    ROWS: [
      row(
        "A-001",
        Array<string>(17).fill("断"),
        names.map((name) => ({ kind: "API の道", name })),
      ),
    ],
  });

type Declared = { name: string; tenant?: string | { by: string } };

const at = (method: string, path: string, tenant?: Declared["tenant"]): Declared => ({
  name: `${method} ${path}`,
  ...(tenant === undefined ? {} : { tenant }),
});

const childrenAfter = (base: SixLists, routes: Declared[]) =>
  (
    syncSixLists({ ...base, RT: routes }, ledger({})).lists.ROWS as Array<{
      children: Array<{ tenant?: string }>;
    }>
  )[0]!.children;

const tenantsAfter = (base: SixLists, routes: Declared[]) => childrenAfter(base, routes).map((c) => c.tenant);

test("the sync gives each API route row the tenancy its route declares, and no tenancy when the route declares none", () => {
  const rows = routed("POST /v1/webhooks/incoming/:id", "match proxyApp", "GET /v1/other");
  const hook = (tenant?: Declared["tenant"]) => at("POST", "/v1/webhooks/incoming/:id", tenant);
  const proxy = (tenant?: Declared["tenant"]) => ({
    name: "match proxyApp",
    ...(tenant === undefined ? {} : { tenant }),
  });
  assert.deepEqual(tenantsAfter(rows, [hook(), proxy(), at("GET", "/v1/other")]), [undefined, undefined, undefined]);
  assert.deepEqual(tenantsAfter(rows, [hook({ by: "webhook" }), proxy({ by: "deployment" }), at("GET", "/v1/other")]), [
    "鍵で引く（webhook）",
    "鍵で引く（deployment）",
    undefined,
  ]);
  assert.deepEqual(tenantsAfter(rows, [hook(), proxy(), at("GET", "/v1/other", "組織なし")]), [
    undefined,
    undefined,
    "組織なし",
  ]);
});

test("the sync hands the page a tenancy only for the children that show one, and no second flag", () => {
  const rows = routed("POST /v1/webhooks/incoming/:id", "GET /v1/other", "GET /v1/third");
  assert.deepEqual(
    childrenAfter(rows, [
      at("POST", "/v1/webhooks/incoming/:id", { by: "webhook" }),
      at("GET", "/v1/other", "組織なし"),
      at("GET", "/v1/third"),
    ]).map((c) => Object.keys(c).filter((k) => k.startsWith("tenant"))),
    [["tenant"], ["tenant"], []],
  );
});

test("a row binds to the route its name equals and keeps its note apart, and a name with the note left on it stops the sync", () => {
  const key = "/v1/projects/:id/ai-roles/:key";
  const routes = [at("PUT", key, "組織なし"), at("PUT", `${key}/extra`)];
  const noted = lists({
    ROWS: [
      row("A-001", Array<string>(17).fill("断"), [
        { kind: "API の道", name: `PUT ${key}`, note: "displayName あり" },
        { kind: "API の道", name: `PUT ${key}`, note: "displayName を空" },
        { kind: "API の道", name: `PUT ${key}/extra` },
      ]),
    ],
  });
  assert.deepEqual(
    childrenAfter(noted, routes).map((c) => [c.tenant, (c as Child).note]),
    [
      ["組織なし", "displayName あり"],
      ["組織なし", "displayName を空"],
      [undefined, undefined],
    ],
  );
  assert.throws(
    () => tenantsAfter(routed(`PUT ${key}（displayName あり）`, `PUT ${key}/extra`), routes),
    /PUT \/v1\/projects\/:id\/ai-roles\/:key（displayName あり） is neither a core route nor a path NR names/,
  );
});

test("a core route no row holds, whether it declares a tenant, a method and path, or neither, and a row that writes its own route tenancy, stop the sync", () => {
  assert.throws(
    () =>
      tenantsAfter(routed("GET /v1/other"), [
        at("GET", "/v1/other"),
        { name: "match proxyApp", tenant: { by: "deployment" } },
      ]),
    /match proxyApp is a core route but no row holds it/,
  );
  assert.throws(
    () => tenantsAfter(routed("GET /v1/other"), [at("GET", "/v1/other"), at("GET", "/v1/lost")]),
    /GET \/v1\/lost is a core route but no row holds it/,
  );
  assert.throws(
    () => tenantsAfter(routed("GET /v1/other"), [at("GET", "/v1/other"), { name: "match handle" }]),
    /match handle is a core route but no row holds it/,
  );
  const written = lists({
    ROWS: [row("A-001", Array<string>(17).fill("断"), [{ kind: "API の道", name: "GET /v1/x", tenant: "名乗り" }])],
  });
  assert.throws(() => tenantsAfter(written, []), /base.json names the tenant of GET \/v1\/x/);
});

test("a keyed tenancy reaches only API route rows, and only from a route declaration", () => {
  const cells = Array<string>(17).fill("断");
  assert.throws(
    () =>
      syncSixLists(
        lists({
          ROWS: [row("A-001", cells, [{ kind: "AI の道具", name: "x_tool", tenant: { by: "webhook" } }])],
        }),
        ledger({}),
      ),
    /A-001 x_tool has tenant \{"by":"webhook"\} as AI の道具/,
  );
  assert.throws(
    () =>
      syncSixLists(
        lists({
          ROWS: [row("A-001", cells, [{ kind: "API の道", name: "GET /v1/x", tenant: { by: "webhook" } }])],
        }),
        ledger({}),
      ),
    /base.json names the tenant of GET \/v1\/x/,
  );
});

test("the core routes declare their tenancy in the rules' words or by a key, and the committed rows take it through the sync", () => {
  const routes = BASE.RT as Declared[];
  const tenanted = routes.filter((r) => r.tenant !== undefined);
  assert.deepEqual(
    new Set(tenanted.map((r) => (typeof r.tenant === "string" ? r.tenant : "key"))),
    new Set(["組織なし", "どちらでも", "key"]),
  );
  assert.ok(routes.some((r) => r.tenant === undefined));
  const out = REAL;
  const tenants = new Set(
    (out.ROWS as Array<{ children: Array<{ kind: string; tenant: string }> }>).flatMap((r) =>
      r.children.filter((c) => c.kind === "API の道").map((c) => c.tenant),
    ),
  );
  for (const route of tenanted) {
    assert.ok(tenants.has(tenancyText(route.tenant!)), route.name);
  }
});

test("the page heads its permission columns with the sync's groups, and takes the group starts and the human columns from them", () => {
  const page = renderPage(
    "<tr>__PERM_HEADS__</tr><tr>__PERM_COLUMNS__</tr><script>const PERM = __PERM__;</script>",
    lists({}),
    ledger({}),
  );
  const heads = [...page.matchAll(/<th colspan="(\d+)">([^<]+?) <button[^>]*?data-lg="([^"]*)"/g)].map((m) => ({
    name: m[2]!,
    width: Number(m[1]),
    legend: m[3]!,
  }));
  assert.deepEqual(heads, [
    { name: "運用者", width: 1, legend: "perm sym who-o" },
    { name: "人", width: 5, legend: "perm rel sym who-h" },
    { name: "AI（頼まれた回）", width: 5, legend: "perm rel sym who-ar" },
    { name: "AI（自分で動く回）", width: 5, legend: "perm rel sym who-as" },
    { name: "仕組み", width: 1, legend: "perm sym who-s" },
  ]);
  assert.deepEqual(
    [...page.matchAll(/<th class="c( first)?"(?: title="[^"]*")?>([^<]+)<\/th>/g)].map((m) => m[2]),
    ["–", "作", "持", "メ", "管", "無", "作", "持", "メ", "管", "無", "作", "持", "メ", "管", "無", "–"],
  );
  assert.match(page, /const PERM = \{"firsts":\[0,1,6,11,16\],"human":\[1,6\]\};/);
});

test("the group head row of the operations table spans as many columns as the column head row holds", () => {
  const page = REAL_PAGE;
  const groupRow = page.match(/<tr class="g">([\s\S]*?)<\/tr>/)![1]!;
  const headRow = page.match(/<tr id="hrow">([\s\S]*?)<\/tr>/)![1]!;
  const spans = [...groupRow.matchAll(/<th(?: colspan="(\d+)")?[\s>]/g)].reduce((sum, m) => sum + Number(m[1] ?? 1), 0);
  const columns = [...headRow.matchAll(/<th[\s>]/g)].length;
  assert.equal(columns, 29);
  assert.equal(spans, columns);
});

test("the 札 filter offers each label the rows carry and the summary counts, not the full status text", () => {
  const page = REAL_PAGE;
  const out = REAL;
  const select = page.match(/<select id="status"[^>]*>([\s\S]*?)<\/select>/)![1]!;
  const offered = [...select.matchAll(/<option>([^<]+)<\/option>/g)].map((m) => m[1]!);
  const labels = [...new Set(out.ROWS.flatMap((r) => r.label ?? []))].sort();
  assert.ok(labels.length > 1);
  assert.deepEqual(offered, labels);
  assert.deepEqual(offered, Object.keys((out.SUM as { labels: Record<string, number> }).labels).sort());
});

test("a row carries a label from the closed set, a status only beside a label, and a row without cells carries a label that has words for it", () => {
  const cells = Array<string>(17).fill("断");
  const sync = (over: { status?: string; label?: string; cells?: string[] }) => () =>
    syncSixLists(lists({ ROWS: [{ ...row("A-001", cells), ...over }] }), ledger({}));
  assert.doesNotThrow(sync({ status: "共有したとき通知を積む", label: "実装あり" }));
  assert.throws(sync({ status: "口", label: "足された口" }), /A-001 has label 足された口/);
  assert.throws(sync({ status: "口", label: "toString" }), /A-001 has label toString/);
  assert.throws(sync({ status: "権限は読んでいない" }), /A-001 has status "権限は読んでいない" with label undefined/);
  assert.doesNotThrow(sync({ label: "実装あり" }));
  assert.throws(
    sync({ label: "実装あり", cells: undefined }),
    /A-001 has no permission cells, and label 実装あり has no words for such a row/,
  );
  assert.doesNotThrow(sync({ status: "欠け", label: "実装なし（機能の欠け）", cells: undefined }));
  assert.throws(
    sync({ status: "口", label: "上流が足した口", cells: undefined }),
    /A-001 has no permission cells, and label 上流が足した口 has no words for such a row/,
  );
});

test("each 約束 and 効き先 filter offers every value its rows carry", () => {
  const page = REAL_PAGE;
  const out = REAL;
  const offered = (id: string) => {
    const select = page.match(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`))![1]!;
    return new Set([...select.matchAll(/<option>([^<]+)<\/option>/g)].map((m) => m[1]!));
  };
  const missing = (id: string, carried: string[]) => {
    const values = offered(id);
    return [...new Set(carried)].filter((value) => !values.has(value));
  };
  const held = (rows: Array<{ id: string }>, marks: Record<string, { t: string }>) =>
    rows.map((row) => marks[row.id]?.t ?? NONE).map((t) => (HOLDING.includes(t) ? HELD : t));
  const classes = out.SCL as Record<string, { c: string }>;
  assert.ok(held(out.ST, out.PV).includes("未確認"));
  assert.ok(out.ST.some((row) => classes[row.id]!.c === "未確認"));
  assert.deepEqual(missing("stpr", held(out.ST, out.PV)), []);
  assert.deepEqual(
    missing(
      "stcl",
      out.ST.map((row) => classes[row.id]!.c),
    ),
    [],
  );
  assert.deepEqual(missing("spr", held(out.SCREENS, out.PV)), []);
  assert.deepEqual(missing("xpr", held(out.XS, out.PV)), []);
  assert.deepEqual(
    missing(
      "prmf",
      Object.values(out.PA).map((mark) => mark.t),
    ),
    [],
  );
});

test("the four 約束 filters offer one vocabulary, and the 効き先 filter, its legend and the page script take one list of classes", () => {
  const offered = (id: string) =>
    [
      ...REAL_PAGE.match(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`))![1]!.matchAll(
        /<option>([^<]+)<\/option>/g,
      ),
    ].map((m) => m[1]!);
  const promises = offered("prmf");
  assert.deepEqual(promises, ["あり", "なし", "要らない", "未確認"]);
  for (const id of ["spr", "stpr", "xpr"]) assert.deepEqual(offered(id), promises, id);
  const classes = offered("stcl");
  assert.deepEqual(classes, ["①入口", "②結果", "③つなぎ先", "④土台", "未確認"]);
  assert.ok(REAL_PAGE.includes(`const CLS = ${JSON.stringify(classes)};`));
  const legend = REAL_PAGE.slice(REAL_PAGE.indexOf('data-k="効き先"'), REAL_PAGE.indexOf('data-k="効く所"'));
  assert.deepEqual(
    [...legend.matchAll(/<li><b>([^<]+)<\/b>/g)].map((m) => m[1]),
    classes,
  );
});

test("each 約束 and 組織 value has one meaning, and every legend and tip that shows the value gives that meaning", () => {
  const block = (section: string, key: string) => {
    const from = REAL_PAGE.indexOf(`data-k="${key}"`, REAL_PAGE.indexOf(section));
    return new Map(
      [...REAL_PAGE.slice(from, REAL_PAGE.indexOf("</div>", from)).matchAll(/<li><b>([^<]+)<\/b>: ([^<]+)<\/li>/g)].map(
        (m) => [m[1]!, m[2]!],
      ),
    );
  };
  const tips: Record<string, string> = new Function(
    `return ${REAL_PAGE.match(/const GLOSS = (\{[^]*?\n\s*\});/)![1]!}`,
  )();
  const promises = block('<section id="stv"', "約束");
  assert.deepEqual([...promises.keys()], [...HOLDING, "なし", "要らない", "未確認"]);
  assert.deepEqual(block('<section id="xv"', "約束"), promises);
  assert.deepEqual(new Map([...promises.keys()].map((value) => [value, tips[value]])), promises);
  const shown = new Set(
    REAL.ROWS.flatMap((row) => row.children.flatMap((child) => (child.tenant === undefined ? [] : [child.tenant]))),
  );
  const routes = block('id="lgdlg"', "ent");
  assert.deepEqual(
    [...routes.keys()],
    [TENANCY.selfNamed, TENANCY.none, TENANCY.optional, TENANCY.ownerRights, TENANCY.keyed],
  );
  for (const tenancy of shown) assert.ok(routes.has(String(tenancy).replace(/（.*）$/, "")), String(tenancy));
  assert.deepEqual([...block('<section id="dmv"', "組織").keys()], [TENANCY.tenanted, TENANCY.onePerDeployment]);
});

test("an API route row that no core route declares stops the sync unless NR names it, and NR names only paths a row holds outside core's routes", () => {
  const outside = (nr: string[], ...names: string[]) => ({ ...routed(...names), NR: nr });
  assert.throws(
    () => tenantsAfter(outside([], "GET /auth/login"), []),
    /GET \/auth\/login is neither a core route nor a path NR names/,
  );
  assert.throws(
    () => tenantsAfter(outside([], "match cronById"), []),
    /match cronById is neither a core route nor a path NR names/,
  );
  assert.deepEqual(tenantsAfter(outside(["GET /auth/login"], "GET /auth/login"), []), [undefined]);
  assert.throws(
    () => tenantsAfter(outside(["GET /auth/login", "GET /gone"], "GET /auth/login"), []),
    /NR names GET \/gone, which no row holds/,
  );
  assert.throws(
    () => tenantsAfter(outside(["GET /v1/other"], "GET /v1/other"), [at("GET", "/v1/other")]),
    /NR names GET \/v1\/other, which is a core route/,
  );
});

test("the page colours, words and lists its closed-row labels from the one table the sync checks labels against", () => {
  const page = renderPage(
    "<style>__LABEL_STYLES__</style><p>__CLOSED_LABELS__</p><i>__NO_ENTRY__</i><script>const L = __LABELS__;</script>",
    lists({}),
    ledger({}),
  );
  const marks = JSON.parse(page.match(/const L = (.*);/)![1]!) as Record<string, { tone?: string; closed?: string }>;
  const toned = Object.entries(marks).filter(([, mark]) => mark.tone !== undefined);
  const closed = Object.keys(marks).filter((label) => marks[label]!.closed !== undefined);
  assert.deepEqual(
    toned.map(([label]) => label),
    ["実装なし（機能の欠け）", "内部のきっかけで動く"],
  );
  assert.equal(
    page.match(/<style>(.*)<\/style>/)![1],
    toned.map(([label, { tone }]) => `.st-${label}{color:var(--${tone});background:var(--${tone}-bg)}`).join(""),
  );
  assert.deepEqual(closed, ["実装なし（機能の欠け）", "内部のきっかけで動く"]);
  assert.equal(page.match(/<p>(.*)<\/p>/)![1], closed.map((label) => `「${label}」`).join(""));
  assert.equal(marks["実装なし（機能の欠け）"]!.closed, `${page.match(/<i>(.*)<\/i>/)![1]}。`);
  for (const [, tone] of REAL_PAGE.matchAll(/\.st-[^{]+\{color:var\(--([a-z]+)\)/g))
    assert.match(REAL_PAGE, new RegExp(`--${tone}-bg:`));
});

test("every legend key a permission group's head opens has one block in the legend dialog", () => {
  const page = REAL_PAGE;
  const opened = new Set(
    [...page.matchAll(/<th colspan="\d+">[^<]+<button[^>]*?data-lg="([^"]*)"/g)].flatMap((m) => m[1]!.split(" ")),
  );
  const dialog = page.slice(page.indexOf('id="lgdlg"'), page.indexOf("</dialog>"));
  const held = [...dialog.matchAll(/class="lgk" data-k="([^"]+)"/g)].map((m) => m[1]!);
  assert.equal(opened.size, 8);
  for (const key of opened) assert.equal(held.filter((k) => k === key).length, 1, key);
});

test("each relation column's title and the relation legend say the same words, from one list", () => {
  const page = renderPage("<tr>__PERM_COLUMNS__</tr><ul>__REL_LEGEND__</ul>", lists({}), ledger({}));
  const titled = new Map(
    [...page.matchAll(/<th class="c(?: first)?" title="([^"]+)">([^<]+)<\/th>/g)].map((m) => [m[2]!, m[1]!]),
  );
  const legend = new Map([...page.matchAll(/<li><b>([^<]+)<\/b>: ([^<]+)<\/li>/g)].map((m) => [m[1]!, m[2]!]));
  assert.deepEqual([...legend.keys()], ["作", "持", "メ", "管", "無"]);
  assert.deepEqual(titled, legend);
});

test("the page's table tenancy words are the words the sync marks the data model with", () => {
  const page = renderPage("<p>__TENANTED__ / __ONE_PER_DEPLOYMENT__ / __TENANTED__</p>", lists({}), ledger({}));
  const { lists: out } = syncSixLists(lists({ DMR: tables(), UT: { qm_settings: "install-level" } }), ledger({}));
  const marked = (out.DMR as Array<{ tenancy?: string }>).flatMap((t) => (t.tenancy ? [t.tenancy] : []));
  assert.equal(page, `<p>${marked[0]} / ${marked[1]} / ${marked[0]}</p>`);
  assert.deepEqual(marked, [TENANCY.tenanted, TENANCY.onePerDeployment]);
});

test("UNTENANTED is read from the tenant-tables test as table names with their reasons", () => {
  assert.deepEqual(untenantedTables('const UNTENANTED: Record<string, string> = { a: "one", "b_c": "two" };'), {
    a: "one",
    b_c: "two",
  });
  assert.throws(() => untenantedTables("const OTHER = {};"), /declares UNTENANTED 0 times/);
  assert.throws(() => untenantedTables("const UNTENANTED = { a: reason };"), /UNTENANTED holds a: reason/);
});
