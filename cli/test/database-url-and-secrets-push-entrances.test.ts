import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { flyConfig, tempDir, writeDotEnv } from "./fly-fixture.ts";

const QM = join(import.meta.dirname, "..", "bin", "qm.ts");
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
  const qm = (args: string[], env: Record<string, string> = {}) =>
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
      child.stdin!.end();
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

test(
  "PRM-1584: qm secrets push on Fly calls nothing for a short signing key, stores no secret for an app outside the organization, and refuses an unmarked app without storing CAPABILITY_SECRET",
  { timeout: 200_000 },
  async (t) => {
    const host = machine(
      t,
      flyConfig({
        flyOrg: "operator-org",
        sandbox: { app: "acme-sb" },
        plugins: [{ name: "signer", image: "ghcr.io/acme/signer:1" }],
      }),
    );
    const world = join(host.dir, "fly-world.json");
    host.fake(
      "fly",
      `record(line.endsWith("=-") ? fs.readFileSync(0, "utf8") : "");
const world = JSON.parse(fs.readFileSync(${JSON.stringify(world)}, "utf8"));
if (args[0] === "auth") console.log("someone@example.test");
else if (line.startsWith("apps create")) console.log(world.taken.includes(args[2]) ? "Name has already been taken" : "created");
else if (line.startsWith("apps list")) console.log(JSON.stringify(world.listed.map((Name) => ({ Name }))));
else if (line.startsWith("secrets list")) console.log(world.marked.includes(args[3]) ? world.marker + " digest" : "");
else if (line.startsWith("status")) console.log("{}");`,
    );
    const push = (state: { taken?: string[]; listed?: string[]; marked?: string[]; marker?: string } = {}) => {
      writeFileSync(world, JSON.stringify({ taken: [], listed: [], marked: [], marker: "", ...state }));
      return host.qm(["secrets", "push"]);
    };
    const stored = () =>
      host
        .calls()
        .filter((call) => call.args[0] === "secrets" && call.args[1] === "set" && call.args.at(-1)!.endsWith("=-"))
        .map((call) => `${call.args[4]} ${call.args[5]!.slice(0, -2)}`);

    for (const key of ["CORE_SIGNING_SECRET", "SKILL_SIGNING_SECRET"]) {
      writeDotEnv(host.dir, { [key]: "short" });
      const weak = await push();
      assert.notEqual(weak.code, 0, weak.output);
      assert.match(weak.output, new RegExp(`${key}.*too short`));
      assert.deepEqual(host.calls(), [], "Fly was called although a signing key is too short");
    }

    writeDotEnv(host.dir);
    const fresh = await push();
    assert.equal(fresh.code, 0, fresh.output);
    assert.ok(stored().includes("acme-core CAPABILITY_SECRET"), fresh.output);
    const mark = host.calls().find((call) => call.args.at(-1)!.endsWith("=1"));
    const marker = mark!.args.at(-1)!.slice(0, -2);

    const apps = ["acme-core", "acme-signer"];
    const foreign = { taken: ["acme-signer"], marked: ["acme-signer"], marker };
    const outside = await push(foreign);
    assert.deepEqual(stored(), [], "secrets were stored beside an app outside the organization");
    assert.notEqual(outside.code, 0, outside.output);
    assert.match(outside.output, /acme-signer exists outside configured Fly organization operator-org/);
    const inside = await push({ ...foreign, listed: apps });
    assert.equal(inside.code, 0, inside.output);
    assert.ok(stored().includes("acme-core CAPABILITY_SECRET"), inside.output);

    const taken = { taken: ["acme-core"], listed: apps, marker };
    const unmarked = await push(taken);
    assert.ok(!stored().includes("acme-core CAPABILITY_SECRET"), "an unmarked app was handed CAPABILITY_SECRET");
    assert.notEqual(unmarked.code, 0, unmarked.output);
    assert.match(unmarked.output, /acme-core already exists but is not marked as owned by this deployment/);
    const marked = await push({ ...taken, marked: ["acme-core"] });
    assert.equal(marked.code, 0, marked.output);
    assert.ok(stored().includes("acme-core CAPABILITY_SECRET"), marked.output);
  },
);
