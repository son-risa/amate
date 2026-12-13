import { execFile } from "node:child_process";
import { TEST_TENANT } from "./support/test-tenant.ts";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../src/api/server.ts";
import type { App } from "../src/api/app.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import type { ServerDeps } from "../src/api/deps.ts";
import { createDeployStore, type PublishedApp } from "../src/deploy/deploy-store.ts";
import type { DeployGitArchive } from "../src/deploy/deploy-git-store.ts";
import { scopeId } from "../src/types.ts";
import { testMap, testDeployBackings, testDatabaseUrl } from "./support/test-database.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { testCore } from "./support/build-app.ts";

const execFileP = promisify(execFile);
const SECRET = "deploy-git-remote-secret".repeat(3);

async function fixture(): Promise<{
  base: string;
  close: () => Promise<void>;
  deployment: PublishedApp;
}> {
  const backing = testDeployBackings();
  const archiveStore = testMap<DeployGitArchive>();
  const writerStore = createDeployStore({
    ...backing,
    git: { repoRoot: mkdtempSync(join(tmpdir(), "deploy-git-remote-writer-")), archiveStore },
  });
  const publishedApp = await writerStore.create({
    ownerScopeId: scopeId("personal", "U1"),
    createdBy: "U1",
    entrypoint: "node server.js",
    snapshotDir: "/unused",
    files: [
      { path: "server.js", data: "console.log('hello')" },
      { path: "data.json", data: '{"n":1}' },
    ],
    name: "git-remote",
  });
  await writerStore.setAppliedVersion(publishedApp.id, 1);
  const readerStore = createDeployStore({
    ...backing,
    git: { repoRoot: mkdtempSync(join(tmpdir(), "deploy-git-remote-reader-")), archiveStore },
  });
  const app = {
    tenantFor: async () => TEST_TENANT,
    getApp: async (idOrName: string) =>
      idOrName === publishedApp.id || idOrName === publishedApp.name ? publishedApp : null,
    appGitRepoPath: async (id: string) => (id === publishedApp.id ? await readerStore.repoUrl(id) : null),
    appGitPermissionFor: async (id: string, who: { actorId: string }) =>
      id === publishedApp.id && who.actorId === "U1" ? "read" : null,
    authorizesCapabilityScope: async () => true,
  } as unknown as App;
  const runs = {
    get: async (id: string) =>
      id === "run-1"
        ? {
            status: "running",
            sessionId: "turn:run-1",
            attempts: 1,
            leaseToken: "lease",
            leaseExpiresAt: Date.now() + 600_000,
            request: { actor: { id: "U1" } },
          }
        : null,
  } as unknown as ServerDeps["runs"];
  const server: Server = createServer(app, {
    ...testCore(),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    signingSecret: SECRET,
    runs,
  });
  server.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, deployment: publishedApp, close: () => new Promise<void>((r) => server.close(() => r())) };
}

function turnCapability(): Promise<string> {
  return mintCapabilityToken(
    {
      actorId: "U1",
      scopeId: scopeId("personal", "U1"),
      aud: CONTROL_PLANE_AUD,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
      runId: "run-1",
      threadRef: "turn:run-1",
      runAttempt: 1,
      runLeaseToken: "lease",
    },
    SECRET,
  );
}

test("app git remote serves the current ref to a real git client", async () => {
  const f = await fixture();
  try {
    const v = f.deployment.versions[0]!;
    const { stdout } = await execFileP("git", [
      "-c",
      `http.extraHeader=x-agent-capability: ${await turnCapability()}`,
      "ls-remote",
      `${f.base}/v1/apps/${encodeURIComponent(f.deployment.id)}/git`,
      "refs/heads/current",
    ]);
    assert.equal(stdout.trim(), `${v.commit}\trefs/heads/current`);
  } finally {
    await f.close();
  }
});

test("app git remote rejects unauthenticated fetches when core auth is configured", async () => {
  const f = await fixture();
  try {
    const res = await fetch(
      `${f.base}/v1/apps/${encodeURIComponent(f.deployment.id)}/git/info/refs?service=git-upload-pack`,
    );
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /app git/);
  } finally {
    await f.close();
  }
});
