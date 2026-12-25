import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { configNamesIn, settingNamesIn } from "../setting-names.ts";
import { envReadsIn, fileTree, routesIn, unreadEnvKeysIn, workTree, type Tree } from "../surfaces.ts";

const ROWS = join(REPO, "deploy/layers/amate/setting-rows.txt");
const UNREAD = join(REPO, "deploy/layers/amate/unread-env-keys.txt");

const OVERLAP_FIELDS = ["勝つ順", "上を消すと", "戻す口"];
const ON_REMOVE = /^(戻る|止まる|消せない|未)(（(?:(?!戻る|止まる|消せない)[^）])+）)?$/;
const FIELDED_SINGLES = ["env:DEPLOYMENT_LAYER", "env:OPENROUTER_API_KEY"];
const FIELD_ROUTE = /route:([A-Z]+ \/[^\s（）、。,>]*)/g;

function linesOf(text: string): string[] {
  return text.split("\n").filter((line) => line.trim() && !line.startsWith("#"));
}

function rowsOf(text: string): string[][] {
  return linesOf(text).map((line) => line.split(" | ")[0]!.split(" + "));
}

function overlapGaps(text: string, fielded: readonly string[] = FIELDED_SINGLES): string[] {
  return linesOf(text).flatMap((line) => {
    const [names, ...fields] = line.split(" | ");
    if (!fields.length && !names!.includes(" + ") && !fielded.includes(names!)) return [];
    const labels = fields.map((field) => field.split(": ")[0]);
    const value = (label: string) => fields.find((field) => field.startsWith(`${label}: `))?.slice(label.length + 2);
    const gaps = labels.join() === OVERLAP_FIELDS.join() ? [] : [`${names}: fields ${labels.join() || "none"}`];
    for (const label of OVERLAP_FIELDS) if (!value(label)?.trim()) gaps.push(`${names}: no ${label}`);
    const onRemove = value("上を消すと");
    if (onRemove && !ON_REMOVE.test(onRemove)) gaps.push(`${names}: 上を消すと ${onRemove}`);
    return gaps;
  });
}

function routeGaps(text: string, routes: ReadonlySet<string>): string[] {
  return linesOf(text).flatMap((line) => {
    const [names, ...fields] = line.split(" | ");
    return fields.flatMap((field) => {
      const read = [...field.matchAll(FIELD_ROUTE)];
      const written = field.split("route:").length - 1;
      return [
        ...(written === read.length ? [] : [`${names}: ${written} route: written, ${read.length} read`]),
        ...read.flatMap(([, route]) => (routes.has(route!) ? [] : [`${names}: route:${route}`])),
      ];
    });
  });
}

function fieldedSingles(text: string): string[] {
  return linesOf(text)
    .map((line) => line.split(" | "))
    .filter(([names, ...fields]) => fields.length && !names!.includes(" + "))
    .map(([names]) => names!)
    .sort();
}

function unplaced(names: string[], rows: string[][]): { missing: string[]; unknown: string[]; twice: string[] } {
  const placed = rows.flat();
  return {
    missing: names.filter((name) => !placed.includes(name)),
    unknown: placed.filter((name) => !names.includes(name)),
    twice: placed.filter((name, at) => placed.indexOf(name) !== at),
  };
}

const unread: string[] = [];
const tree = workTree(REPO);
const names = settingNamesIn(tree, unread);

test("every setting name sits on exactly one row of the setting rows, and every name on a row is a setting", (t) => {
  const rows = rowsOf(readFileSync(ROWS, "utf8"));
  const { missing, unknown, twice } = unplaced(names, rows);
  assert.deepEqual(
    missing,
    [],
    `settings on no row of ${ROWS}: put each on the row it overlaps or on a row of its own`,
  );
  assert.deepEqual(
    unknown,
    [],
    "names on a row that are no setting: upstream removed or renamed it, so drop or follow it",
  );
  assert.deepEqual(twice, [], "a name on two rows: merge the rows");
  t.diagnostic(
    `${names.length} names on ${rows.length} rows, ${rows.filter((row) => row.length > 1).length} rows bundle more than one`,
  );
});

test("every bundled row says which place wins, what removing the winner does and what hands the value back", (t) => {
  const text = readFileSync(ROWS, "utf8");
  assert.deepEqual(
    overlapGaps(text),
    [],
    `${ROWS}: a row that bundles places takes 勝つ順, 上を消すと (戻る, 止まる, 消せない or 未) and 戻す口, in that order`,
  );
  assert.deepEqual(
    fieldedSingles(text),
    [...FIELDED_SINGLES].sort(),
    "FIELDED_SINGLES is the set of single name rows that carry the fields: add a row that took the fields, drop one that was bundled or lost them",
  );
  t.diagnostic(`${linesOf(text).filter((line) => line.includes(" | ")).length} rows carry the three fields`);
});

test("bundled row fields control: a field dropped, out of order or an unknown removal answer is caught, a single name row the fields are required on is held, and any other single name row without fields is left alone", () => {
  const full = "env:A + env:B | 勝つ順: env:A > env:B | 上を消すと: 止まる（理由） | 戻す口: 無し";
  assert.deepEqual(overlapGaps(`${full}\nenv:C\n`), []);
  assert.deepEqual(overlapGaps("env:A + env:B\n"), [
    "env:A + env:B: fields none",
    "env:A + env:B: no 勝つ順",
    "env:A + env:B: no 上を消すと",
    "env:A + env:B: no 戻す口",
  ]);
  assert.deepEqual(overlapGaps("env:C | 勝つ順: route:PUT /v1/x > env:C | 上を消すと: 未\n"), [
    "env:C: fields 勝つ順,上を消すと",
    "env:C: no 戻す口",
  ]);
  assert.deepEqual(overlapGaps(full.replace("上を消すと: 止まる", "上を消すと: 消える")), [
    "env:A + env:B: 上を消すと 消える（理由）",
  ]);
  assert.deepEqual(overlapGaps(full.replace("戻す口: 無し", "戻す口: ")), ["env:A + env:B: no 戻す口"]);
  assert.deepEqual(overlapGaps(full.replace("止まる（理由）", "戻る（a）。portal は止まる（b）")), [
    "env:A + env:B: 上を消すと 戻る（a）。portal は止まる（b）",
  ]);
  assert.deepEqual(overlapGaps("env:A + env:B | 上を消すと: 止まる（理由） | 勝つ順: env:A > env:B | 戻す口: 無し\n"), [
    "env:A + env:B: fields 上を消すと,勝つ順,戻す口",
  ]);
  assert.deepEqual(overlapGaps("env:C\n", ["env:C"]), [
    "env:C: fields none",
    "env:C: no 勝つ順",
    "env:C: no 上を消すと",
    "env:C: no 戻す口",
  ]);
  const real = readFileSync(ROWS, "utf8");
  const bundled = linesOf(real).find((line) => line.includes(" | 戻す口: "))!;
  assert.notDeepEqual(overlapGaps(real.replace(bundled, bundled.replace(/ \| 戻す口: .*$/, ""))), []);
  const modelKey = linesOf(real).find((line) => line.startsWith("env:OPENROUTER_API_KEY | "))!;
  assert.ok(
    overlapGaps(real.replace(modelKey, "env:OPENROUTER_API_KEY")).includes("env:OPENROUTER_API_KEY: fields none"),
  );
  assert.deepEqual(overlapGaps(full.replace("止まる（理由）", "止まる（subscription が在れば戻る）")), [
    "env:A + env:B: 上を消すと 止まる（subscription が在れば戻る）",
  ]);
  const single = linesOf(real).find((line) => !line.includes(" | ") && !line.includes(" + "))!;
  assert.notDeepEqual(
    fieldedSingles(real.replace(single, `${single} | 勝つ順: ${single} | 上を消すと: 未 | 戻す口: 無し`)),
    [...FIELDED_SINGLES].sort(),
  );
});

test("every route a field names is a route the core declares", () => {
  assert.deepEqual(
    routeGaps(readFileSync(ROWS, "utf8"), new Set(routesIn(tree).keys())),
    [],
    `${ROWS}: a field names a route the core does not declare: upstream moved or removed it, so follow it`,
  );
});

test("field route control: a route the core does not declare is caught, and the route ends at a full-width bracket or a space", () => {
  const routes = new Set(["PUT /v1/x"]);
  assert.deepEqual(
    routeGaps(
      "env:A + env:B | 勝つ順: route:PUT /v1/x（a） > env:A | 上を消すと: 戻る | 戻す口: route:PUT /v1/x\n",
      routes,
    ),
    [],
  );
  assert.deepEqual(routeGaps("env:A | 勝つ順: route:PUT /v1/y > env:A | 上を消すと: 未 | 戻す口: 無し\n", routes), [
    "env:A: route:PUT /v1/y",
  ]);
  const real = readFileSync(ROWS, "utf8");
  assert.deepEqual(
    routeGaps(
      real.replace("route:PUT /v1/deployment-layer", "route:PUT /v1/deployment-layers"),
      new Set(routesIn(tree).keys()),
    ),
    ["env:DEPLOYMENT_LAYER: route:PUT /v1/deployment-layers"],
  );
  assert.deepEqual(
    routeGaps(real.replace("route:PUT /v1/deployment-layer", "route:put /v1/x"), new Set(routesIn(tree).keys())),
    ["env:DEPLOYMENT_LAYER: 1 route: written, 0 read"],
  );
});

test("every env read whose key the gate cannot read is on the unread env keys list, and every line there is such a read", () => {
  const listed = readFileSync(UNREAD, "utf8")
    .split("\n")
    .filter((line) => line.trim() && !line.startsWith("#"));
  assert.deepEqual(
    unread.sort(),
    listed.sort(),
    `${UNREAD} differs from the env reads the gate cannot read: read a new one by a literal or put it on the list, and drop a line the gate now reads`,
  );
});

test("unread env keys control: keys from a listed array, a for-of over a literal list and a string constant are read, a helper's own parameter is left to its callers, the listed part of a list spread with names from config is read while the read is still named, and any other key is named", () => {
  const files: Record<string, string> = {
    "src/x.ts": [
      'const names = ["A_ONE", "A_TWO"];',
      "names.filter(Boolean).some((name) => process.env[name]);",
      'for (const key of ["B_ONE"] as const) process.env[key];',
      'const C = "C_ONE";',
      "process.env[C];",
      "export function read(name: string) { return process.env[name]; }",
      "process.env[dynamic()];",
      'const D = ["D_ONE"] as const;',
      "export function pass(more: string[]) { for (const n of [...D, ...more]) process.env[n]; }",
      "",
    ].join("\n"),
  };
  const tree = fileTree(files);
  assert.deepEqual(
    envReadsIn(tree)
      .map(([name]) => name)
      .sort(),
    ["A_ONE", "A_TWO", "B_ONE", "C_ONE", "D_ONE"],
  );
  assert.deepEqual(unreadEnvKeysIn(tree), ["src/x.ts process.env[dynamic()]", "src/x.ts process.env[n]"]);
});

const ENV_READ_FORMS: Array<[string, string | Record<string, string>]> = [
  ["property", "process.env.NEW_NAME;"],
  ["env parameter property", "export function f(env: NodeJS.ProcessEnv) { return env.NEW_NAME; }"],
  ["literal key", 'process.env["NEW_NAME"];'],
  ["string constant key", 'const K = "NEW_NAME";\nprocess.env[K];'],
  ["listed array iterated", 'const NAMES = ["NEW_NAME"];\nNAMES.some((n) => process.env[n]);'],
  ["for-of over a list", 'for (const n of ["NEW_NAME"]) process.env[n];'],
  [
    "list behind wrappers and aliases",
    'const A = ((["NEW_NAME"] as const) satisfies readonly string[])!;\nconst B = A;\nconst C = B;\nconst D = C;\nfor (const n of D) process.env[n];',
  ],
  ["string table lookup", 'const T = { a: "NEW_NAME" };\nconst k = T[pick()];\nprocess.env[k];'],
  ["helper call", 'function readEnv(name: string) { return process.env[name]; }\nreadEnv("NEW_NAME");'],
  ["constant arrow helper call", 'const readEnv = (name: string) => process.env[name];\nreadEnv("NEW_NAME");'],
  [
    "helper call by a later parameter",
    'function fill(key: string, name: string) { return key && process.env[name]; }\nfill("k", "NEW_NAME");',
  ],
  [
    "helper forwarding a later parameter to a later parameter",
    'function opt(env: NodeJS.ProcessEnv, name: string) { return env[name]; }\nfunction wrap(key: string, name: string) { return opt(process.env, name) ?? key; }\nwrap("k", "NEW_NAME");',
  ],
  ["for-of over a spread list", 'const NAMES = ["NEW_NAME"] as const;\nfor (const n of [...NAMES]) process.env[n];'],
  [
    "SecretSource get call",
    'interface SecretSource { get(name: string): string | undefined }\nfunction make(): SecretSource { return { get(name) { return process.env[name]; } }; }\nmake().get("NEW_NAME");',
  ],
  [
    "SecretSource get through another name",
    'interface SecretSource { get(name: string): string | undefined }\ndeclare const s: SecretSource;\nconst t = s;\nt.get("NEW_NAME");',
  ],
  [
    "SecretSource get through a class field",
    'interface SecretSource { get(name: string): string | undefined }\ndeclare const s: SecretSource;\nclass C { t: SecretSource = s; }\nnew C().t.get("NEW_NAME");',
  ],
  ["bracketed env", 'process["env"].NEW_NAME;'],
  ["cast or non-null", "(process.env as Record<string, string>).NEW_NAME;"],
  ["type assertion", "(<Record<string, string>>process.env).NEW_NAME;"],
  [
    "default-imported helper",
    {
      "src/read.ts": "export default function readEnv(name: string) { return process.env[name]; }\n",
      "src/x.ts": 'import read from "./read.ts";\nread("NEW_NAME");\n',
    },
  ],
];

const ENV_NAMED_FORMS: Array<[string, string, string]> = [
  ["Reflect.get", 'Reflect.get(process.env, "NEW_NAME");', 'Reflect.get(process.env,"NEW_NAME")'],
  [
    "helper function handed on as an argument",
    'const read = (name: string) => process.env[name];\nexport function use(f: (n: string) => string | undefined) { return f("NEW_NAME"); }\nuse(read);',
    "use(read)",
  ],
  [
    "string handed to a helper that is no environment name",
    'const read = (c: { env: Record<string, Record<string, string>> }, service: string, name: string) => c.env[service]?.[name];\nread({ env: {} }, "auth", "NEW_NAME");',
    'read({env:{}},"auth","NEW_NAME")',
  ],
];

const TYPED_SOURCE = [
  "interface SecretSource { get(name: string): string | undefined }",
  "interface Plain { get(name: string): string | undefined }",
  "function typedSource(): SecretSource { return { get(name: string) { return process.env[name]; } }; }",
  "",
].join("\n");

const ENV_BOUND_FORMS: Array<[string, string | Record<string, string>]> = [
  ["alias", "const e = process.env;\ne.NEW_NAME;"],
  ["re-export of env under another name", 'export { env as e } from "node:process";'],
  ["untyped helper object", 'const o = { get(name: string) { return process.env[name]; } };\no.get("NEW_NAME");'],
  [
    "record-typed helper object",
    'const o: Record<string, (name: string) => string | undefined> = { get(name) { return process.env[name]; } };\no.get("NEW_NAME");',
  ],
  [
    "helper object typed by another interface",
    'interface Source { get(name: string): string | undefined }\nconst v: Source = { get(name: string) { return process.env[name]; } };\nv.get("NEW_NAME");',
  ],
  ["property arrow helper", 'const o = { get: (name: string) => process.env[name] };\no.get("NEW_NAME");'],
  ["class field arrow helper", 'class S { get = (name: string) => process.env[name]; }\nnew S().get("NEW_NAME");'],
  ["mutable arrow helper", 'let read = (name: string) => process.env[name];\nread("NEW_NAME");'],
  [
    "helper function under another name",
    'const read = (name: string) => process.env[name];\nconst g = read;\ng("NEW_NAME");',
  ],
  [
    "helper function in an object field",
    'const read = (name: string) => process.env[name];\nconst o = { get: read };\no.get("NEW_NAME");',
  ],
  [
    "helper function in a shorthand field",
    'const read = (name: string) => process.env[name];\nconst o = { read };\no.read("NEW_NAME");',
  ],
  ["helper method by element access", `${TYPED_SOURCE}typedSource()["get"]("NEW_NAME");`],
  ["helper method as a value", `${TYPED_SOURCE}const g = typedSource().get;\ng("NEW_NAME");`],
  [
    "static class method helper",
    'class Store { static get(name: string) { return process.env[name]; } }\nStore.get("NEW_NAME");',
  ],
  [
    "class method helper",
    'class Store { get(name: string) { return process.env[name]; } }\nnew Store().get("NEW_NAME");',
  ],
  ["helper method destructured", `${TYPED_SOURCE}const { get } = typedSource();\nget("NEW_NAME");`],
  ["alias by destructuring process", "const { env: e } = process;\ne.NEW_NAME;"],
  ["alias by import", 'import { env as e } from "node:process";\ne.NEW_NAME;'],
  ["alias as parameter default", "export function f(v = process.env) { return v.NEW_NAME; }"],
  ["alias by assignment", "let e;\ne = process.env;\ne.NEW_NAME;"],
  ["destructuring", "const { NEW_NAME } = process.env;"],
  ["destructuring with a rest", "const { A_NAME, ...rest } = process.env;\nrest.NEW_NAME;"],
  ["nested destructuring of process", "const { env: { NEW_NAME } } = process;"],
  ["omitted with a rest, then read", "const { env: e, ...rest } = process;\ne.NEW_NAME;"],
  ["parameter default destructuring", "export function f({ NEW_NAME } = process.env) { return NEW_NAME; }"],
  ["assignment destructuring", "let NEW_NAME;\n({ NEW_NAME } = process.env);"],
  [
    "helper function re-exported under another name",
    {
      "src/read.ts": "export function readEnv(name: string) { return process.env[name]; }\n",
      "src/barrel.ts": 'export { readEnv as r } from "./read.ts";\n',
      "src/x.ts": 'import { r } from "./barrel.ts";\nconst g = r;\ng("NEW_NAME");\n',
    },
  ],
  [
    "helper function imported as default",
    {
      "src/read.ts": "export default function readEnv(name: string) { return process.env[name]; }\n",
      "src/x.ts": 'import { default as r } from "./read.ts";\nconst g = r;\ng("NEW_NAME");\n',
    },
  ],
  [
    "helper function by a computed key",
    {
      "src/read.ts": "export function readEnv(name: string) { return process.env[name]; }\n",
      "src/x.ts": 'import * as m from "./read.ts";\nconst k = "readEnv";\nm[k]("NEW_NAME");\n',
    },
  ],
  [
    "namespace repacked into a record",
    {
      "src/read.ts": "export function readEnv(name: string) { return process.env[name]; }\n",
      "src/x.ts":
        'import * as m from "./read.ts";\nconst rec: Record<string, (name: string) => string | undefined> = m;\nrec["readEnv"]("NEW_NAME");\n',
    },
  ],
];

test("named env read forms: the gate reads none of these forms, and each is named unread so a name added through it is never dropped", () => {
  for (const [form, code, named] of ENV_NAMED_FORMS) {
    const tree = fileTree({ "src/x.ts": `${code}\n` });
    assert.deepEqual(envReadsIn(tree), [], `${form}: read as a name`);
    assert.deepEqual(unreadEnvKeysIn(tree), [`src/x.ts ${named}`], `${form}: not named unread`);
  }
});

test("bound env forms: a form that binds the environment to another name stops the walk, so a name read through it can never pass unseen and no list can let it through", () => {
  assert.deepEqual(unreadEnvKeysIn(fileTree({ "src/x.ts": TYPED_SOURCE })), []);
  for (const [form, code] of ENV_BOUND_FORMS)
    assert.throws(
      () => unreadEnvKeysIn(fileTree(typeof code === "string" ? { "src/x.ts": `${code}\n` } : code)),
      /束ねた名/,
      form,
    );
});

test("bound env forms control: a field named env left out beside a rest and never read binds nothing, so the walk goes on", () => {
  const omitted =
    "export function strip(c: { env: string[]; name: string }) {\n  const { env: _env, ...rest } = c;\n  return rest;\n}\n";
  assert.deepEqual(unreadEnvKeysIn(fileTree({ "src/x.ts": omitted })), []);
});

const ENV_RETYPED_FORMS: Array<[string, string]> = [
  ["record", 'const r: Record<string, (name: string) => string | undefined> = typedSource();\nr.get("NEW_NAME");'],
  ["any", 'const r: any = typedSource();\nr.get("NEW_NAME");'],
  ["another interface", 'const r: Plain = typedSource();\nr.get("NEW_NAME");'],
  [
    "optional parameter of another interface",
    'export function use(r?: Plain) { return r?.get("NEW_NAME"); }\nuse(typedSource());',
  ],
];

test("retyped SecretSource forms: a get called after the SecretSource is put in another type is outside the promise, neither read nor named nor stopping the walk", () => {
  for (const [form, code] of ENV_RETYPED_FORMS) {
    const tree = fileTree({ "src/x.ts": `${TYPED_SOURCE}${code}\n` });
    assert.deepEqual(envReadsIn(tree), [], form);
    assert.deepEqual(unreadEnvKeysIn(tree), [], form);
  }
});

test("outside the promise: a readEnv helper reached through a namespace import, an import-equals require or a dynamic import is neither read nor named nor stopping the walk", () => {
  const helper = {
    "src/read.ts": "export function readEnv(name: string) { return process.env[name]; }\nexport default readEnv;\n",
    "src/barrel.ts": 'export { readEnv as r } from "./read.ts";\nexport * as ns from "./read.ts";\n',
  };
  const treeOf = (code: string) => fileTree({ ...helper, "src/x.ts": `const k = "readEnv";\n${code}\n` });
  const base = envReadsIn(treeOf(""));
  assert.notDeepEqual(envReadsIn(treeOf('import { readEnv } from "./read.ts";\nreadEnv("NEW_NAME");')), base);
  const forms: Array<[string, string]> = [
    [
      "namespace default element under another name",
      'import * as m from "./read.ts";\nconst g = m.default;\ng("NEW_NAME");',
    ],
    [
      "barrel namespace element under another name",
      'import * as b from "./barrel.ts";\nconst g = b.r;\ng("NEW_NAME");',
    ],
    [
      "namespace default element by its export-name string key",
      'import * as m from "./read.ts";\nm["default"]("NEW_NAME");',
    ],
    [
      "barrel namespace element by its export-name string key",
      'import * as b from "./barrel.ts";\nb["r"]("NEW_NAME");',
    ],
    ["import-equals require by a computed key", 'import m = require("./read.ts");\nm[k]("NEW_NAME");'],
    ["dynamic import by a computed key", 'const m = await import("./read.ts");\nm[k]("NEW_NAME");'],
    ["namespace re-export by a computed key", 'import * as b from "./barrel.ts";\nb.ns[k]("NEW_NAME");'],
  ];
  for (const [form, code] of forms) {
    const tree = treeOf(code);
    assert.deepEqual(envReadsIn(tree), base, form);
    assert.deepEqual(unreadEnvKeysIn(tree), [], form);
  }
});

test("outside the promise: a SecretSource get reached through a callee that cannot be resolved by name, by a computed key, a key a call returns or Reflect.get, is neither read nor named nor stopping the walk", () => {
  const treeOf = (code: string) =>
    fileTree({ "src/x.ts": `${TYPED_SOURCE}function pick(): string { return "get"; }\n${code}\n` });
  const base = envReadsIn(treeOf(""));
  assert.notDeepEqual(envReadsIn(treeOf('typedSource().get("NEW_NAME");')), base);
  const forms: Array<[string, string]> = [
    ["computed key", 'const k = "get";\ntypedSource()[k]("NEW_NAME");'],
    ["key a call returns", 'typedSource()[pick()]("NEW_NAME");'],
    ["Reflect.get result called in place", 'Reflect.get(typedSource(), "get")("NEW_NAME");'],
  ];
  for (const [form, code] of forms) {
    const tree = treeOf(code);
    assert.deepEqual(envReadsIn(tree), base, form);
    assert.deepEqual(unreadEnvKeysIn(tree), [], form);
  }
});

test("unread env keys helper control: the get of an object that implements SecretSource is read through its object, its import name, a namespace import, a default export, a name its maker returns or another name for it, and a same-named method on any other object is not read", () => {
  const files: Record<string, string> = {
    "src/source.ts": [
      "export interface SecretSource { get(name: string): string | undefined }",
      "export const vault: SecretSource = { get(name: string) { return process.env[name]; } };",
      "export function makeSource(): SecretSource { return { get(name: string) { return process.env[name]; } }; }",
      "",
    ].join("\n"),
    "src/fallback.ts":
      'import type { SecretSource } from "./source.ts";\nexport default { get(name: string) { return process.env[name]; } } satisfies SecretSource;\n',
    "src/use.ts": [
      'import { vault as v, makeSource } from "./source.ts";',
      'import * as ns from "./source.ts";',
      'import fallback from "./fallback.ts";',
      'v.get("BY_IMPORT");',
      'ns.vault.get("BY_NAMESPACE");',
      'fallback.get("BY_DEFAULT");',
      'export function use(source = makeSource()) { return source.get("BY_MAKER"); }',
      "const made = makeSource();",
      'made.get("BY_MADE");',
      "const again = made;",
      'again.get("BY_ALIAS");',
      "const cache = new Map<string, string>();",
      'cache.get("NOT_ENV");',
      'other.get("NOT_ENV_EITHER");',
      "cache.get(dynamic());",
      "",
    ].join("\n"),
  };
  assert.deepEqual(
    envReadsIn(fileTree(files))
      .map(([name]) => name)
      .sort(),
    ["BY_ALIAS", "BY_DEFAULT", "BY_IMPORT", "BY_MADE", "BY_MAKER", "BY_NAMESPACE"],
  );
  assert.deepEqual(unreadEnvKeysIn(fileTree(files)), []);
});

test("unread env keys typed helper control: the get of core's SecretSource is read through any receiver of that interface, a call through another interface or an untyped receiver is neither read nor named, and a SecretSource declared outside core is no SecretSource, so its helper object stops the walk", () => {
  const files: Record<string, string> = {
    "src/source.ts": [
      "export interface SecretSource { get(name: string): string | undefined }",
      "export interface Plain { get(name: string): string | undefined }",
      "export function typedSource(): SecretSource { return { get(name: string) { return process.env[name]; } }; }",
      "",
    ].join("\n"),
    "src/use.ts": [
      'import { typedSource, type SecretSource, type Plain } from "./source.ts";',
      "declare const typed: SecretSource;",
      'typed.get("BY_TYPED");',
      "declare const plain: Plain;",
      'plain.get("UNTIED");',
      'export function viaParam(source: SecretSource) { return source.get("BY_PARAM"); }',
      "declare const given: SecretSource | undefined;",
      "const either = given ?? typedSource();",
      'either.get("BY_EITHER");',
      "const wrapped = Object.freeze(typedSource());",
      'wrapped.get("BY_WRAPPED");',
      "const cache = new Map<string, string>();",
      'cache.get("NOT_ENV");',
      "declare const loose: any;",
      'loose.get("NOT_LOOSE");',
      "",
    ].join("\n"),
  };
  assert.deepEqual(
    envReadsIn(fileTree(files))
      .map(([name]) => name)
      .sort(),
    ["BY_EITHER", "BY_PARAM", "BY_TYPED", "BY_WRAPPED"],
  );
  assert.deepEqual(unreadEnvKeysIn(fileTree(files)), []);
  files["src/use.ts"] = files["src/use.ts"]!.replace(/"[.]\/source[.]ts"/, '"../cli/src/source.ts"');
  files["cli/src/source.ts"] = files["src/source.ts"]!;
  delete files["src/source.ts"];
  assert.throws(() => envReadsIn(fileTree(files)), /束ねた名/);
});

test("unread env keys binding control: a parameter named like a helper object is not that object, and a constant inside a helper named like its parameter is read", () => {
  const files: Record<string, string> = {
    "src/x.ts": [
      "interface SecretSource { get(name: string): string | undefined }",
      "const vault: SecretSource = { get(name: string) { return process.env[name]; } };",
      'export function f(vault: Map<string, string>) { return vault.get("NOT_ENV"); }',
      "export function g(name: string) {",
      '  const inner = () => { const name = "REAL"; return process.env[name]; };',
      "  return inner;",
      "}",
      "",
    ].join("\n"),
  };
  const tree = fileTree(files);
  assert.deepEqual(
    envReadsIn(tree).map(([name]) => name),
    ["REAL"],
  );
  assert.deepEqual(unreadEnvKeysIn(tree), []);
});

test("env alias binding control: an alias of process.env stops the walk even after a name is added through it, and a parameter named like the alias is not process.env", () => {
  const param = "export function g(e: { A_NAME: string }) { return e.A_NAME; }";
  assert.deepEqual(envReadsIn(fileTree({ "src/x.ts": `${param}\n` })), []);
  assert.deepEqual(unreadEnvKeysIn(fileTree({ "src/x.ts": `${param}\n` })), []);
  const aliased = ["const e = process.env;", "export const a = e.A_NAME;", "export const b = e.NEW_KNOB;", param, ""];
  assert.throws(() => unreadEnvKeysIn(fileTree({ "src/x.ts": aliased.join("\n") })), /束ねた名/);
});

test("unread env keys list control: a key through a long chain of names is read, and names that refer to each other end and are named", () => {
  const chain = ['const K0 = ["LONG_CHAIN"];', ...Array.from({ length: 8 }, (_, i) => `const K${i + 1} = K${i};`)];
  const files: Record<string, string> = {
    "src/x.ts": [...chain, "process.env[K8];", "const A = B;", "const B = A;", "process.env[A];", ""].join("\n"),
  };
  assert.deepEqual(
    envReadsIn(fileTree(files)).map(([name]) => name),
    ["LONG_CHAIN"],
  );
  assert.deepEqual(unreadEnvKeysIn(fileTree(files)), ["src/x.ts process.env[A]"]);
});

test("recognized env read forms: the gate promises only these forms, and each reads a name added through it", () => {
  for (const [form, code] of ENV_READ_FORMS) {
    const files = typeof code === "string" ? { "src/x.ts": `${code}\n` } : code;
    const tree = fileTree(files);
    assert.deepEqual(
      envReadsIn(tree).map(([name]) => name),
      ["NEW_NAME"],
      `${form}: a name added through this form is not read`,
    );
  }
});

test("unread env keys control: a key the gate could misread or a read it could drop is named, never skipped or read as another name", () => {
  const files: Record<string, string> = {
    "src/read.ts": "export function readEnv(name: string) { return process.env[name]; }\n",
    "src/index.ts": 'export { readEnv } from "./read.ts";\n',
    "src/x.ts": [
      'import { readEnv } from "./index.ts";',
      'readEnv("H_ONE");',
      "readEnv(pick());",
      'const TABLE = { a: "T_ONE", b: "T_TWO" };',
      "const name = TABLE[which()];",
      "process.env[name];",
      'const outer = "O_ONE";',
      "new Map().forEach((value, outer) => process.env[outer]);",
      'let changing = "L_ONE";',
      "process.env[changing];",
      'process["env"].P_ONE;',
      "Reflect.get(process.env, other());",
      'const grown = ["G_ONE"];',
      'grown.push("G_TWO");',
      "grown.forEach((g) => process.env[g]);",
      'const SET = { a: "S_ONE" };',
      'SET.a = "S_TWO";',
      "const sk = SET[pick()];",
      "process.env[sk];",
      "(process.env as Record<string, string>).W_THREE;",
      "process.env!.W_FOUR;",
      "const relay = (k: string) => wrap(k);",
      'relay("W_SEVEN");',
      "const wrap = (k: string) => readEnv(k);",
      'wrap("W_SIX");',
      'const SH = "SH_ONE";',
      "function shadow() { let SH = pick(); return process.env[SH]; }",
      "for (const SH in pick()) process.env[SH];",
      "",
    ].join("\n"),
  };
  const tree = fileTree(files);
  assert.deepEqual(
    envReadsIn(tree)
      .map(([name]) => name)
      .sort(),
    ["H_ONE", "P_ONE", "T_ONE", "T_TWO", "W_FOUR", "W_SEVEN", "W_SIX", "W_THREE"],
  );
  assert.deepEqual(unreadEnvKeysIn(tree).sort(), [
    "src/x.ts Reflect.get(process.env,other())",
    "src/x.ts process.env[SH]",
    "src/x.ts process.env[SH]",
    "src/x.ts process.env[changing]",
    "src/x.ts process.env[g]",
    "src/x.ts process.env[outer]",
    "src/x.ts process.env[sk]",
    "src/x.ts readEnv(pick())",
  ]);
});

const FIXTURE: Record<string, string> = {
  "src/resolution/config-store.ts": [
    "const CONFIG_STORE_TABLES: Record<keyof ConfigStoreMaps, string> = {",
    '  branding: "branding_configs",',
    "};",
    "",
  ].join("\n"),
  "cli/src/config.ts": [
    "export interface SandboxConfig {",
    "  backend?: string;",
    "}",
    "export interface QmConfig {",
    "  orgName?: string;",
    "  sandbox?: Partial<SandboxConfig>;",
    "  vms?: Record<string, { size?: string }>;",
    "}",
    "",
  ].join("\n"),
};

function fixture(change: (files: Record<string, string>) => void = () => {}): Tree {
  const files = { ...FIXTURE };
  change(files);
  return fileTree(files);
}

test("setting rows control: a name on no row, a row name that is no setting, and a name on two rows are each caught", () => {
  const names = ["config-store:branding_configs", "env:ORG_BRAND_ORG_NAME", "qm-config:orgName"];
  assert.deepEqual(
    unplaced(names, [["config-store:branding_configs", "env:ORG_BRAND_ORG_NAME", "qm-config:orgName"]]),
    {
      missing: [],
      unknown: [],
      twice: [],
    },
  );
  assert.deepEqual(unplaced(names, [["config-store:branding_configs"], ["env:ORG_BRAND_ORG_NAME", "env:GONE"]]), {
    missing: ["qm-config:orgName"],
    unknown: ["env:GONE"],
    twice: [],
  });
  assert.deepEqual(unplaced(names, [names, ["qm-config:orgName"]]).twice, ["qm-config:orgName"]);
});

test("setting rows names control: a nested field under a second declaration of a field already counted is still counted", () => {
  assert.ok(
    configNamesIn(
      fixture((files) => {
        files["cli/src/config.ts"] = files["cli/src/config.ts"]!.replace(
          "sandbox?: Partial<SandboxConfig>;",
          "sandbox?: Partial<SandboxConfig> | { backend?: { image?: string } };",
        );
      }),
    ).includes("qm-config:sandbox.backend.image"),
  );
});

test("setting rows names control: the fixture's config store table and QmConfig fields are read, nested ones through local types, Partial and Record included", () => {
  assert.deepEqual(configNamesIn(fixture()), [
    "config-store:branding_configs",
    "qm-config:orgName",
    "qm-config:sandbox",
    "qm-config:sandbox.backend",
    "qm-config:vms",
    "qm-config:vms.size",
  ]);
});

test("setting rows names control: a config store table behind as, satisfies, a type assertion or a non-null is read", () => {
  for (const wrap of ["(X as const)", "(X satisfies object)", "(<const>X)", "(X)!"])
    assert.deepEqual(
      configNamesIn(
        fixture((files) => {
          files["src/resolution/config-store.ts"] = files["src/resolution/config-store.ts"]!.replace(
            /= (\{[^;]*\});/,
            (_, table: string) => `= ${wrap.replace("X", table)};`,
          );
        }),
      ).filter((n) => n.startsWith("config-store:")),
      ["config-store:branding_configs"],
      wrap,
    );
});

test("setting rows shapes control: fields reached through extends, an intersection, an imported type, readonly or a tuple are read, literal key and element types hold no field, and a shape that cannot be read is an error, never a missed field", () => {
  const sandboxAs = (
    type: string,
    around: { before?: string; after?: string } = {},
    more: Record<string, string> = {},
  ) =>
    fixture((files) => {
      const config = files["cli/src/config.ts"]!.replace("Partial<SandboxConfig>", type);
      files["cli/src/config.ts"] = `${around.before ?? ""}${config}${around.after ?? ""}`;
      Object.assign(files, more);
    });
  const sandboxFields = (tree: Tree) => configNamesIn(tree).filter((n) => n.startsWith("qm-config:sandbox."));
  const both = ["qm-config:sandbox.backend", "qm-config:sandbox.image"];
  assert.deepEqual(
    sandboxFields(sandboxAs("Extended", { after: "interface Extended extends SandboxConfig { image?: string }\n" })),
    both,
  );
  assert.deepEqual(sandboxFields(sandboxAs("SandboxConfig & { image?: string }")), both);
  assert.deepEqual(
    sandboxFields(
      sandboxAs(
        "Imported",
        { before: 'import type { Imported } from "./more.ts";\n' },
        { "cli/src/more.ts": "export interface Imported { image?: string }\n" },
      ),
    ),
    ["qm-config:sandbox.image"],
  );
  assert.deepEqual(
    sandboxFields(sandboxAs("readonly [Extended]", { after: "interface Extended { image?: string }\n" })),
    ["qm-config:sandbox.image"],
  );
  assert.deepEqual(
    sandboxFields(
      sandboxAs("SandboxConfig & { kind?: keyof typeof KINDS; tag?: (typeof TAGS)[number] }", {
        before: 'const KINDS = ["a"];\nconst TAGS = ["b"] as const;\n',
      }),
    ),
    ["qm-config:sandbox.backend", "qm-config:sandbox.kind", "qm-config:sandbox.tag"],
  );
  assert.deepEqual(sandboxFields(sandboxAs('{ [K in "image"]?: string }')), ["qm-config:sandbox.image"]);
  assert.deepEqual(sandboxFields(sandboxAs("typeof DEFAULTS", { before: 'const DEFAULTS = { image: "x" };\n' })), [
    "qm-config:sandbox.image",
  ]);
  assert.deepEqual(sandboxFields(sandboxAs('SandboxConfig["backend"]')), []);
  assert.deepEqual(sandboxFields(sandboxAs('Pick<SandboxConfig, "backend">')), ["qm-config:sandbox.backend"]);
  for (const unreadable of [
    sandboxAs("Outside", { before: 'import type { Outside } from "outside";\n' }),
    sandboxAs("{ [KEY]?: string }"),
    sandboxAs("SandboxConfig", { after: "export interface QmConfig { tenant?: string }\n" }),
  ])
    assert.throws(() => configNamesIn(unreadable), /数え漏らさずに止める/);
});

test("setting rows shapes control: a Record keyed by literals, a Record wrapped in Partial or an index signature reads only its value's fields, and an any, an unread base or a library object type is an error, never a missed field", () => {
  const vmsAs = (type: string, before = "") =>
    fixture((files) => {
      files["cli/src/config.ts"] =
        before + files["cli/src/config.ts"]!.replace("Record<string, { size?: string }>", type);
    });
  const vms = (tree: Tree) => configNamesIn(tree).filter((n) => n.startsWith("qm-config:vms"));
  for (const type of [
    'Record<"a" | "b", { size?: string }>',
    'Partial<Record<"a" | "b", { size?: string }>>',
    'Readonly<Record<"a", { size?: string }>>',
    "{ [name: string]: { size?: string } }",
  ])
    assert.deepEqual(vms(vmsAs(type)), ["qm-config:vms", "qm-config:vms.size"], type);
  for (const [type, before] of [
    ["any", ""],
    ["Based", 'import type { Outside } from "outside";\ninterface Based extends Outside { size?: string }\n'],
    ["Date", ""],
  ])
    assert.throws(() => configNamesIn(vmsAs(type!, before)), /数え漏らさずに止める/, type);
});

test("setting rows footing control: the config store tables or the QmConfig interface gone is an error, never no setting", () => {
  for (const [file, from] of [
    ["src/resolution/config-store.ts", "const CONFIG_STORE_TABLES"],
    ["src/resolution/config-store.ts", '"branding_configs"'],
    ["cli/src/config.ts", "export interface QmConfig {"],
    [
      "cli/src/config.ts",
      "  orgName?: string;\n  sandbox?: Partial<SandboxConfig>;\n  vms?: Record<string, { size?: string }>;",
    ],
  ] as const)
    assert.throws(
      () =>
        configNamesIn(
          fixture((files) => {
            files[file] = files[file]!.replace(from, from.startsWith('"') ? "brand" : "");
          }),
        ),
      /0 件/,
    );
});
