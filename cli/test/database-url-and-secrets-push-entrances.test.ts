import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { flyConfig, tempDir, writeDotEnv } from "./fly-fixture.ts";

const QM = join(import.meta.dirname, "..", "bin", "qm.ts");
const TERMINAL = "--import=data:text/javascript,process.stdin.isTTY=true;process.stdin.setRawMode=()=>{}";
const LOCAL_PG = "pgvector/pgvector:0.8.1-pg16";

interface Call {
  args: string[];
  input: string;
}

function machine(t: TestContext, config: object) {
  const dir = tempDir(t);
  const bin = tempDir(t);
  const log = join(dir, "calls.log");
  writeFileSync(join(dir, "qm.config.jsonc"), JSON.stringify(config));
  const fake = (name: string, script: string) => {
    writeFileSync(
      join(bin, name),
      `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const line = args.join(" ");
const record = (input) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, input }) + "\\n");
${script}
`,
    );
    chmodSync(join(bin, name), 0o755);
  };
  const qm = (args: string[], env: Record<string, string> = {}, typed = "") =>
    new Promise<{ code: number; output: string }>((resolve) => {
      writeFileSync(log, "");
      const child = execFile(
        process.execPath,
        [QM, ...args],
        {
          cwd: dir,
          env: { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, XDG_CONFIG_HOME: dir, ...env },
          timeout: 60_000,
        },
        (error, stdout, stderr) =>
          resolve({ code: error ? Number(error.code ?? -1) : 0, output: `${stdout}${stderr}` }),
      );
      child.stdin!.end(typed);
    });
  const calls = (): Call[] =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((entry) => JSON.parse(entry) as Call)
      : [];
  return { dir, fake, qm, calls };
}

test(
  "PRM-1582: on Docker a blank DATABASE_URL in the environment leaves .env's address in force with no local Postgres, both blank starts one, and no container is handed a blank address",
  { timeout: 200_000 },
  async (t) => {
    const address = "postgres://app:made-up-word@db.example.test:5432/qm";
    for (const [environment, inFile] of [
      ["", address],
      ["   ", address],
      ["", '"   "'],
    ] as const) {
      const host = machine(t, {
        contract: 1,
        orgId: "blankdb",
        publicUrl: "http://localhost:8082",
        target: "docker",
        services: ["core"],
      });
      writeDotEnv(host.dir, { ANTHROPIC_API_KEY: "made-up-word", DATABASE_URL: inFile });
      host.fake(
        "docker",
        `const at = args.indexOf("--env-file");
record(args[0] === "run" && at !== -1 ? fs.readFileSync(args[at + 1], "utf8") : "");
if (args[0] === "version") console.log("25.0");
else if (args[0] === "run") console.log("cid");
else if (args[0] === "logs") console.log("listening on :8080\\n[portal] public front door on http://localhost:8000");
else if (args[0] === "volume" && args[1] !== "ls") { console.error("No such volume"); process.exit(1); }
else if (args[0] === "inspect" && line.endsWith("-pg")) { console.error("No such object"); process.exit(1); }
else if (args[0] === "inspect") console.log("true");`,
      );
      const up = await host.qm(["up"], { DATABASE_URL: environment });
      assert.equal(up.code, 0, up.output);

      const runs = host.calls().filter((call) => call.args[0] === "run");
      const handed = runs.flatMap((run) =>
        [...run.args, ...run.input.split("\n")].filter((entry) => entry.startsWith("DATABASE_URL")),
      );
      const localPg = runs.some((run) => run.args.includes(LOCAL_PG));
      for (const entry of handed) assert.match(entry, /^DATABASE_URL=postgres:\/\//);
      assert.ok(handed.length > 0, up.output);
      if (inFile === address) {
        assert.equal(localPg, false, "a local Postgres was started beside the address in .env");
        assert.deepEqual([...new Set(handed)], [`DATABASE_URL=${address}`]);
      } else {
        assert.equal(localPg, true, "no local Postgres was started");
        for (const entry of handed) assert.match(entry, /^DATABASE_URL=postgres:\/\/postgres:\w+@pg:5432\/qm$/);
      }
    }
  },
);

function flyMachine(t: TestContext, config: object) {
  const host = machine(t, config);
  const world = join(host.dir, "fly-world.json");
  host.fake(
    "fly",
    `record(line.endsWith("=-") ? fs.readFileSync(0, "utf8") : "");
const world = JSON.parse(fs.readFileSync(${JSON.stringify(world)}, "utf8"));
if (args[0] === "auth") console.log("someone@example.test");
else if (line.startsWith("apps create")) console.log(world.taken.includes(args[2]) ? "Name has already been taken" : "created");
else if (line.startsWith("apps list")) console.log(JSON.stringify(world.listed.map((Name) => ({ Name }))));
else if (line.startsWith("secrets list")) console.log((world.held[args[3]] ?? []).map((name) => name + " digest").join("\\n"));
else if (line.startsWith("status")) console.log("{}");`,
  );
  const push = (
    state: { taken?: string[]; listed?: string[]; held?: Record<string, string[]> } = {},
    env = {},
    typed = "",
  ) => {
    writeFileSync(world, JSON.stringify({ taken: [], listed: [], held: {}, ...state }));
    return host.qm(["secrets", "push"], env, typed);
  };
  const stores = () =>
    host
      .calls()
      .filter((call) => call.args[0] === "secrets" && call.args[1] === "set" && call.args.at(-1)!.endsWith("=-"))
      .map((call) => ({ name: `${call.args[4]} ${call.args[5]!.slice(0, -2)}`, value: call.input }));
  return { ...host, push, stores, stored: () => stores().map((store) => store.name) };
}

test(
  "PRM-1584: qm secrets push on Fly calls nothing for a short signing key, stores no secret for an app outside the organization, and refuses an unmarked app without storing CAPABILITY_SECRET",
  { timeout: 200_000 },
  async (t) => {
    const host = flyMachine(
      t,
      flyConfig({
        flyOrg: "operator-org",
        sandbox: { app: "acme-sb" },
        plugins: [{ name: "signer", image: "ghcr.io/acme/signer:1" }],
        env: { core: { DEPLOY_APPS_DOMAIN: "apps.acme.example" } },
      }),
    );
    const { push, stored } = host;
    const gate = { AWS_DEPLOY_GATE_SECRET: "apps-gate".repeat(4) };

    for (const key of [
      "CORE_SIGNING_SECRET",
      "SKILL_SIGNING_SECRET",
      "CAPABILITY_SECRET",
      "PORTAL_IDENTITY_SECRET",
      "PORTAL_SESSION_SECRET",
      "AWS_DEPLOY_GATE_SECRET",
    ]) {
      for (const typed of ["", "short\n"]) {
        writeDotEnv(host.dir, { ...gate, [key]: typed ? "" : "short" });
        const weak = await push({}, typed ? { NODE_OPTIONS: TERMINAL } : {}, typed);
        assert.notEqual(weak.code, 0, weak.output);
        assert.match(weak.output, new RegExp(`${key}.*too short`));
        assert.deepEqual(host.calls(), [], "Fly was called although a signing key is too short");
      }
    }

    writeDotEnv(host.dir, gate);
    const fresh = await push();
    assert.equal(fresh.code, 0, fresh.output);
    assert.ok(stored().includes("acme-core CAPABILITY_SECRET"), fresh.output);
    const mark = host.calls().find((call) => call.args.at(-1)!.endsWith("=1"));
    const marker = mark!.args.at(-1)!.slice(0, -2);

    const apps = ["acme-core", "acme-signer"];
    const foreign = { taken: ["acme-signer"], held: { "acme-signer": [marker] } };
    const outside = await push(foreign);
    assert.deepEqual(stored(), [], "secrets were stored beside an app outside the organization");
    assert.notEqual(outside.code, 0, outside.output);
    assert.match(outside.output, /acme-signer exists outside configured Fly organization operator-org/);
    const inside = await push({ ...foreign, listed: apps });
    assert.equal(inside.code, 0, inside.output);
    assert.ok(stored().includes("acme-core CAPABILITY_SECRET"), inside.output);

    const taken = { taken: ["acme-core"], listed: apps };
    const unmarked = await push(taken);
    assert.ok(!stored().includes("acme-core CAPABILITY_SECRET"), "an unmarked app was handed CAPABILITY_SECRET");
    assert.notEqual(unmarked.code, 0, unmarked.output);
    assert.match(unmarked.output, /acme-core already exists but is not marked as owned by this deployment/);
    const marked = await push({ ...taken, held: { "acme-core": [marker] } });
    assert.equal(marked.code, 0, marked.output);
    assert.ok(stored().includes("acme-core CAPABILITY_SECRET"), marked.output);
  },
);

test(
  "PRM-1583: qm secrets push on Fly names each secret for whoever uses it, gives the signing secret only to a plugin that uses core, takes back what is no longer used, and prefers the deployment's file to the environment",
  { timeout: 200_000 },
  async (t) => {
    const signing = "made-up-signing-word-from-the-environment";
    const { dir, push, stores, stored, calls } = flyMachine(
      t,
      flyConfig({
        plugins: [
          { name: "helper", image: "ghcr.io/acme/helper:1" },
          { name: "signer", image: "ghcr.io/acme/signer:1", coreAccess: false },
        ],
        env: {},
        sandbox: { app: "acme-sb", secretEnv: ["ANTHROPIC_API_KEY", "COMPANY_TOKEN"] },
        secretEnv: { core: { SCREEN_TOKEN: "SHARED_TOKEN" } },
      }),
    );
    const inFile = { ANTHROPIC_API_KEY: "model-word", COMPANY_TOKEN: "company-word", SHARED_TOKEN: "shared-word" };
    writeDotEnv(dir, { ...inFile, CORE_SIGNING_SECRET: "" });
    const held = {
      "acme-core": ["FLY_DEPLOY_API_TOKEN"],
      "acme-signer": ["CORE_API_URL", "CORE_SIGNING_SECRET"],
    };
    const pushed = await push({ held }, { ANTHROPIC_API_KEY: "ignored-word", CORE_SIGNING_SECRET: signing });
    assert.equal(pushed.code, 0, pushed.output);

    const placesOf = (value: string) =>
      stores()
        .filter((store) => store.value === value)
        .map((store) => store.name)
        .sort();
    assert.deepEqual(placesOf("model-word"), [
      "acme-core ANTHROPIC_API_KEY",
      "acme-core FLY_RESIDENT_ENV_ANTHROPIC_API_KEY",
    ]);
    assert.deepEqual(placesOf("company-word"), ["acme-core FLY_RESIDENT_ENV_COMPANY_TOKEN"]);
    assert.deepEqual(placesOf("shared-word"), ["acme-core SCREEN_TOKEN"]);
    assert.deepEqual(placesOf("ignored-word"), []);
    assert.deepEqual(placesOf(signing), ["acme-core CORE_SIGNING_SECRET", "acme-helper CORE_SIGNING_SECRET"]);
    assert.ok(!stored().some((name) => name.startsWith("acme-signer ")), stored().join("\n"));
    const removed = calls()
      .filter((call) => call.args[0] === "secrets" && call.args[1] === "unset")
      .map((call) => call.args.slice(4).join(" "))
      .sort();
    assert.deepEqual(removed, ["acme-core FLY_DEPLOY_API_TOKEN", "acme-signer CORE_API_URL CORE_SIGNING_SECRET"]);
  },
);

test(
  "PRM-1586: qm secrets push on Fly names a required secret that has no value anywhere, and then creates no app and stores no secret",
  { timeout: 200_000 },
  async (t) => {
    const { dir, push, stored, calls } = flyMachine(t, flyConfig());
    writeDotEnv(dir, { SKILL_SIGNING_SECRET: "", FLY_SANDBOX_API_TOKEN: "made-up-word" });
    const refused = await push({}, { SKILL_SIGNING_SECRET: "" });
    assert.notEqual(refused.code, 0, refused.output);
    assert.match(refused.output, /SKILL_SIGNING_SECRET is blank or absent/);
    assert.deepEqual(
      calls().filter((call) => ["create", "set"].includes(call.args[1]!)),
      [],
    );
    const complete = await push({}, { SKILL_SIGNING_SECRET: "made-up-skill-word".repeat(3) });
    assert.equal(complete.code, 0, complete.output);
    assert.ok(stored().includes("acme-core SKILL_SIGNING_SECRET"), complete.output);
  },
);
