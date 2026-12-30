import "./support/auto-fake-sprites.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../src/api/server.ts";
import { createMcpServerStore, type McpServer } from "../src/mcp/mcp-server-store.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { mcpKey, testMap } from "./support/test-database.ts";

const SECRET = "mcp-servers-cli-signing-secret-0123456789";
const ADMIN = "boss@example.com";
const built = stopAtEnd(buildApp(testConfig({ signingSecret: SECRET, adminGrants: `${ADMIN}:org_admin` })));
const store = createMcpServerStore(testMap<McpServer>(), mcpKey);
const server = createServer(built.app, { ...testCore(built), signingSecret: SECRET, mcpServers: store });
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
after(() => new Promise<void>((resolve) => server.close(() => resolve())));

function cli(args: string[], env: Record<string, string> = {}) {
  return new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile(
      process.execPath,
      ["scripts/mcp-servers.ts", ...args],
      {
        env: {
          PATH: process.env.PATH,
          CORE_SIGNING_SECRET: SECRET,
          CORE_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
          ADMIN_ACTOR: `${ADMIN}@default-org`,
          ...env,
        },
      },
      (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err }),
    );
  });
}
const registered = async () => (await store.list()).map((s) => s.id);

test("the signed command registers, lists and removes an MCP server", async () => {
  const token = join(mkdtempSync(join(tmpdir(), "mcp-cli-")), "token");
  writeFileSync(token, "crm-bearer-token\n");
  const added = await cli(
    "add crm --url https://tools.example.com/mcp --auth bearer --no-validate --bearer-token-file"
      .split(" ")
      .concat(token),
  );
  assert.equal(added.code, 0, added.err);
  assert.deepEqual(await registered(), ["crm"]);
  assert.equal((await store.list())[0]!.bearerToken, "crm-bearer-token");
  const listed = await cli(["list"]);
  assert.equal(listed.code, 0, listed.err);
  assert.deepEqual(
    (JSON.parse(listed.out) as { servers: { id: string }[] }).servers.map((s) => s.id),
    ["crm"],
  );
  assert.doesNotMatch(added.out + listed.out, /crm-bearer-token/);
  assert.equal((await cli(["remove", "crm"])).code, 1);
  assert.deepEqual(await registered(), ["crm"]);
  assert.equal((await cli(["remove", "crm", "--yes"])).code, 0);
  assert.deepEqual(await registered(), []);
});

test("the command changes nothing for a wrong signing secret or for a person who is not an administrator", async () => {
  const add = "add crm --url https://tools.example.com/mcp --auth none --no-validate".split(" ");
  for (const [env, status] of [
    [{ CORE_SIGNING_SECRET: "another-signing-secret-0123456789-abcdef" }, "HTTP 401"],
    [{ ADMIN_ACTOR: "nobody@example.com@default-org" }, "HTTP 403"],
  ] as const) {
    const refused = await cli(add, env);
    assert.equal(refused.code, 1);
    assert.match(refused.err, new RegExp(status));
  }
  assert.deepEqual(await registered(), []);
});
