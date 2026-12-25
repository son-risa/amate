import { test } from "node:test";
import assert from "node:assert/strict";
import { declaredMigrations, driftAgainst, parseAppliedRows, report } from "../migration-drift.ts";

const declared = declaredMigrations();

test("the gate declares every migration startup applies, the schema, upstream's, vector's and the fork's", () => {
  const ids = [...declared.byId.keys()];
  assert.equal(
    declared.byId.get("schema"),
    "current",
    "production records the schema as current, so any other value reads as drift",
  );
  assert.ok(declared.byId.has("vector"), "vector.sql is applied wherever pgvector exists, production included");
  assert.ok(
    ids.some((id) => id.startsWith("migrations/")),
    "upstream's numbered migrations are missing from the comparison",
  );
  assert.ok(
    ids.some((id) => id.startsWith("fork/")),
    "the fork's own migrations are missing from the comparison",
  );
});

test("a database that matches the source drifts nowhere, and one digit apart is caught", () => {
  const matching = new Map(declared.byId);
  assert.deepEqual(driftAgainst(declared.byId, matching), [], "an identical database must not be reported as drift");

  const [first] = [...declared.byId.keys()].sort();
  assert.ok(first, "no migration was declared, so this control judges nothing");
  const bent = new Map(matching);
  bent.set(first, `${matching.get(first)!.slice(0, -1)}${matching.get(first)!.endsWith("0") ? "1" : "0"}`);
  const caught = driftAgainst(declared.byId, bent);
  assert.equal(caught.length, 1, "a checksum one digit apart is exactly the shape that stopped production");
  assert.equal(caught[0]!.id, first);
});

test("a database missing an id is fresh, not drift, because startup will apply it", () => {
  const partial = new Map(declared.byId);
  const [first] = [...declared.byId.keys()].sort();
  partial.delete(first!);
  assert.deepEqual(driftAgainst(declared.byId, partial), [], "an unapplied migration is not drift");
  assert.match(report(declared, partial), new RegExp(`fresh\\s+${first!.replace(/[/]/g, "/")}`));
});

test("an id the database has and the source no longer declares is not drift, because nothing will run it", () => {
  const extra = new Map(declared.byId);
  extra.set("retired/store/0001", "0".repeat(64));
  assert.deepEqual(driftAgainst(declared.byId, extra), [], "a retired id is not drift; only a changed one is");
});

test("the rows the database hands back are read as id and checksum, exactly as stored", () => {
  const applied = parseAppliedRows("a/0001\tdeadbeef\nb/0002\tcafebabe \n\n");
  assert.deepEqual(
    [...applied],
    [
      ["a/0001", "deadbeef"],
      ["b/0002", "cafebabe "],
    ],
  );
});

test("a row that is not one id and one checksum is refused rather than dropped", () => {
  for (const torn of ["torn-line-without-a-tab", "a/0001\t", "\tdeadbeef", "a/0001\t\tdeadbeef", "a/0001\tcafe\tbabe"])
    assert.throws(() => parseAppliedRows(`b/0002\tcafebabe\n${torn}\n`), /not one id and one checksum/, torn);
});

test("a released fork migration edited after production applied it is caught", () => {
  const id = "fork/0001-amate-tables";
  assert.ok(declared.byId.has(id), `${id} is no longer declared`);
  const asApplied = new Map([[id, "a518759d4e09d8c8ab3a680f30979ceecc2428f7b86a2d176e09a67d67e433f2"]]);
  assert.deepEqual(
    driftAgainst(declared.byId, asApplied),
    [],
    "the released file must still match what a database applied",
  );
  const edited = new Map([[id, "0".repeat(64)]]);
  assert.equal(driftAgainst(declared.byId, edited).length, 1);
});

test("the report names the drift it found, so an operator does not have to read the gate to know why", () => {
  const [first] = [...declared.byId.keys()].sort();
  const bent = new Map(declared.byId);
  bent.set(first!, "0".repeat(64));
  const text = report(declared, bent);
  assert.match(text, /DRIFT/);
  assert.match(text, new RegExp(first!.replace(/[/]/g, "/")));
  assert.match(text, /database=0{64}/);
});
