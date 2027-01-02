import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, lstatSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { REPO } from "./route-tables.ts";
import { treeBase } from "./audit-path.ts";
import { errMessage } from "../../../../src/util/errors.ts";
import { withFixture, type Fixture } from "./fixture.ts";
import {
  holdingFile,
  loadLedger,
  promiseMap,
  repeatedKey,
  requirementsMarkdown,
  testsOf,
  checksHeldToUpstream,
  withMap,
  codeAreas,
  placementFaults,
  promiseGrids,
  loadGrids,
  type GridCells,
  coveredAreas,
  LAYER_HOME,
  type Ledger,
  type Level,
} from "../requirements.ts";

const LAYER = join(REPO, "deploy/layers/amate");
const ledger = loadLedger();
const { requirements, promises, tests } = ledger;
const kinds = JSON.parse(readFileSync(join(REPO, ".vicara/ledger/kinds.json"), "utf8")) as Record<
  string,
  { prefix: string; required: string[] }
>;
const PARENT_LEVEL: Record<Level, Level | ""> = { large: "", medium: "large" };
const isKeyOf = (table: object, key: unknown) => typeof key === "string" && Object.hasOwn(table, key);

test("the requirement tree and the README promise map are generated from the JSON, never edited by hand", () => {
  assert.equal(
    readFileSync(join(REPO, ".vicara/ledger/generated/requirements.md"), "utf8"),
    requirementsMarkdown(ledger),
    "requirements.md differs from the JSON; run node deploy/layers/amate/requirements.ts --write",
  );
  const readme = readFileSync(join(LAYER, "README.md"), "utf8");
  assert.equal(readme, withMap(readme, promiseMap(ledger)), "the README promise map differs from promises.json");
});

test("every id carries its kind's prefix and a number, never a position in the tree", () => {
  for (const [kind, ids] of [
    ["requirement", Object.keys(requirements)],
    ["promise", Object.keys(promises)],
    ["test", Object.keys(tests)],
  ] as const) {
    const prefix = kinds[kind]!.prefix;
    for (const id of ids) assert.match(id, new RegExp(`^${prefix}-[1-9][0-9]*$`), id);
  }
});

test("every requirement and promise fills its kind's required fields", () => {
  for (const [kind, table] of [
    ["requirement", requirements],
    ["promise", promises],
    ["test", tests],
  ] as const)
    for (const [id, row] of Object.entries(table))
      for (const field of kinds[kind]!.required)
        assert.ok(field in (row as Record<string, unknown>), `${id}: ${field} is missing`);
});

test("each requirement hangs from one level up, and what it applies to exists", () => {
  for (const [id, r] of Object.entries(requirements)) {
    assert.ok(Object.keys(PARENT_LEVEL).includes(r.level), `${id}: level ${r.level}`);
    assert.ok(["upstream", "amate"].includes(r.origin), `${id}: origin ${r.origin}`);
    assert.ok(["current", "planned", "retired"].includes(r.state), `${id}: state ${r.state}`);
    const want = PARENT_LEVEL[r.level];
    if (want === "") {
      assert.equal(r.parent, "", `${id}: a large requirement has no parent`);
      assert.match(
        r.chapter ?? "",
        /^(?:[LB][1-9][0-9]*|X)$/,
        `${id}: a large requirement names its chapter as L, B or X`,
      );
    } else {
      assert.ok(isKeyOf(requirements, r.parent), `${id}: its parent ${r.parent} is not a requirement`);
      assert.equal(requirements[r.parent]?.level, want, `${id}: its parent ${r.parent} is not ${want}`);
      assert.equal(r.chapter, undefined, `${id}: only a large requirement names a chapter`);
    }
    for (const target of r.applies_to ?? [])
      assert.ok(isKeyOf(requirements, target), `${id}: applies to ${target}, which is not a requirement`);
  }
});

test("each promise belongs to a requirement and is checked by a test, and the map's promises are held by one file", () => {
  for (const [id, p] of Object.entries(promises)) {
    assert.ok(isKeyOf(requirements, p.requirement), `${id}: requirement "${p.requirement}" does not exist`);
    assert.ok(["upstream", "amate"].includes(p.origin), `${id}: origin ${p.origin}`);
    assert.ok(["current", "retired"].includes(p.state), `${id}: state ${p.state}`);
    if (p.state === "current") assert.ok(testsOf(ledger, id).length > 0, `${id}: no test checks it`);
    if (p.origin === "amate" && p.state === "current") assert.doesNotThrow(() => holdingFile(ledger, id), id);
  }
});

const GRIDS = loadGrids();

test("every requirement sits in the business tree, a grid, or the layer, and the grids a promise belongs to are its requirement's grid and the grids whose cells cite it, each one grids.json holds", () => {
  assert.deepEqual(placementFaults(ledger, GRIDS), []);
});

test("placement control: a business node under a moved one, a layer rule under the tree, and an unknown home are each named, and a promise's grids are its requirement's grid and the grids whose cells cite it", () => {
  const node = { level: "medium", origin: "amate", state: "current" } as const;
  const cite = (promises: string[]): GridCells[string] => ({
    tables: [{ rows: { "ROW-1": { cells: { c: { promises } } } } }],
  });
  const cells: GridCells = { "GRD-1": cite([]), "GRD-4": cite(["PRM-1"]) };
  const placed = (requirements: Ledger["requirements"]): string[] =>
    placementFaults({ requirements, promises: {}, tests: {}, mutations: [] }, cells);
  const root = { ...node, name: "root", level: "large", parent: "" } as const;
  const rule = { ...node, name: "rule", parent: "REQ-1", home: "GRD-1" } as const;
  assert.deepEqual(placed({ "REQ-1": root, "REQ-2": { ...node, name: "kid", parent: "REQ-1" }, "REQ-3": rule }), []);
  assert.match(
    placed({ "REQ-1": root, "REQ-3": rule, "REQ-2": { ...node, name: "kid", parent: "REQ-3" } }).join(),
    /which the tree no longer holds/,
  );
  assert.match(placed({ "REQ-1": { ...root, home: "GRD-1" } }).join(), /its parent is the current business node/);
  assert.match(
    placed({ "REQ-1": root, "REQ-3": rule, "REQ-4": { ...rule, parent: "REQ-3" } }).join(),
    /its parent is the current business node/,
  );
  assert.match(
    placed({ "REQ-1": { ...root, state: "retired" }, "REQ-3": rule }).join(),
    /its parent is the current business node/,
  );
  assert.match(
    placed({ "REQ-1": root, "REQ-2": { ...node, name: "kid", parent: "REQ-1", home: LAYER_HOME } }).join(),
    /is not a layer rule/,
  );
  assert.match(placed({ "REQ-1": root, "REQ-3": { ...rule, home: "GRD-9" } }).join(), /neither a grid/);
  assert.match(
    placed({ "REQ-1": root, "REQ-3": { ...rule, surfaces: ["route:GET /v1/things"] } }).join(),
    /belong to a business node/,
  );
  const promise: Ledger["promises"][string] = {
    name: "p",
    ja: "約束",
    requirement: "REQ-3",
    origin: "amate",
    state: "current",
    operations: [],
    settings: [],
  };
  const ledgerOf = (requirements: Ledger["requirements"]): Ledger => ({
    requirements,
    promises: { "PRM-1": promise },
    tests: {},
    mutations: [],
  });
  assert.deepEqual(promiseGrids(ledgerOf({ "REQ-1": root, "REQ-3": rule }), cells).get("PRM-1"), ["GRD-1", "GRD-4"]);
  assert.deepEqual(
    promiseGrids(ledgerOf({ "REQ-1": root, "REQ-3": { ...node, name: "kid", parent: "REQ-1" } }), cells).get("PRM-1"),
    ["GRD-4"],
  );
});

const SPLIT_GRID_SIDES = Array.from({ length: 15 }, (_, at) => `PRM-${349 + at}`);

test("split control: the grid side of a promise split between the business tree and a grid belongs to a grid", () => {
  const belongs = promiseGrids(ledger, GRIDS);
  for (const id of SPLIT_GRID_SIDES.filter((id) => ledger.promises[id]?.state !== "retired"))
    assert.ok(belongs.get(id)?.length, `${id} is the grid side of a split and belongs to no grid; cite it in a cell`);
});

test("only a large requirement names the code areas it covers, and every area it names exists", () => {
  const areas = new Set(codeAreas(REPO));
  for (const [id, r] of Object.entries(requirements)) {
    if (!r.covers) continue;
    assert.equal(r.level, "large", `${id}: only a large requirement covers code areas`);
    for (const area of r.covers) assert.ok(areas.has(area), `${id}: covers ${area}, which is not a code area`);
  }
});

test("the code areas are every dir and file directly under src/ and plugins/ in the commit, and cli/src as one", () => {
  const areas = codeAreas(REPO);
  const listed = ["src/", "plugins/"].flatMap((top) =>
    execFileSync("git", ["ls-tree", "--name-only", "HEAD", top], { cwd: REPO, encoding: "utf8" })
      .split("\n")
      .filter(Boolean),
  );
  assert.deepEqual([...areas].sort(), [...listed, "cli/src"].sort());
  assert.ok(areas.includes("src/api"));
  assert.ok(areas.includes("src/wiring.ts"));
});

test("the tree's head names every code area that no current requirement covers", () => {
  const large = { level: "large", parent: "", origin: "amate" } as const;
  const head = requirementsMarkdown(
    {
      requirements: {
        "REQ-1": { ...large, name: "a", state: "current", covers: ["src/a"] },
        "REQ-2": { ...large, name: "b", state: "retired", covers: ["src/b"] },
      },
      promises: {},
      tests: {},
      mutations: [],
    },
    ["src/a", "src/b", "src/c"],
  ).split("## 要件")[0]!;
  assert.match(head, /3 のうち、要件が 1 つでも掛かっているのは 1、1 つも無いのは 2。/);
  assert.match(head, /要件の無い区分: `src\/b`、`src\/c`\n/);
});

test("the tree marks a retired promise the way it marks a retired requirement, and leaves a current one unmarked", () => {
  const promise: Omit<Ledger["promises"][string], "state"> = {
    name: "p",
    ja: "約束",
    requirement: "REQ-1",
    origin: "amate",
    operations: [],
    settings: [],
  };
  const tree = requirementsMarkdown(
    {
      requirements: { "REQ-1": { level: "large", parent: "", origin: "amate", name: "a", state: "current" } },
      promises: { "PRM-1": { ...promise, state: "current" }, "PRM-2": { ...promise, state: "retired" } },
      tests: {},
      mutations: [],
    },
    [],
  ).split("## 要件")[1]!;
  assert.match(tree, /^ {2}- PRM-1 約束（AMATE）—— /m);
  assert.match(tree, /^ {2}- PRM-2 約束（AMATE、retired）—— /m);
});

test("every code area is covered by a current large requirement of the business tree, so an area upstream adds is assigned when it lands", () => {
  const claimed = coveredAreas(ledger);
  assert.deepEqual(
    codeAreas(REPO).filter((area) => !claimed.has(area)),
    [],
    "assign each listed area to a large requirement's covers in .vicara/ledger/requirements.json",
  );
});

const BUILT_AT_RUNTIME_CEILING = 31;

test("each test is a tracked file, checks promises that exist, and its name is in its file as written unless marked built at runtime", () => {
  const tracked = new Set(execFileSync("git", ["ls-files"], { cwd: REPO, encoding: "utf8" }).split("\n"));
  const built: string[] = [];
  for (const [id, t] of Object.entries(tests)) {
    assert.ok(tracked.has(t.file), `${id}: ${t.file} is not a tracked file`);
    assert.ok(t.promises.length > 0, `${id}: checks no promise`);
    for (const p of t.promises) assert.ok(isKeyOf(promises, p), `${id}: checks ${p}, which is not a promise`);
    if (!t.name) continue;
    const source = readFileSync(join(REPO, t.file), "utf8");
    const written = source.includes(t.name) || source.includes(t.name.replaceAll("'", "\\'"));
    if (t.built_at_runtime) {
      built.push(id);
      assert.ok(t.runner, `${id}: a name built at runtime needs a runner to see it`);
      assert.ok(!written, `${id}: marked built at runtime, but the name is in ${t.file} as written; drop the mark`);
    } else assert.ok(written, `${id}: ${t.file} has no "${t.name}"`);
  }
  assert.ok(
    built.length <= BUILT_AT_RUNTIME_CEILING,
    `${built.length} names are marked built at runtime, above ${BUILT_AT_RUNTIME_CEILING}; write the name out instead`,
  );
});

test("a promise is not filed under a requirement that does not exist yet", () => {
  for (const [id, p] of Object.entries(promises))
    if (p.requirement && p.state === "current")
      assert.notEqual(
        requirements[p.requirement]!.state,
        "planned",
        `${id}: its requirement ${p.requirement} is only planned`,
      );
});

test("a key written twice in one object is found however it is spelled or laid out", () => {
  assert.equal(repeatedKey('{"a": 1, "a": 2}'), "a");
  assert.equal(repeatedKey('{"_\\"x": [], "a": {"b": 1}, "a": 3}'), "a");
  assert.equal(repeatedKey('{"a-b": 1, "a\\u002db": 2}'), "a-b");
  assert.equal(repeatedKey('{"a": {"k": "{:}"}, "b": {"k": 1}, "c": [{"k": 1}, {"k": 2}]}'), undefined);
  assert.equal(repeatedKey(readFileSync(join(REPO, ".vicara/ledger/tests.json"), "utf8")), undefined);
});

const UPSTREAM_FILES_THE_FORK_CHANGES_AROUND_NAMED_TESTS: Record<string, string> = {
  "test/harness-sessions.test.ts":
    "The fork asks a trigger whether the person still manages the scope it writes to, so the stand-in for the trigger answers that. A wait names its conversation here, so the three calls that wait pass it; the three lines are listed in UPSTREAM_LINES_THE_FORK_REPLACES",
  "test/execute-scratch.test.ts":
    "The fork adds one test, that the scratch computer carries the run's identity, and one refusal of a credential that would set it. No upstream line changes",
  "test/secret-masking.test.ts":
    "The fork adds one test, that the run's identity is not masked. No upstream line changes",
  "test/deployment-live-smoke-routes.test.ts":
    "The fork's API adds a sentence people can read to an error body that carries only a code, so the expected body here gains `message`. The status and the code are upstream's; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES",
  "test/runtime-config-person-authority.test.ts":
    "The fork's API adds a sentence people can read to an error body that carries only a code, so the expected body here gains `message`. The status and the code are upstream's; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES",
  "test/ui-canvas.test.ts":
    "The fork's API adds a sentence people can read to an error body that carries only a code, so the expected body here gains `message`. The status and the code are upstream's; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES",
  "test/voice-routes.test.ts":
    "The fork's API adds a sentence people can read to an error body that carries only a code, so the expected body here gains `message`. The status and the code are upstream's. No test an upstream promise names changes",
  "cli/test/docker-secrets.test.ts":
    "The fork gives the first test an environment value of spaces for an optional secret, which rewords the assertion on it, and makes the check on a plugin without core access read the command that starts it, not the one that removes an old copy; its CAPABILITY_SECRET and PORTAL_IDENTITY_SECRET are long enough for the fork, which refuses shorter ones (PRM-1584); each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. It also adds one test on a blank DATABASE_URL (PRM-1582)",
  "cli/test/fly-secrets.test.ts":
    "The fork adds one test on a required secret that has no value (PRM-1586). No upstream line changes",
  "plugins/portal/test/invite-routes.test.ts":
    "The fork's page script reads its sentences from the page, so the stand-in for the page carries them; the two replaced lines are listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "plugins/portal/test/local-auth-bypass.test.ts":
    "The fork sends a bypass sign-in to the audit log, so the stand-in for core records it and the first test checks it (PRM-1587). No upstream line changes",
  "test/postgres-store.test.ts":
    "The fork gives two ordering tests, on conversation pins and on session pages, a clock that moves with every reading, so a tie in milliseconds does not leave the order to a random id. The test PRM-283 names and every assertion stay upstream's",
  "test/ci-watch.test.ts":
    "The fork drops a 200 ms request timeout from one call, so a slow machine does not end the request early; the replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/deploy-always-on.test.ts":
    "The fork's app changes take the acting person as a required argument, so the calls in this file pass one; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/deploy-app-only.test.ts":
    "The fork's app changes take the acting person as a required argument, so the calls in this file pass one; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/deploy-embed-ancestors.test.ts":
    "The fork's app changes take the acting person as a required argument, so the calls in this file pass one; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/deploy-reap.test.ts":
    "The fork's app changes take the acting person as a required argument, so the calls in this file pass one; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/deploy-restore.test.ts":
    "The fork's app changes take the acting person as a required argument, so the calls in this file pass one; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/deploy-subdomain-reach.test.ts":
    "The fork's app changes take the acting person as a required argument, so the calls in this file pass one; each replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/control-service.test.ts":
    "The fork adds three cron tests (a write grant that ends with membership, and two on persona writers) and audit-row checks inside the cron and webhook tests, and lets a persona writer pause a loop's cron. The one test an upstream promise names here (PRM-1484, a Slack bot's turn) is upstream's own text",
  "test/skill-grant-autoload.test.ts":
    "Upstream asks for the forged grant alone, which also comes back empty when grants are never read, so one test is added that asks for it beside a real grant (PRM-230). No upstream line changes",
  "cli/test/aws.test.ts":
    "The waits and limits that QM_AWS_LIVE_PROBE_POLL_MS, QM_AWS_LIVE_PROBE_DEADLINE_MS, QM_AWS_ROLLOUT_POLL_MS and QM_AWS_DB_MAX_RESTORE_LAG_MS set had no test, so three tests and one helper are added after upstream's last test, where the fake AWS they need is defined. No upstream line changes",
  "test/identity-offboarding.test.ts":
    "Upstream's capability token names a person who cannot sign in, so it is refused before the route's own check is reached. One test is added that sends a signed-in member's token (PRM-200). No upstream line changes",
  "test/session-state-events.test.ts":
    "Upstream's wait is already met by the settle of the parked turn, so lines are added that wait for the settle stamped with the failed run's own finish time (PRM-286). No upstream line changes",
  "test/tenant-sandbox-shape.test.ts":
    "Upstream waits a fixed 100 ms before the abort, by which time the fake command can already have ended and no second exec call follows. The one line that waits, listed in UPSTREAM_LINES_THE_FORK_REPLACES, waits for the first exec call instead, and one line is added that waits for the second (PRM-1067)",
  "test/watchers.test.ts":
    "メールは持ち主だけが使うという決まりに合わせ、fork がグループの範囲と許しでの Gmail の見張りを断つ。上流の試験の書き換えは UPSTREAM_TESTS_THE_FORK_REWRITES に名で挙げる 3 本だけ。時刻の式の 1 行は、要件の道具が入口の試験として読めるよう割り算を掛け算に書き換え、UPSTREAM_LINES_THE_FORK_REPLACES に挙げる",
  "test/api-validation.test.ts":
    "上流 bba5fd088b が系の口 POST /v1/grants を消し、本文の崩れた /v1/grants が 400 を返す 1 行も消したので、同じ求めが 404 を返すことを確かめる 1 行を同じ試験に足す（約束 PRM-302 の 404 の句）。PRM-405 が名指す上流の試験は書き換えない",
  "test/share-verb.test.ts":
    "決め B に合わせ、偽の App に managesGrants と opensPrivateThings を、ACL の組み立てに manages と administers を足し、組織の持ち物の試験を 1 本足す。上流の試験の書き換えは UPSTREAM_TESTS_THE_FORK_REWRITES に名で挙げる 3 本だけ",
  "test/cron-scheduler.test.ts":
    "fork が TriggerDeps の managesScope を必須にしたので、組み立てに `managesScope: async () => false` の 1 行を足す（persona の発火は従来の未配線と同じく飛ばす）。上流の試験は書き換えない",
  "test/cron-scope-shared.test.ts":
    "fork が TriggerDeps の managesScope を必須にしたので、組み立てに `managesScope: async () => false` の 1 行を足す（persona の発火は従来の未配線と同じく飛ばす）。persona の発火の門を上流の personas.role から managesScope の 1 つにまとめたので、describe の中の名指されていない 2 本の試験で personas.role を使う行を managesScope に書き換える（置き換えた上流の行は UPSTREAM_LINES_THE_FORK_REPLACES に 1 行ずつ挙げる）",
  "test/principal-links.test.ts":
    "fork が鍵束の組み立てに持ち主が有効かを返す依存 ownerActive を足したので、組み立てに `ownerActive: async () => true` の 1 行を足す。上流の試験は書き換えない",
  "test/user-model-auth-injection.test.ts":
    "fork が鍵束の組み立てに持ち主が有効かを返す依存 ownerActive を足したので、2 つの組み立てにそれぞれ `ownerActive: async () => true` の 1 行を足す。上流の試験は書き換えない",
  "test/keychain-ask.test.ts":
    "fork が TriggerDeps の managesScope を必須にしたので、組み立てに `managesScope: async () => false` の 1 行を足す（persona の発火は従来の未配線と同じく飛ばす）。上流の試験は書き換えない",
  "test/keychain-approval-card.test.ts":
    'fork が Slack の鍵の承認の deps に配備の翻訳器 t を必須で足したので、組み立てに `t: translator("en")` の 1 行を足し、ja の配備で失敗の文が日本語になる試験を 1 本足す。取り込み 2026-12-19 の載せ直しが keychainApprovalMessage と deliverKeychainCard の頭に翻訳器を足したので、PRM-114・PRM-115 が名指す最後の試験より前の上流の呼び出しに `en` を渡す（その 5 行は UPSTREAM_LINES_THE_FORK_REPLACES に 1 行ずつ挙げる）。上流の試験の確かめは書き換えない',
  "test/monitor-poller.test.ts":
    "fork が TriggerDeps の managesScope を必須にしたので、組み立てに `managesScope: async () => false` の 1 行を足す（persona の発火は従来の未配線と同じく飛ばす）。上流の試験は書き換えない",
  "test/reach.test.ts":
    "fork が TriggerDeps の managesScope を必須にしたので、組み立てに `managesScope: async () => false` の 1 行を足す（persona の発火は従来の未配線と同じく飛ばす）。上流の試験は書き換えない",
  "test/webhook-receiver.test.ts":
    "fork が TriggerDeps の managesScope を必須にしたので、組み立てに `managesScope: async () => false` の 1 行を足す（persona の発火は従来の未配線と同じく飛ばす）。上流の試験は書き換えない",
  "test/inbox-loops-browser.test.ts":
    "fork が PRM-133 を core の route の形に書き直し、サインインした本人のループだけを開き、別の人を名乗る頼みを断ることを確かめる試験を同じ file に足す。上流の試験は書き換えない",
  "test/admin-browser.test.ts":
    "fork が PRM-241・PRM-250 を core の route の形に書き直し、サインインしていないブラウザを断ること・ファイルの取り出しの決まり・ページの referrer と form-action を確かめる試験を同じ file に足す。上流の試験と setup は書き換えない",
  "test/postgres-run-activity-store.test.ts":
    "The fork adds one test on activity older than an hour (PRM-1530), with the import it needs. No upstream line changes",
  "test/postgres-audit-log.test.ts":
    "fork が、監査の行を run で引く・失った行を運用者に見せる・打ち直すことを確かめる試験を同じ file に足す。PRM-86・PRM-87 が名指す上流の 2 本は書き換えない",
  "test/swarms.test.ts":
    "fork が、会話から抜けた人が群れを失い、群れの名簿の確かめが抜けた変化も捕まえ、抜けた人が作業者の会話に入らず発言もできないことを確かめる試験を同じ file に足す。PRM-277・PRM-278・PRM-279 が名指す上流の試験は書き換えない",
  "test/admin-agent-capability.test.ts":
    "The fork adds tests that writing another scope's notebook or files, setting or resetting a person's onboarding, and changing a person's own cron, skill or persona follow the same DM or Open rule as reading. The test PRM-247 names about a cron's answer gains two lines that open the channel before the changes, and the helper that mints a token names the audience it was minted for. No upstream line changes",
  "test/environment-routes.test.ts":
    "fork が、作業場の一覧が求めた人の見える会話だけを返し、作った会話が見えない人には作業場の id を出さないことを確かめる試験を同じ file に足す。非公開のチャンネルはその試験の中で名簿に足し、上流の setup は書き換えない。PRM-180 が名指す上流の試験は書き換えない",
  "test/model-credential-route.test.ts":
    "fork が、保存した鍵を消すと env の鍵に戻ること、戻した後も無効化が env の鍵を止めること、管理者でない者は戻せないこと、店が記録を消すことを確かめる試験を同じ file に足し、戻しの後の状態を一覧の読み直しで確かめる形に直す。PRM-213 が名指す上流の試験は書き換えない",
  "test/oauth.test.ts":
    "fork が、Microsoft と Outlook の接続・メールの鍵・Slack の画像の転送を確かめる試験を同じ file に足す。PRM-460・PRM-461・PRM-462 が名指す上流の試験は書き換えない",
  "test/admin-resources.test.ts":
    "fork が、安全の旗の問い合わせ・古いモデルの選択・取り込みの持ち越し・Postgres への移し・管理者でない人の設定の一覧と安全の旗の読みの断りを確かめる試験を同じ file に足す。PRM-471 が名指す上流の試験は書き換えない",
  "test/mcp-connectors.test.ts":
    "fork が、MCP の呼び出しの監査・メールの鍵を送らないこと・Outlook の受信箱・手元の fetch を確かめる試験を同じ file に足す。PRM-484 が名指す上流の試験は書き換えない",
  "plugins/portal/test/oidc.test.ts":
    "fork が、OIDC の発見と onboarding を確かめる試験を同じ file に足す。PRM-488 が名指す上流の試験は書き換えない",
  "test/loop-ingress.test.ts":
    "fork が、取り込みの設定が持ち主を名指す監査の行を残すこと・送信済みから開いた会話を持ち主の事象で作業に戻さないことを確かめる試験を同じ file に足す。PRM-498 が名指す上流の試験は書き換えない",
  "test/gmail-sent-route.test.ts":
    "fork が送信済みの読みの失敗を errors に記録するので、上流の試験 Gmail upstream failures map to reconnect, not found, or retry responses without upstream bodies の組み立てに tenant と errors を足し、import に testTenant の 1 行を足す。PRM-58 が名指す上流の試験は書き換えない",
  "test/sent-chat.test.ts":
    "fork が ensureSentChat に持ち主を名指す監査の行を足したので、名指された 2 本の組み立てに tenant の 1 行と auditLog を渡す行を足し、名指されない試験の組み立ても同じく合わせ、import に testTenant の 1 行を足す。PRM-135 が名指す上流の試験の行は書き換えない",
  "test/personal-model-account.test.ts":
    "fork が、本人の AI の状態がサインインの結び先の id で人を名指すことを確かめる試験を同じ file に足し、PRM-515 が名指す上流の試験の応答の確かめに principalId の 1 行を足す。fork が、個人の AI 接続の 6 つの道がほかの人を名指す求めを断ることを確かめる試験を同じ file の末尾に足す。上流の行は書き換えない",
  "test/gmail-mime.test.ts":
    "The fork adds one test at the end of the file, on what the read command prints (PRM-2011). No upstream line changes",
  "test/session-pins.test.ts":
    "fork が、ピンを付けて外すとどちらも誰がしたかを名指す監査の行が残ることを確かめる試験を同じ file に足し、上流の setup の createServer に auditLog を渡す 1 行を足す。PRM-527 が名指す上流の試験は書き換えない",
  "test/session-syscalls-delegation.test.ts":
    "fork が、2 本の試験の組み立てでストアに試験の DB を 1 つ共有させるため、UPSTREAM_LINES_THE_FORK_REPLACES の行を置き換え、その DB を受ける 1 行をそれぞれに足す。上流が test/session-syscalls.test.ts からこの file を分けたときに一緒に移った。PRM-589 が名指す上流の試験はほかに書き換えない",
  "plugins/web-ui/test/admin/users-page.test.ts":
    "fork が、管理者にするときと管理者として招くときの両方で、画面が先に尋ね、良いと答えたときだけ求めを送ることを確かめる試験を同じ file に足す。上流の試験は書き換えない",
  "test/web-run-ownership.test.ts":
    "fork が、まだ始まっていない回の取り下げを起こした本人だけにしたので、同じ会話の他の会員が取り下げられないことを確かめる試験と、その組み立ての関数を同じ file に足す。上流の試験は書き換えない",
  "test/memory-http.test.ts":
    "fork が、管理者でない人の記憶のノートを消す求めが 403 で断られノートが減らないことを確かめる試験を同じ file に足す。PRM-303 が名指す上流の試験は書き換えない",
  "test/skill-packs-routes.test.ts":
    "fork が、管理者でない人のパックの目録・設定の変更・取り外し・同期が 403 で断られ、断られた変更と取り外しがパックを変えないことを確かめる試験を同じ file に足す。PRM-356 が名指す上流の試験は書き換えない",
  "test/auth-gate.test.ts":
    "fork が、署名の無い求めに面の仕組みの口とカスタム絵文字の一覧が 401 で答え、断られた書きが何も変えないことを確かめる試験を同じ file に足す。PRM-545 が名指す上流の試験は書き換えない",
  "test/portal-identity-gate.test.ts":
    "fork が、ほかの人を名指す記憶の消去・新しい会話・OAuth の始めがサインインした本人の名前でだけ動き、断られた消去と会話が何も変えないことを確かめる試験を同じ file に足す。PRM-198・PRM-499 が名指す上流の試験は書き換えない",
  "test/files-http.test.ts":
    "fork が、使えない範囲へのファイルの持ち込みが null でファイルを残さないことを確かめる試験を同じ file の末尾に足す。PRM-163・PRM-400・PRM-401・PRM-402 が名指す上流の試験は書き換えない",
  "test/keychain.test.ts":
    "fork が、署名のある印なしの求めとほかの人の印では鍵束の鍵を消せないことを確かめる試験を、server を持つ describe の末尾に足し、import に signRequest の 1 行を足す。fork が鍵束の組み立てに依存 ownerActive を足したので、各組み立てに `ownerActive: async () => true` の 1 行を足し、1 行に収まらなくなった 4 つの組み立てを UPSTREAM_LINES_THE_FORK_REPLACES の行で開きの行に置き換えて引数を 1 行ずつに開く。まだ共有していない鍵の一覧の試験は、求めを手伝いの関数でなく直の fetch で送る 1 行に置き換える（同じ名の手伝いが file に 3 つあり、入口の試験と確かめられないため）。PRM-547 が名指す上流の試験は書き換えない",
  "test/personal-runtime-picker.test.ts":
    "fork が、見出しのピンの読み書きが本人の範囲と属する範囲の外で断られることを確かめる試験を同じ file の末尾に足す。PRM-216 が名指す上流の試験と setup は書き換えない",
  "test/agent-conversations-route.test.ts":
    "fork が、署名のある印なしの求めに会話の一覧が 401 で断ることを確かめる試験を同じ file の末尾に足し、import に signRequest の 1 行を足す。PRM-523 が名指す上流の試験は書き換えない",
  "test/suggested-activities-route.test.ts":
    "fork が、署名した本人と違う人のおすすめを消す求めが 403 で何も消さないことを確かめる試験を同じ file の末尾に足す。PRM-510 が名指す上流の試験は、fork の API が記号だけのエラーに人が読む文を添えるので、断りの本文の期待 2 か所に `message` が増える行だけを書き換え、UPSTREAM_LINES_THE_FORK_REPLACES に挙げる",
  "test/swarm-api.test.ts":
    "fork が、会話を見られなくなった人の群れの読みと capability の無い群れの読みが 403 で断られることを確かめる試験を同じ file の末尾に足す。PRM-548 が名指す上流の試験は書き換えない",
  "plugins/portal/test/proxy-errors.test.ts":
    "fork が、TMP_TTL_S 3600 に合わせて、上流の試験 consumeState: single-use, TTL-bounded, never wholesale-wiped の期限と保持の上限 2 つを 60 分と 2 時間に書き換える。PRM-454 が名指す上流の 2 本と setup は書き換えない",
  "test/config.test.ts":
    "fork が、空白を付けた env・空の env・本番の判定・既定の言語・byte store・S3 の名・記憶の設定の読みを確かめる試験を同じ file に足し、Render の発行の試験を DEPLOY_PROVIDER=render を起動で断る試験に置き換える。PRM-1030・PRM-1034・PRM-1036・PRM-1037 が名指す上流の試験は書き換えない",
  "plugins/portal/test/entry.test.ts":
    "fork が、空白を付けた NODE_ENV も本番と数えることと、JSON の object でない PORTAL_APPLE_APP_SITE_ASSOCIATION を理由をログに出して閉じたままにすることを確かめる試験を同じ file に足し、JWKS の試験の誤りの文の 1 行を UPSTREAM_LINES_THE_FORK_REPLACES の行に置き換える。PRM-1033 が名指す上流の試験は書き換えない",
  "plugins/web-ui/test/browser-errors.test.ts":
    "fork が、ブラウザの誤りの報告から中身を捨て、手元の資産の位置だけを残し、伏せ字を SDK の失敗でも外さないことを確かめる試験に、上流の HTTP の失敗の試験を置き換える。PRM-1038 が名指す上流の試験は書き換えない",
  "plugins/web-ui/test/browser-timing.test.ts":
    "fork が、上流の実ブラウザの SDK が page の URL と求めの中身を残す試験を、伏せ字にした page load と求めの時間だけを送る試験に置き換える。PRM-1038 が名指す上流の試験は書き換えない",
  "test/provider-endpoints.test.ts":
    "fork が、上流の試験 parseProviderBaseUrl rejects bad values の末尾に、空の query と空の fragment の URL を断る 2 行を足す。PRM-1028 の文の「空のものも」はこの 2 行が確かめる。上流の行は書き換えない",
  "test/keychain-connector-refresh.test.ts":
    "fork が鍵束の組み立てに依存 ownerActive を足したので、組み立ての関数に `ownerActive: async () => true` の 1 行を足す。PRM-1101 が名指す上流の試験は書き換えない",
  "test/slack-managed-tenants.test.ts":
    "fork が Slack の入れ込みの口に監査の記録を足したので、組み立ての deps に `auditLog: { record() {} }` を足した 1 行で UPSTREAM_LINES_THE_FORK_REPLACES の行を置き換える。PRM-1065 が名指す上流の試験の assert は書き換えない",
  "test/refusal-admin-link-integration.test.ts":
    "The fork's refusal text takes the translator of the deployment as a required argument, so the call in this file passes the English one and one import line is added; the replaced line is listed in UPSTREAM_LINES_THE_FORK_REPLACES. No assertion changes",
  "test/web-me.test.ts":
    "fork が、/me の principalId と WEB_UI_PROFILE_URL の profileUrl を確かめる行と試験を同じ file に足す。なりすましの試験に足した principalId と profileUrl の 2 行は PRM-1100 の文に入れない。PRM-1100 が名指す上流の試験の行は書き換えない",
  "plugins/auth/test/config.test.ts":
    "The fork adds one test after upstream's last: a NODE_ENV that carries whitespace still counts as production. PRM-1554 names it. No upstream line changes",
  "plugins/auth/test/email.test.ts":
    "The fork writes the sign-in email in the deployment's language, so one import and the t and lang arguments of two calls are added. No upstream line changes",
  "test/turns-body-guard.test.ts":
    "The fork adds one test, for the systemDisplay mark that only the fork has. PRM-1553 names it. No upstream line changes",
  "test/tenant-background-crons.test.ts":
    "The fork's scheduler and loop service ask two more questions, who manages a shared place and whether the owner is still active, so the stand-ins answer them. No upstream line and no assertion changes",
  "test/tenant-background-loops.test.ts":
    "The fork's watcher service asks who manages a shared place, so the stand-in answers it. No upstream line and no assertion changes",
  "test/memory-tidy.test.ts":
    "The fork's scheduler asks who manages a shared place, so the stand-in answers it. No upstream line and no assertion changes",
  "test/run-trigger.test.ts":
    "The fork makes managesScope a required part of TriggerDeps, so the stand-in passes one that answers no. No upstream line changes",
};

function git(repo: string, args: string[], encoding: BufferEncoding = "utf8"): string {
  return execFileSync("git", ["--no-replace-objects", ...args], { cwd: repo, encoding, maxBuffer: 1024 * 1024 * 1024 });
}

function treeAt(repo: string, rev: string): Map<string, string> {
  const tree = new Map<string, string>();
  for (const entry of git(repo, ["ls-tree", "-r", "-z", rev]).split("\0").filter(Boolean)) {
    const path = entry.slice(entry.indexOf("\t") + 1);
    if (tree.has(path)) throw new Error(`${rev} lists ${path} twice`);
    tree.set(path, entry.split("\t")[0]!);
  }
  return tree;
}

function notAsHead(repo: string, files: string[], head: Map<string, string>): string[] {
  const staged = new Set(git(repo, ["diff", "--cached", "--name-only", "--no-renames", "-z"]).split("\0"));
  const plain = files.flatMap((file) => {
    const stat = lstatSync(join(repo, file), { throwIfNoEntry: false });
    return stat?.isFile() ? [{ file, mode: stat.mode & 0o100 ? "100755" : "100644" }] : [];
  });
  const oids = git(repo, ["hash-object", "--no-filters", "--", ...plain.map((p) => p.file)]).split("\n");
  const disk = new Map(plain.map(({ file, mode }, at) => [file, `${mode} blob ${oids[at]}`]));
  return files.filter((file) => staged.has(file) || disk.get(file) !== head.get(file));
}

function keepsEveryLine(upstream: string[], fork: string[]): boolean {
  let kept = 0;
  for (const line of fork) if (kept < upstream.length && line === upstream[kept]) kept++;
  return kept === upstream.length;
}

function mentions(text: string, held: ReadonlySet<string>): boolean {
  return [...held].some((name) => {
    if (text.includes(name)) return true;
    try {
      return new RegExp(name).test(text);
    } catch {
      return true;
    }
  });
}

function unheldTestLines(text: string, held: ReadonlySet<string>, rewritten: ReadonlySet<string>): Set<number> {
  const source = ts.createSourceFile("test.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lineOf = (at: number) => text.slice(0, at).split("\n").length - 1;
  const lines = new Set<number>();
  const isRegistrar = (node: ts.Node): boolean =>
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    ["describe", "suite", "test", "it"].includes(node.expression.text);
  const registersInTextOrder = (node: ts.Node): boolean => {
    for (let at = node.parent; !ts.isSourceFile(at); at = at.parent) {
      const callback = (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) && isRegistrar(at.parent);
      const inOrder =
        ts.isBlock(at) ||
        ts.isExpressionStatement(at) ||
        ts.isIfStatement(at) ||
        ts.isIterationStatement(at, false) ||
        isRegistrar(at) ||
        callback;
      if (!inOrder) return false;
    }
    return true;
  };
  const mayBeHeld = (node: ts.Node): boolean =>
    (ts.isCallExpression(node) && node.arguments[0] !== undefined && mentions(node.getText(source), held)) ||
    (isRegistrar(node) && !ts.isStringLiteralLike((node as ts.CallExpression).arguments[0] ?? node));
  const mayRegisterHeld = (node: ts.Node): boolean =>
    mayBeHeld(node) || (ts.forEachChild(node, mayRegisterHeld) ?? false);
  const heldOutOfOrder = (node: ts.Node): boolean =>
    (mayBeHeld(node) && !registersInTextOrder(node)) || (ts.forEachChild(node, heldOutOfOrder) ?? false);
  if (heldOutOfOrder(source)) return lines;
  const lastHeld = Math.max(
    -1,
    ...source.statements.filter((statement) => mayRegisterHeld(statement)).map((statement) => statement.getEnd()),
  );
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue;
    const {
      expression: callee,
      arguments: [title, ...rest],
    } = statement.expression;
    const [start, end] = [statement.getStart(source), statement.getEnd()];
    const ownsItsLines =
      text.slice(text.lastIndexOf("\n", start - 1) + 1, start).trim() === "" &&
      text.slice(end, text.indexOf("\n", end) === -1 ? text.length : text.indexOf("\n", end)).trim() === "";
    if (
      ts.isIdentifier(callee) &&
      (callee.text === "test" || callee.text === "it") &&
      title &&
      ts.isStringLiteralLike(title) &&
      rest.length > 0 &&
      rest.every((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) &&
      !mentions(statement.getText(source), held) &&
      (start > lastHeld || rewritten.has(title.text)) &&
      ownsItsLines
    )
      for (let line = lineOf(start); line <= lineOf(end); line++) lines.add(line);
  }
  return lines;
}

const UPSTREAM_TESTS_THE_FORK_REWRITES: Record<string, Record<string, string>> = {
  "test/postgres-store.test.ts": {
    "pg conversation pins: add, list, remove, and delete with the session":
      "Two rows written within one millisecond tie, and the store then orders them by a random id, so the fork gives the store a clock that moves with every reading. No assertion changes",
    "pg session pages sort by the person's last message, which appends keep":
      "For the same reason the fork gives this store that clock too. No assertion changes",
  },
  "test/control-service.test.ts": {
    "webhook create waits on a sign-off, then surfaces the inbound url + the secret verbatim; list elides; disable is owner-gated":
      "The fork reads the audit log at the end of this test, so its setup line also takes `built`. The fork's promise PRM-583 names it",
    "a persona's writers give it a webhook and a file; its readers get them and can add nothing":
      "In the fork whoever may edit a persona's cron may also pause it when a loop made it, so the one line about pausing is reversed, and a reader is still refused",
  },
  "test/watchers.test.ts": {
    "a standing grant wakes its delegate in that group only and stops on revocation":
      "メールは持ち主だけが使うという決まりで、グループの範囲と許しでの見張りは断られるので、fork は同じ場所で逆を確かめる試験に書き換える（約束 PRM-1370）",
    "an org admin outside a group runs a watch there on its standing grant and pauses anyone's":
      "A watch in a group's scope is refused here (PRM-1370), so the admin's new watch is refused, a stored one stops, and pausing another person's watch is checked on that person's own watch",
    "watchers resolve delivery destinations, default to owner DM, and surface delivery health":
      "The test marks a run's result unreadable without a finish time, so the fork gives that run the time after the last one it acknowledged",
  },
  "test/share-verb.test.ts": {
    "an editor can share every artifact type onward, but cannot move it or touch the owner's access":
      "決め B（共有の足し外しは acl-store の canManage を持つ人だけ）で、書く権限の付与では共有を先へ渡せず外せもしないので、fork は同じ場所で逆を確かめる試験に書き換える",
    "an org admin can share a teammate's personal artifact without any grant, but not change the owner's access":
      "決め B（共有の足し外しは acl-store の canManage を持つ人だけ）で、組織の管理者も同僚の個人の持ち物は共有も外しもできないので、fork は同じ場所で逆を確かめる試験に書き換える",
    "a team member who didn't create a team-owned skill can share it onward; a token without their authority cannot move it out":
      "決め B（共有の足し外しは acl-store の canManage を持つ人だけ）で、チャンネルの書く権限では共有を先へ渡せないので、その 1 行を逆にする。これを名指す PRM-578・PRM-580 は amate の約束",
  },
};

const UPSTREAM_LINES_THE_FORK_REPLACES: Record<string, Record<string, string>> = {
  "test/watchers.test.ts": {
    "  const timestamp = (sequence: number) => `${Math.ceil(Date.now() / 1000)}.00000${sequence}`;":
      "  const timestamp = (sequence: number) => `${Math.ceil(Date.now() * 0.001)}.00000${sequence}`;",
  },
  "test/harness-sessions.test.ts": {
    "  const [progress] = (await harness.wait(s.id, 0, 0))!.events;":
      "  const [progress] = (await harness.wait(s.id, 0, 0, starter))!.events;",
    "  const waited = harness.wait(s.id, undefined, 5_000);":
      "  const waited = harness.wait(s.id, undefined, 5_000, starter);",
    "  assert.equal((await harness.wait(s.id, undefined, 0))?.timedOut, true);":
      "  assert.equal((await harness.wait(s.id, undefined, 0, starter))?.timedOut, true);",
  },
  "test/deployment-live-smoke-routes.test.ts": {
    '    assert.deepEqual(await refused.json(), { error: "deployment_smoke_superseded" });':
      "    assert.deepEqual(await refused.json(), {",
  },
  "test/runtime-config-person-authority.test.ts": {
    '    assert.deepEqual(await res.json(), { error: "authority_required" });':
      "    assert.deepEqual(await res.json(), {",
  },
  "test/suggested-activities-route.test.ts": {
    '    result: { error: "not_found" },':
      '    result: { error: "not_found", message: "Not found, or you don\'t have access to it." },',
    '    result: { error: "forbidden" },': "    result: {",
  },
  "test/ui-canvas.test.ts": {
    '    assert.deepEqual([stale.status, await body(stale)], [409, { error: "stale_revision" }]);':
      "    assert.deepEqual(",
  },
  "test/refusal-admin-link-integration.test.ts": {
    '  const note = refusalNote(got!.result!, "channel");':
      '  const note = refusalNote(got!.result!, "channel", translator("en"));',
  },
  "cli/test/docker-secrets.test.ts": {
    '  CAPABILITY_SECRET: "capability-supersecret",': '  CAPABILITY_SECRET: "capability-supersecret-of-32-characters",',
    '  PORTAL_IDENTITY_SECRET: "portal-identity-supersecret",':
      '  PORTAL_IDENTITY_SECRET: "portal-identity-supersecret-of-32-characters",',
    '  assert.doesNotMatch(envFiles, /^EMPTY_TOKEN=/m, "a blank optional secret with no ambient value remains unset");':
      "  assert.doesNotMatch(",
    '    .find((args) => args.includes("qm-sekrit-signer"));':
      '    .find((args) => args[0] === "run" && args.includes("qm-sekrit-signer"));',
  },
  "plugins/portal/test/invite-routes.test.ts": {
    "  const elements: Record<string, { textContent?: string; value?: string; disabled?: boolean }> = {":
      "  const elements: Record<",
    '    "invite-status": {},': '    "invite-status": {',
  },
  "test/ci-watch.test.ts": {
    '  const result = run([{ operation: "view", hang: true }, view, pass, view], ["--request-timeout-ms", "200"]);':
      '  const result = run([{ operation: "view", hang: true }, view, pass, view]);',
  },
  "test/deploy-always-on.test.ts": {
    '      await deploy.redeploy(d.id, { entrypoint: "second", files: [] });':
      '      await deploy.redeploy(d.id, { entrypoint: "second", files: [] }, "U1");',
    '          ? deploy.redeploy(d.id, { entrypoint: "third", files: [], alwaysOn: !initial })':
      '          ? deploy.redeploy(d.id, { entrypoint: "third", files: [], alwaysOn: !initial }, "U1")',
    "          : deploy.rollbackApp(d.id, 1, { alwaysOn: !initial }),":
      '          : deploy.rollbackApp(d.id, 1, "U1", { alwaysOn: !initial }),',
    "      await deploy.setAppAlwaysOn(d.id, !initial);": '      await deploy.setAppAlwaysOn(d.id, !initial, "U1");',
    "  const on = await deploy.setAppAlwaysOn(d.id, true);":
      '  const on = await deploy.setAppAlwaysOn(d.id, true, "U1");',
    "  const off = await deploy.setAppAlwaysOn(d.id, false);":
      '  const off = await deploy.setAppAlwaysOn(d.id, false, "U1");',
    "  await deploy.setAppAlwaysOn(warm.id, true);": '  await deploy.setAppAlwaysOn(warm.id, true, "U1");',
    "  await deploy.setAppAlwaysOn(d.id, true);": '  await deploy.setAppAlwaysOn(d.id, true, "U1");',
    "  await assert.rejects(deploy.setAppAlwaysOn(d.id, false), /provider unavailable/);":
      '  await assert.rejects(deploy.setAppAlwaysOn(d.id, false, "U1"), /provider unavailable/);',
    "  await deploy.setAppAlwaysOn(d.id, false);": '  await deploy.setAppAlwaysOn(d.id, false, "U1");',
  },
  "test/deploy-app-only.test.ts": {
    '    await app.renameApp(shared.id, "renamed");':
      '    await app.renameApp(shared.id, "renamed", "owner@example.test");',
  },
  "test/deploy-embed-ancestors.test.ts": {
    '  await assert.rejects(deploy.setAppEmbedAncestors(d.id, ["*"]), /embedAncestors must be an/);':
      '  await assert.rejects(deploy.setAppEmbedAncestors(d.id, ["*"], "U1"), /embedAncestors must be an/);',
  },
  "test/deploy-reap.test.ts": {
    "  await deploy.setAppAlwaysOn(d.id, true);": '  await deploy.setAppAlwaysOn(d.id, true, "U1");',
  },
  "test/deploy-restore.test.ts": {
    "  const restored = await deploy.restoreApp(d.id);": '  const restored = await deploy.restoreApp(d.id, "U1");',
    "  await assert.rejects(() => deploy.restoreApp(d.id), /runtime unavailable/);":
      '  await assert.rejects(() => deploy.restoreApp(d.id, "U1"), /runtime unavailable/);',
    "  const [first, second] = await Promise.all([deploy.restoreApp(d.id), deploy.restoreApp(d.id)]);":
      '  const [first, second] = await Promise.all([deploy.restoreApp(d.id, "U1"), deploy.restoreApp(d.id, "U1")]);',
    '  assert.equal((await deploy.restoreApp(d.id)).status, "running");':
      '  assert.equal((await deploy.restoreApp(d.id, "U1")).status, "running");',
    "    await assert.rejects(() => deploy.restoreApp(d.id), new RegExp(`failed ${failMethod}`));":
      '    await assert.rejects(() => deploy.restoreApp(d.id, "U1"), new RegExp(`failed ${failMethod}`));',
  },
  "test/deploy-subdomain-reach.test.ts": {
    '    await app.setAppEmbedAncestors(id, ["https://internal.example.com", "https://mail.google.com"]);':
      '    await app.setAppEmbedAncestors(id, ["https://internal.example.com", "https://mail.google.com"], "U1");',
  },
  "test/tenant-sandbox-shape.test.ts": {
    "      await new Promise((r) => setTimeout(r, 100));": "      await settle(() => execs() > execsBefore);",
  },
  "test/cron-scope-shared.test.ts": {
    '  it("human-owned persona triggers recheck role before idempotency, delivery, action or error notice", async () => {':
      '  it("human-owned persona triggers run only while the owner manages the persona, and otherwise skip without a run, delivery or error notice", async () => {',
    '    const fire = async (personas: TriggerDeps["personas"], spec: Partial<Parameters<typeof runTrigger>[1]>) => {':
      '    const fire = async (managesScope: TriggerDeps["managesScope"], spec: Partial<Parameters<typeof runTrigger>[1]>) => {',
    "      deps.personas = personas;": "      deps.managesScope = managesScope;",
    '      return [out.authzFailed, out.ownerLeft, out.ran, ...side, (await deps.deliveries.pending("slack")).length];':
      "      return [",
    '    const [rev, boom] = [{ role: async () => null }, { role: async () => Promise.reject(new Error("db down")) }];':
      "    const left = async () => false;",
    '    const read = { role: async (id: string, p: string) => (id === "U-carol" && p === "P1" ? ("read" as const) : null) };':
      '    const manages = async (id: string, s: string) => id === "U-carol" && s === scope;',
    '    for (const x of [{ message: "ping" }, {}]) {': '    for (const surface of ["cron", "webhook"]) {',
    "      assert.deepEqual(await fire(rev, x), [true, true, false, false, false, 0, 0]);":
      "      const out = await fire(left, { surface });",
    '      await assert.rejects(fire(undefined, x), { message: "Cannot verify the persona role for this trigger" });':
      '      assert.deepEqual(out.slice(0, 7), [true, surface === "cron" ? true : undefined, false, false, false, 0, 0]);',
    '      await assert.rejects(fire(boom, x), { message: "db down" });':
      '      await assert.rejects(fire(boom, { surface }), { message: "db down" });',
    '    assert.deepEqual((await fire(rev, { surface: "webhook" })).slice(0, 5), [true, undefined, false, false, false]);':
      "    assert.deepEqual((await fire(manages, {})).slice(0, 7), [false, undefined, true, true, true, 1, 1]);",
    '    assert.deepEqual(await fire(read, { message: "hi" }), [false, undefined, true, true, true, 0, 1]);':
      '    assert.deepEqual((await fire(manages, { message: "hi" })).slice(0, 7), [false, undefined, true, true, true, 0, 1]);',
    '    assert.deepEqual((await fire(undefined, { owner: "system:persona:P1" })).slice(0, 3), [false, undefined, true]);':
      '    assert.deepEqual((await fire(left, { owner: "system:persona:P1" })).slice(0, 3), [false, undefined, true]);',
    '    assert.deepEqual((await fire(read, { owner: "system:persona:P2" })).slice(0, 3), [true, true, false]);':
      '    assert.deepEqual((await fire(manages, { owner: "system:persona:P2" })).slice(0, 3), [true, true, false]);',
    "      deps.personas = read;": "      deps.managesScope = manages;",
  },
  "test/keychain-approval-card.test.ts": {
    "  const card = keychainApprovalMessage(view, origin);":
      "  const card = keychainApprovalMessage(en, view, origin);",
    "    const scoped = keychainApprovalMessage({ ...view, ask: { ...view.ask, requesterScopeId: scope } }, origin);":
      "    const scoped = keychainApprovalMessage(en, { ...view, ask: { ...view.ask, requesterScopeId: scope } }, origin);",
    '  const once = keychainApprovalMessage({ ...view, ask: { ...view.ask, requestedMode: "once" } }, origin);':
      '  const once = keychainApprovalMessage(en, { ...view, ask: { ...view.ask, requestedMode: "once" } }, origin);',
    "    keychainApprovalMessage({ ...view, ask: { ...view.ask, status } }).text;":
      "    keychainApprovalMessage(en, { ...view, ask: { ...view.ask, status } }).text;",
    '  assert.match(JSON.stringify(keychainApprovalMessage(view, "https://qm.example/s/test")), /\\|in My nightly report>/);':
      "    /\\|in My nightly report>/,",
  },
  "test/keychain.test.ts": {
    "  const k = createKeychain({ lock: testAdvisoryLock(), creds, grants, asks: testMap(), key: KEY });":
      "  const k = createKeychain({",
    "    createKeychain({ lock: testAdvisoryLock(), creds: map, grants: testMap(), asks: testMap(), key: KEY });":
      "    createKeychain({",
    "  const k = createKeychain({ lock: testAdvisoryLock(), creds: testMap(), grants, asks: testMap(), key: KEY });":
      "  const k = createKeychain({",
    "  const reader = createKeychain({ lock: testAdvisoryLock(), creds, grants, asks: testMap(), key: KEY });":
      "  const reader = createKeychain({",
    '      const res = await get("/v1/keychain/unshared", cap);':
      '      const res = await fetch(`${base}/v1/keychain/unshared`, { headers: { "x-agent-capability": cap } });',
  },
  "test/session-syscalls-delegation.test.ts": {
    "  const sessions = createPostgresSessionStore(testDatabaseUrl());":
      "  const sessions = createPostgresSessionStore(database);",
    "  const { runs } = createPostgresRunStore(testDatabaseUrl());":
      "  const { runs } = createPostgresRunStore(database);",
    "    signals: createPostgresRunSignalStore(testDatabaseUrl()),":
      "    signals: createPostgresRunSignalStore(database),",
    "    advisoryLock: testAdvisoryLock(),": "    advisoryLock: testAdvisoryLock(database),",
  },
  "test/slack-managed-tenants.test.ts": {
    "    const deps = { managedSlack: slack, slackInstallation: store };":
      "    const deps = { managedSlack: slack, slackInstallation: store, auditLog: { record() {} } };",
  },
  "plugins/portal/test/entry.test.ts": {
    "  assert.match(missing.stderr, /OIDC_JWKS_URI is required/);":
      "  assert.match(missing.stderr, /left OIDC_JWKS_URI at the Slack default/);",
  },
  "plugins/web-ui/test/browser-errors.test.ts": {
    'import { initializeBrowserErrors, reportHandledError, stopBrowserErrors } from "../src/browser-errors.ts";':
      "import {",
  },
};

function heldNamesOf(checks: { file: string; name?: string }[]): Record<string, Set<string> | undefined> {
  const held: Record<string, Set<string> | undefined> = {};
  for (const { file } of checks)
    held[file] = checks.some((check) => check.file === file && check.name === undefined)
      ? undefined
      : new Set(checks.filter((check) => check.file === file).map((check) => check.name!));
  return held;
}

function upstreamCopyFaults(
  repo: string,
  base: string,
  named: string[],
  changedAround: Record<string, string>,
  heldNames: Record<string, ReadonlySet<string> | undefined> = {},
  replacedLines: Record<string, Record<string, string>> = {},
  rewrittenTests: Record<string, Record<string, string>> = {},
): string[] {
  const [head, upstream] = [treeAt(repo, "HEAD"), treeAt(repo, base)];
  const blobOf = (entry: string, encoding: BufferEncoding) =>
    git(repo, ["cat-file", "blob", entry.split(" ")[2]!], encoding);
  const linesOf = (entry: string) => blobOf(entry, "latin1").split("\n");
  const faults = notAsHead(repo, named, head).map((file) => `${file}: the index or the work tree differs from HEAD`);
  for (const file of named)
    if (!Object.hasOwn(changedAround, file) && (!upstream.has(file) || head.get(file) !== upstream.get(file)))
      faults.push(
        `${file}: differs from upstream ${base.slice(0, 8)}; check the promise against upstream's file, or mark it amate`,
      );
  for (const file of Object.keys(rewrittenTests))
    if (!Object.hasOwn(changedAround, file))
      faults.push(
        `${file}: the fork rewrites upstream tests in it without an exception; add one or drop the rewritten tests`,
      );
  for (const file of Object.keys(replacedLines))
    if (!Object.hasOwn(changedAround, file))
      faults.push(
        `${file}: the fork replaces upstream lines in it without an exception; add one or drop the replaced lines`,
      );
  for (const file of Object.keys(changedAround)) {
    const [ours, was] = [head.get(file), upstream.get(file)];
    if (!named.includes(file) || !ours || !was || ours === was) {
      faults.push(
        `${file}: an upstream promise must name it, and HEAD and upstream must both hold it and differ; drop the exception`,
      );
      continue;
    }
    if (ours.split(" ")[0] !== was.split(" ")[0])
      faults.push(`${file}: its mode in HEAD is not upstream's; the fork may only add lines to it`);
    const [upstreamLines, forkLines] = [linesOf(was), linesOf(ours)];
    const replaced = replacedLines[file] ?? {};
    for (const line of Object.keys(replaced))
      if (!upstreamLines.includes(line))
        faults.push(`${file}: upstream no longer holds the replaced line ${JSON.stringify(line.trim())}; drop it`);
    const held = heldNames[file];
    const rewritten = new Set(Object.keys(rewrittenTests[file] ?? {}));
    for (const name of rewritten) {
      if (!held || held.has(name))
        faults.push(
          `${file}: an upstream promise names the rewritten test ${JSON.stringify(name)}; the fork may not rewrite it`,
        );
      if (!blobOf(was, "utf8").includes(name))
        faults.push(`${file}: upstream no longer holds the rewritten test ${JSON.stringify(name)}; drop it`);
    }
    const [freeUpstream, freeFork] = held
      ? [unheldTestLines(blobOf(was, "utf8"), held, rewritten), unheldTestLines(blobOf(ours, "utf8"), held, rewritten)]
      : [new Set<number>(), new Set<number>()];
    if (
      !keepsEveryLine(
        upstreamLines
          .filter((_, at) => !freeUpstream.has(at))
          .map((line) => (Object.hasOwn(replaced, line) ? replaced[line]! : line)),
        forkLines.filter((_, at) => !freeFork.has(at)),
      )
    )
      faults.push(
        `${file}: the fork may only add to it or change tests no upstream promise names, and now removes or rewrites upstream's lines`,
      );
    if (forkLines.every((line) => upstreamLines.includes(line)))
      faults.push(`${file}: every line in it is one of upstream's, so the fork adds nothing; drop the exception`);
  }
  return faults;
}

test("a test file an upstream promise names is upstream's file at the tree's upstream base, so a sync cannot leave the promise checked by a fork's copy", () => {
  const resolved = treeBase();
  assert.ok(
    "base" in resolved,
    `the tree's upstream base could not be resolved (${"why" in resolved ? resolved.why : ""}). Fetch upstream`,
  );
  const checks = checksHeldToUpstream(
    Object.entries(promises)
      .filter(([, p]) => p.origin === "upstream" && p.state === "current")
      .map(([id]) => testsOf(ledger, id).map((tid) => tests[tid]!)),
    JSON.parse(readFileSync(join(REPO, ".vicara/ledger/test-index.json"), "utf8")),
    treeAt(REPO, resolved.base),
  );
  const named = [...new Set(checks.map((check) => check.file))].sort();
  assert.deepEqual(
    upstreamCopyFaults(
      REPO,
      resolved.base,
      named,
      UPSTREAM_FILES_THE_FORK_CHANGES_AROUND_NAMED_TESTS,
      heldNamesOf(checks),
      UPSTREAM_LINES_THE_FORK_REPLACES,
      UPSTREAM_TESTS_THE_FORK_REWRITES,
    ),
    [],
  );
});

const KEPT = "test/kept.test.ts";
const ADDS = "test/adds.test.ts";
const THEIRS = "x\n\ny\nあ\n";
const OURS = `${THEIRS}z\n`;
const TABBED = "test/t\tab.test.ts";

function faultsAfter(change: (f: Fixture) => void): string[] {
  return withFixture((f) => {
    f.write(KEPT, "a\nb\n");
    f.write(TABBED, "a\nb\n");
    f.write(ADDS, THEIRS);
    const base = f.commit("upstream");
    f.write(ADDS, OURS);
    f.commit("fork adds");
    change(f);
    return upstreamCopyFaults(f.root, base, [ADDS, KEPT, TABBED], { [ADDS]: "adds a test" });
  });
}

test("the upstream copy check passes a named file marked assume-unchanged whose content is HEAD's", () => {
  assert.deepEqual(
    faultsAfter((f) => f.git("update-index", "--assume-unchanged", KEPT)),
    [],
  );
});

test("the upstream copy check passes a fork that only adds to its excepted file", () => {
  assert.deepEqual(
    faultsAfter(() => {}),
    [],
  );
});

const OWN = "test/own.test.ts";
const MARKED = { own: true };

for (const [name, checked, index, fault] of [
  [
    "the upstream copy check passes a fork's own test file beside upstream's",
    [KEPT, OWN],
    { [OWN]: MARKED },
    undefined,
  ],
  [
    "the upstream copy check fails a promise whose only test file is the fork's own",
    [OWN],
    { [OWN]: MARKED },
    /own\.test\.ts: differs from upstream/,
  ],
  [
    "the upstream copy check fails a file upstream lacks without the fork's own mark",
    [KEPT, OWN],
    { [OWN]: { excluded: "Written in this repository; upstream has no such file" } },
    /own\.test\.ts: differs/,
  ],
  [
    "the upstream copy check fails upstream's file rewritten here, even with the fork's own mark",
    [KEPT, ADDS],
    { [ADDS]: MARKED },
    /adds\.test\.ts: differs/,
  ],
] as const)
  test(name, () => {
    const faults = withFixture((f) => {
      f.write(KEPT, "a\n");
      f.write(ADDS, THEIRS);
      const base = f.commit("upstream");
      f.write(ADDS, OURS);
      f.write(OWN, "b\n");
      f.commit("fork");
      const held = checksHeldToUpstream([checked.map((file) => ({ file }))], index, treeAt(f.root, base));
      return upstreamCopyFaults(f.root, base, [...new Set(held.map(({ file }) => file))], {});
    });
    if (fault) assert.match(faults.join("\n"), fault);
    else assert.deepEqual(faults, []);
  });

for (const [shape, fault, change] of [
  ["a named file rewritten on disk", /differs from HEAD/, (f) => f.write(KEPT, "a\nc\n")],
  [
    "a named file left unmerged while the work tree holds HEAD's content",
    /differs from HEAD/,
    (f) => {
      const blob = f.git("rev-parse", `HEAD:${KEPT}`).trim();
      const other = f.git("rev-parse", `HEAD:${ADDS}`).trim();
      execFileSync("git", ["update-index", "--index-info"], {
        cwd: f.root,
        input: `0 ${"0".repeat(40)}\t${KEPT}\n100644 ${blob} 1\t${KEPT}\n100644 ${blob} 2\t${KEPT}\n100644 ${other} 3\t${KEPT}\n`,
      });
    },
  ],
  [
    "a named file staged with other content and put back on disk",
    /differs from HEAD/,
    (f) => {
      f.write(KEPT, "a\nc\n");
      f.git("add", KEPT);
      f.write(KEPT, "a\nb\n");
    },
  ],
  [
    "a named file rewritten and staged",
    /differs from HEAD/,
    (f) => {
      f.write(KEPT, "a\nc\n");
      f.git("add", KEPT);
    },
  ],
  [
    "a named file rewritten on disk behind assume-unchanged",
    /differs from HEAD/,
    (f) => {
      f.git("update-index", "--assume-unchanged", KEPT);
      f.write(KEPT, "a\nc\n");
    },
  ],
  [
    "a named file rewritten on disk behind skip-worktree",
    /differs from HEAD/,
    (f) => {
      f.git("update-index", "--skip-worktree", KEPT);
      f.write(KEPT, "a\nc\n");
    },
  ],
  [
    "a named file swapped for a symlink to the same bytes",
    /differs from HEAD/,
    (f) => {
      f.write("elsewhere.ts", "a\nb\n");
      rmSync(join(f.root, KEPT));
      symlinkSync(join(f.root, "elsewhere.ts"), join(f.root, KEPT));
    },
  ],
  [
    "a named file committed as a symlink",
    /differs from upstream/,
    (f) => {
      rmSync(join(f.root, KEPT));
      symlinkSync("adds.test.ts", join(f.root, KEPT));
      f.commit("link");
    },
  ],
  [
    "a named file made executable in a commit",
    /differs from upstream/,
    (f) => {
      chmodSync(join(f.root, KEPT), 0o755);
      f.commit("mode");
    },
  ],
  [
    "a named file made executable on disk while git ignores the mode",
    /differs from HEAD/,
    (f) => {
      f.git("config", "core.fileMode", "false");
      chmodSync(join(f.root, KEPT), 0o755);
    },
  ],
  [
    "a named file rewritten in a commit",
    /differs from upstream/,
    (f) => {
      f.write(KEPT, "a\nc\n");
      f.commit("rewrite");
    },
  ],
  [
    "an excepted file that drops one of upstream's lines in a commit",
    /removes or rewrites/,
    (f) => {
      f.write(ADDS, "x\nz\n");
      f.commit("drop");
    },
  ],
  [
    "an excepted file that drops one of upstream's lines in the index and is put back on disk",
    /differs from HEAD/,
    (f) => {
      f.write(ADDS, "x\nz\n");
      f.git("add", ADDS);
      f.write(ADDS, OURS);
    },
  ],
  [
    "an excepted file that only repeats upstream's lines",
    /adds nothing/,
    (f) => {
      f.write(ADDS, `${THEIRS}y\n`);
      f.commit("repeat");
    },
  ],
  ...(
    [
      ["reorders upstream's lines", "\ny\nx\nあ\nz\n"],
      ["ends its lines with CRLF", "x\r\n\r\ny\r\nあ\r\nz\r\n"],
      ["changes one byte of a multibyte character", "x\n\ny\nぃ\nz\n"],
      ["drops the final newline", "x\n\ny\nあ\nz"],
      ["drops upstream's empty line", "x\ny\nあ\nz\n"],
    ] as const
  ).map(
    ([how, body]) =>
      [
        `an excepted file that ${how}`,
        /removes or rewrites/,
        (f: Fixture) => {
          f.write(ADDS, body);
          f.commit(how);
        },
      ] as const,
  ),
  [
    "an excepted file whose mode alone changes while it adds a line",
    /mode/,
    (f) => {
      f.write(ADDS, `${OURS}w\n`);
      chmodSync(join(f.root, ADDS), 0o755);
      f.commit("mode");
    },
  ],
  [
    "a named file whose name holds a TAB, rewritten in a commit",
    /differs from upstream/,
    (f) => {
      f.write(TABBED, "a\nc\n");
      f.commit("tab");
    },
  ],
  [
    "a named file rewritten to CRLF under a text attribute",
    /differs from HEAD/,
    (f) => {
      f.write(".gitattributes", "* text\n");
      f.write(KEPT, "a\r\nb\r\n");
    },
  ],
  [
    "a named file rewritten to UTF-16 under working-tree-encoding",
    /differs from HEAD/,
    (f) => {
      f.write(".gitattributes", `${KEPT} working-tree-encoding=UTF-16\n`);
      writeFileSync(join(f.root, KEPT), Buffer.from("\ufeffa\nb\n", "utf16le"));
    },
  ],
  [
    "a named file rewritten behind an index stat that still matches",
    /differs from HEAD/,
    (f) => {
      const file = join(f.root, KEPT);
      const past = new Date("2001-01-01T00:00:00Z");
      f.git("config", "core.checkStat", "minimal");
      f.git("config", "core.trustctime", "false");
      utimesSync(file, past, past);
      f.git("update-index", "--refresh");
      f.write(KEPT, "a\nc\n");
      utimesSync(file, past, past);
    },
  ],
  [
    "a HEAD tree that lists a named path twice",
    /twice/,
    (f) => {
      const made = (args: string[], input: string) =>
        execFileSync("git", args, { cwd: f.root, input, encoding: "utf8" }).trim();
      const other = made(["hash-object", "-w", "--stdin"], "evil\n");
      const test = made(["mktree", "-z"], `100644 blob ${other}\tkept.test.ts\0${f.git("ls-tree", "-z", "HEAD:test")}`);
      const rest = f.git("ls-tree", "-z", "HEAD").replace(/[^\0]*\ttest\0/, "");
      const root = made(["mktree", "-z"], `${rest}040000 tree ${test}\ttest\0`);
      f.git("reset", "-q", "--hard", f.git("commit-tree", root, "-p", "HEAD", "-m", "twice").trim());
    },
  ],
  ["an excepted file that drops one of upstream's lines on disk", /differs from HEAD/, (f) => f.write(ADDS, "x\nz\n")],
] as const satisfies ReadonlyArray<readonly [string, RegExp, (f: Fixture) => void]>)
  test(`the upstream copy check is red for ${shape}`, () => {
    assert.match(
      said(() => faultsAfter(change)),
      fault,
    );
  });

test("a file an upstream promise names whole holds every test, and a file it names by test holds only those names", () => {
  assert.deepEqual(
    heldNamesOf([
      { file: "a.ts", name: "one" },
      { file: "a.ts" },
      { file: "b.ts", name: "two" },
      { file: "b.ts", name: "three" },
    ]),
    { "a.ts": undefined, "b.ts": new Set(["two", "three"]) },
  );
});

const SPLIT = "test/split.test.ts";
const SPLIT_THEIRS =
  'const limit = 1;\ntest("held", () => {\n  check(limit);\n});\ntest("free", () => {\n  check(600);\n});\n';

function splitFaults(
  ours: string,
  held: ReadonlySet<string> | undefined,
  theirs: string = SPLIT_THEIRS,
  replaced: Record<string, Record<string, string>> = {},
  rewritten: Record<string, string> = {},
): string[] {
  return withFixture((f) => {
    f.write(SPLIT, theirs);
    const base = f.commit("upstream");
    f.write(SPLIT, ours);
    f.commit("fork");
    return upstreamCopyFaults(f.root, base, [SPLIT], { [SPLIT]: "changes a test" }, { [SPLIT]: held }, replaced, {
      [SPLIT]: rewritten,
    });
  });
}

const LIMIT_TWO = { "const limit = 1;": "const limit = 2;" };

test("the upstream copy check passes an excepted file whose fork replaces only the upstream lines it names", () => {
  assert.deepEqual(
    splitFaults(SPLIT_THEIRS.replace("limit = 1", "limit = 2"), new Set(["held"]), SPLIT_THEIRS, {
      [SPLIT]: LIMIT_TWO,
    }),
    [],
  );
});

const TWICE = SPLIT_THEIRS.replace("  check(limit);", "const limit = 1;\n  check(limit);");

for (const [shape, ours, replaced, fault, theirs] of [
  [
    "names a replaced line upstream does not hold",
    SPLIT_THEIRS.replace("limit = 1", "limit = 2"),
    { ...LIMIT_TWO, "const limit = 9;": "const limit = 2;" },
    /upstream no longer holds the replaced line "const limit = 9;"/,
  ],
  ["keeps the upstream line it names", `${SPLIT_THEIRS}const extra = 1;\n`, LIMIT_TWO, /removes or rewrites/],
  [
    "keeps the upstream line it names with a trailing space",
    SPLIT_THEIRS.replace("limit = 1;", "limit = 1; "),
    LIMIT_TWO,
    /removes or rewrites/,
  ],
  [
    "puts another line in place of the one it names",
    SPLIT_THEIRS.replace("limit = 1", "limit = 3"),
    LIMIT_TWO,
    /removes or rewrites/,
  ],
  [
    "replaces only one of two upstream lines it names",
    TWICE.replace("limit = 1", "limit = 2"),
    LIMIT_TWO,
    /removes or rewrites/,
    TWICE,
  ],
  [
    "replaces a held line it does not name",
    SPLIT_THEIRS.replace("limit = 1", "limit = 2").replace("check(limit)", "check(2)"),
    LIMIT_TWO,
    /removes or rewrites/,
  ],
  [
    "removes a held line besides the one it names",
    SPLIT_THEIRS.replace("limit = 1", "limit = 2").replace("  check(limit);\n", ""),
    LIMIT_TWO,
    /removes or rewrites/,
  ],
  [
    "moves a held line besides replacing the one it names",
    SPLIT_THEIRS.replace("const limit = 1;\n", "").replace("  check(limit);\n", "  check(limit);\nconst limit = 2;\n"),
    LIMIT_TWO,
    /removes or rewrites/,
  ],
] as const)
  test(`the upstream copy check fails an excepted file whose fork ${shape}`, () => {
    const faults = splitFaults(ours, new Set(["held"]), theirs ?? SPLIT_THEIRS, { [SPLIT]: replaced });
    assert.ok(
      faults.some((f) => fault.test(f)),
      faults.join("\n"),
    );
  });

test("the upstream copy check fails replaced lines named for a file without an exception", () => {
  const faults = withFixture((f) => {
    f.write(KEPT, "a\nb\n");
    const base = f.commit("upstream");
    return upstreamCopyFaults(f.root, base, [KEPT], {}, {}, { [KEPT]: { a: "c" } });
  });
  assert.ok(
    faults.some((f) => /replaces upstream lines in it without an exception/.test(f)),
    faults.join("\n"),
  );
});

test("the upstream copy check passes an excepted file whose fork rewrites only a test no upstream promise names", () => {
  assert.deepEqual(splitFaults(SPLIT_THEIRS.replace("600", "3600"), new Set(["held"])), []);
});

for (const [shape, ours, held, theirs] of [
  ["rewrites the test an upstream promise names", SPLIT_THEIRS.replace("check(limit)", "check(2)"), new Set(["held"])],
  ["rewrites the setup outside every test", SPLIT_THEIRS.replace("limit = 1", "limit = 2"), new Set(["held"])],
  [
    "rewrites an unnamed test while an upstream promise names the whole file",
    SPLIT_THEIRS.replace("600", "3600"),
    undefined,
  ],
  [
    "rewrites setup that shares a line with an unnamed test",
    `${SPLIT_THEIRS.slice(0, -1).replace("600", "3600")} const later = 4;\n`,
    new Set(["held"]),
    `${SPLIT_THEIRS.slice(0, -1)} const later = 3;\n`,
  ],
  ...(
    [
      [
        "rewrites a named test whose lines repeat in an unnamed test after it",
        'test("held", () => {\n  check(403);\n});\ntest("free", () => {\n  check(403);\n});\n',
        "held",
      ],
      [
        "rewrites a test whose title only contains the name",
        'test("rejects a stale token after the limit", () => {\n  check(403);\n});\n',
        "rejects a stale token",
      ],
      [
        "rewrites a test inside a describe the name points at",
        'describe("refresh", () => {\n  it("rejects stale", () => {\n    check(403);\n  });\n});\n',
        "refresh",
      ],
      [
        "rewrites a subtest the name points at",
        'test("outer", async (t) => {\n  await t.test("held", () => {\n    check(403);\n  });\n});\n',
        "held",
      ],
      [
        "rewrites an unnamed test before the named one that sets what the named one reads",
        'let limit = 0;\ntest("sets the limit", () => {\n  limit = 403;\n});\ntest("held", () => {\n  check(limit);\n});\n',
        "held",
      ],
      [
        "rewrites an unnamed test that runs first because a later call registers the named one",
        'let limit = 0;\nfunction suite() {\n  test("held", () => {\n    check(limit);\n  });\n}\ntest("sets the limit", () => {\n  limit = 403;\n});\nsuite();\n',
        "held",
      ],
      [
        "rewrites an unnamed test inside a hoisted function that runs before the named one",
        'let limit = 0;\nreg();\ntest("held", () => {\n  check(limit);\n});\nfunction reg() {\n  test("sets the limit", () => {\n    limit = 403;\n  });\n}\n',
        "held",
      ],
      [
        "rewrites an unnamed test in a loop that registers it again before the named one",
        'let limit = 0;\nfor (const round of [1, 2]) {\n  test("held", () => {\n    check(limit);\n  });\n  test("sets the limit", () => {\n    limit = 403;\n  });\n}\n',
        "held",
      ],
      [
        "rewrites an unnamed test before a test whose title is built from a table",
        'let limit = 0;\ntest("sets the limit", () => {\n  limit = 403;\n});\nfor (const name of ["he" + "ld"])\n  test(name, () => {\n    check(limit);\n  });\n',
        "held",
      ],
      [
        "rewrites an argument a later unnamed test evaluates when it registers",
        'let limit = 0;\ntest("held", () => {\n  check(limit);\n});\ntest("sets the limit", { skip: ((limit = 403), false) }, () => {\n  check(0);\n});\n',
        "held",
      ],
      [
        "rewrites an unnamed test before a function that registers a test titled by a constant",
        'const HELD = "held";\nfunction reg() {\n  test(HELD, () => {\n    check(limit);\n  });\n}\nlet limit = 0;\ntest("sets the limit", () => {\n  limit = 403;\n});\nreg();\n',
        "held",
      ],
      [
        "rewrites a test whose title the name matches as a pattern",
        'test("rejects stale tokens", () => {\n  check(403);\n});\n',
        "rejects.stale",
      ],
    ] as const
  ).map(([shape, theirs, name]) => [shape, theirs.replace("403", "200"), new Set([name]), theirs] as const),
] as const)
  test(`the upstream copy check is red for an excepted file whose fork ${shape}`, () => {
    assert.match(
      said(() => splitFaults(ours, held, theirs)),
      /removes or rewrites/,
    );
  });

function said(run: () => string[]): string {
  try {
    return run().join("\n");
  } catch (error) {
    return errMessage(error);
  }
}

const EARLY_THEIRS = 'test("early", () => {\n  check(1);\n});\n' + SPLIT_THEIRS;
const EARLY_OURS = EARLY_THEIRS.replace("check(1)", "check(9)");

test("a listed rewritten test before a held one passes, and the same rewrite unlisted or named by an upstream promise fails", () => {
  assert.deepEqual(splitFaults(EARLY_OURS, new Set(["held"]), EARLY_THEIRS, {}, { early: "rewrites" }), []);
  assert.match(splitFaults(EARLY_OURS, new Set(["held"]), EARLY_THEIRS).join("\n"), /removes or rewrites/);
  assert.match(
    splitFaults(EARLY_OURS, new Set(["held", "early"]), EARLY_THEIRS, {}, { early: "rewrites" }).join("\n"),
    /an upstream promise names the rewritten test "early"/,
  );
});
