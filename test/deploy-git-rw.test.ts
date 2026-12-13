import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, request as httpRequest, ServerResponse, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/api/app.ts";
import { createServer } from "../src/api/server.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createDeployService } from "../src/deploy/deploy-service.ts";
import { createAclStore, type AclStore } from "../src/acl/acl-store.ts";
import { createIdentityService } from "../src/identity/identity-service.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { scopeId } from "../src/types.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { createPostgresAuditLog } from "../src/admin/postgres-audit-log.ts";
import { deployRef, encodeRef } from "../src/acl/resource-ref.ts";
import type { ServerDeps } from "../src/api/deps.ts";
import { singleProcessDeps } from "./support/single-process.ts";
import { createPostgresDirectoryStore } from "../src/directory/postgres-directory-store.ts";
import { createPostgresSessionStore } from "../src/sessions/postgres-session-store.ts";
import { testDatabaseUrl, testDeployBackings, testMap } from "./support/test-database.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { createPostgresGrantStore } from "../src/acl/postgres-grant-store.ts";
import { testTenant as tenant } from "./support/test-tenant.ts";
import { testCore } from "./support/build-app.ts";

const execFileP = promisify(execFile);
const SECRET = "deploy-git-rw-secret".repeat(3);
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "T",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "T",
  GIT_COMMITTER_EMAIL: "t@t",
  GIT_TERMINAL_PROMPT: "0",
};

function fixture(urls: { apiBaseUrl?: string; publicUrl?: string } = {}) {
  const backings = testDeployBackings({ git: { repoRoot: mkdtempSync(join(tmpdir(), "git-rw-repo-")) } });
  const deployStore = createDeployStore(backings);
  const acl: AclStore = createAclStore(createPostgresGrantStore(testDatabaseUrl()));
  const deploy = createDeployService({
    ...singleProcessDeps(),
    deployStore,
    provider: {
      profile: { managedScaleToZero: false },
      apply: async () => ({ host: "127.0.0.1", port: 19998 }),
      destroy: async () => {},
    },
    auditLog: { record() {}, events: async () => [], tail: async () => [] },
    acl,
    deployDir: mkdtempSync(join(tmpdir(), "git-rw-deploy-")),
  });
  const identity = createIdentityService(testMap(), { externalMembers: testMap() });
  const directory = createPostgresDirectoryStore(testDatabaseUrl());
  const auditLog = createPostgresAuditLog(testDatabaseUrl());
  const app = createApp({
    deploy,
    acl,
    directory,
    sessions: createPostgresSessionStore(backings.databaseUrl),
    identity,
    auditLog,
  } as unknown as Parameters<typeof createApp>[0]);
  const server: Server = createServer(app, {
    ...testCore(),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    signingSecret: SECRET,
    identity,
    auditLog,
    runs: runStore,
    ...urls,
  });
  server.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    app,
    deploy,
    acl,
    directory,
    identity,
    auditLog,
    base,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const gitUrl = (base: string, appId: string) => `${base}/v1/apps/${encodeURIComponent(appId)}/git`;

async function gitPost(url: string, capability: string, service: string, body: Buffer): Promise<Response> {
  return fetch(`${url}/${service}`, {
    method: "POST",
    headers: { "x-agent-capability": capability, "content-type": `application/x-${service}-request` },
    body,
  });
}

async function pushStatus(url: string, capability: string, body = Buffer.alloc(0)): Promise<number> {
  return (await gitPost(url, capability, "git-receive-pack", body)).status;
}

const runs = new Map<string, { status: string; leaseExpiresAt: number; [field: string]: unknown }>();
const runStore = { get: async (id: string) => runs.get(id) ?? null } as unknown as ServerDeps["runs"];
const endRuns = () => {
  for (const run of runs.values()) run.status = "completed";
};

const capFor = (actorId: string, scope?: string) => {
  const runId = randomUUID();
  runs.set(runId, {
    status: "running",
    sessionId: `turn:${runId}`,
    attempts: 1,
    leaseToken: "lease",
    leaseExpiresAt: Date.now() + 600_000,
    request: { actor: { id: actorId } },
  });
  return mintCapabilityToken(
    {
      actorId,
      scopeId: scope ?? scopeId("personal", actorId),
      audienceScopeId: scope ?? scopeId("personal", actorId),
      aud: CONTROL_PLANE_AUD,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
      runId,
      threadRef: `turn:${runId}`,
      runAttempt: 1,
      runLeaseToken: "lease",
    },
    SECRET,
  );
};

const gitAs = async (actorId: string) => ["-c", `http.extraHeader=x-agent-capability: ${await capFor(actorId)}`];

test("a read-shared person's turn can clone but cannot push (403 on receive-pack)", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "read",
      grantedBy: "U1",
    });
    const work = mkdtempSync(join(tmpdir(), "git-rw-clone-"));
    await execFileP("git", [...(await gitAs("U2")), "clone", "--quiet", gitUrl(f.base, d.id), work], { env: GIT_ENV });

    await writeFile(join(work, "server.js"), "console.log('v2')");
    await execFileP("git", ["add", "-A"], { cwd: work, env: GIT_ENV });
    await execFileP("git", ["commit", "-q", "-m", "v2"], { cwd: work, env: GIT_ENV });
    await assert.rejects(
      execFileP("git", [...(await gitAs("U2")), "push", "origin", "HEAD:current"], { cwd: work, env: GIT_ENV }),
      /403|read-only|forbidden/i,
    );

    const after = await f.deploy.listApps();
    assert.equal(after[0]!.versions.length, 1);
  } finally {
    await f.close();
  }
});

test("a git request whose body the backend stops reading completes and leaves the endpoint working", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    const url = gitUrl(f.base, d.id);
    await (
      await gitPost(url, await capFor("U1"), "git-upload-pack", Buffer.alloc(16 * 1024 * 1024, "z"))
    ).arrayBuffer();
    const work = mkdtempSync(join(tmpdir(), "git-rw-clone-"));
    await execFileP("git", [...(await gitAs("U1")), "clone", "--quiet", url, work], { env: GIT_ENV });
  } finally {
    await f.close();
  }
});

test("the owner's turn can push, and the push registers a new immutable version", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    const work = mkdtempSync(join(tmpdir(), "git-rw-push-"));
    await execFileP("git", [...(await gitAs("U1")), "clone", "--quiet", gitUrl(f.base, d.id), work], { env: GIT_ENV });

    await mkdir(join(work, "sub"), { recursive: true });
    await writeFile(join(work, "server.js"), "console.log('v2')");
    await writeFile(join(work, "sub/new.txt"), "added");
    await execFileP("git", ["add", "-A"], { cwd: work, env: GIT_ENV });
    await execFileP("git", ["commit", "-q", "-m", "v2"], { cwd: work, env: GIT_ENV });
    const { stdout: pushedSha } = await execFileP("git", ["rev-parse", "HEAD"], { cwd: work, env: GIT_ENV });
    await execFileP("git", [...(await gitAs("U1")), "push", "origin", "HEAD:current"], { cwd: work, env: GIT_ENV });

    const fresh = (await f.deploy.listApps())[0]!;
    assert.equal(fresh.versions.length, 2);
    assert.equal(fresh.currentVersion, 2);
    const v2 = fresh.versions.find((v) => v.version === 2)!;
    assert.equal(v2.commit, pushedSha.trim());
    assert.equal(v2.entrypoint, "node server.js");
  } finally {
    await f.close();
  }
});

test("a push names the person who pushed in the audit, not the app's creator", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const work = mkdtempSync(join(tmpdir(), "git-rw-push-by-"));
    await execFileP("git", [...(await gitAs("U2")), "clone", "--quiet", gitUrl(f.base, d.id), work], { env: GIT_ENV });
    await writeFile(join(work, "server.js"), "console.log('v2')");
    await execFileP("git", ["commit", "-q", "-am", "v2"], { cwd: work, env: GIT_ENV });
    await execFileP("git", [...(await gitAs("U2")), "push", "origin", "HEAD:current"], { cwd: work, env: GIT_ENV });

    const rows = (await f.auditLog.events(tenant)).filter(
      (e) => e.resource === d.id && e.action === "deploy_git_push_change",
    );
    assert.deepEqual(
      rows.map((e) => [e.principalId, e.scopeLabel]),
      [["U2", d.ownerScopeId]],
    );
  } finally {
    await f.close();
  }
});

test("a turn whose person was deactivated after it started cannot push", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    const capability = await capFor("U1");
    await f.identity.deactivate("U1");
    assert.equal(await pushStatus(gitUrl(f.base, d.id), capability), 401);
  } finally {
    await f.close();
  }
});

test("git-url endpoint: write for the owner, read for a read-grantee, 403 for no access", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    await f.acl.grant(tenant, {
      ownerScopeId: scopeId("personal", "U1"),
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "read",
      grantedBy: "U1",
    });

    const ask = async (actor: string) =>
      fetch(`${f.base}/v1/apps/${encodeURIComponent(d.id)}/git-url`, {
        headers: { "x-agent-capability": await capFor(actor) },
      });

    const owner = await ask("U1");
    assert.equal(owner.status, 200);
    const ownerBody = (await owner.json()) as { url: string; permission: string };
    assert.equal(ownerBody.permission, "write");
    assert.match(ownerBody.url, new RegExp(`/v1/apps/${d.id}/git`));
    assert.equal(new URL(ownerBody.url).username, "");
    assert.equal(new URL(ownerBody.url).password, "");

    const ownerCap = await capFor("U1");
    await execFileP("git", ["-c", `http.extraHeader=x-agent-capability: ${ownerCap}`, "ls-remote", ownerBody.url], {
      env: GIT_ENV,
    });
    await f.identity.deactivate("U1");
    await assert.rejects(
      execFileP("git", ["-c", `http.extraHeader=x-agent-capability: ${ownerCap}`, "ls-remote", ownerBody.url], {
        env: GIT_ENV,
      }),
      /401|403|Authentication failed|could not read Username/i,
    );

    const reader = await ask("U2");
    assert.equal(reader.status, 200);
    assert.equal(((await reader.json()) as { permission: string }).permission, "read");

    const stranger = await ask("U3");
    assert.equal(stranger.status, 403);

    await f.acl.grant(tenant, {
      ownerScopeId: scopeId("personal", "U1"),
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U3"),
      permission: "write",
      grantedBy: "U1",
    });
    const writer = await ask("U3");
    assert.equal(writer.status, 200);
    assert.equal(((await writer.json()) as { permission: string }).permission, "write");

    const anon = await fetch(`${f.base}/v1/apps/${encodeURIComponent(d.id)}/git-url`);
    assert.equal(anon.status, 401);
  } finally {
    await f.close();
  }
});

test("the git URL carries no credential: git acts as the person of the turn, so a URL left in a shared sandbox lets nobody else push", async () => {
  const f = fixture();
  const work = mkdtempSync(join(tmpdir(), "git-rw-turn-"));
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    const r = await fetch(`${f.base}/v1/apps/${encodeURIComponent(d.id)}/git-url`, {
      headers: { "x-agent-capability": await capFor("U1") },
    });
    const { url } = (await r.json()) as { url: string };

    await execFileP("git", [...(await gitAs("U1")), "clone", "--quiet", url, work], { env: GIT_ENV });
    const config = await execFileP("git", ["config", "--get", "remote.origin.url"], { cwd: work, env: GIT_ENV });
    assert.equal(config.stdout.trim(), url, "the remote the sandbox keeps is the bare URL");

    await assert.rejects(
      execFileP("git", ["ls-remote", url], { env: GIT_ENV }),
      /401|Authentication failed|could not read Username/i,
    );
    await assert.rejects(
      execFileP("git", [...(await gitAs("U2")), "ls-remote", url], { env: GIT_ENV }),
      /403|unable to access/i,
    );

    await f.acl.grant(tenant, {
      ownerScopeId: scopeId("personal", "U1"),
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "read",
      grantedBy: "U1",
    });
    await execFileP("git", [...(await gitAs("U2")), "ls-remote", url], { env: GIT_ENV });
    const forged = new URL(url);
    forged.pathname += "/git-receive-pack";
    const push = await fetch(forged, {
      method: "POST",
      headers: { "x-agent-capability": await capFor("U2"), "content-type": "application/x-git-receive-pack-request" },
      body: Buffer.alloc(0),
    });
    assert.equal(push.status, 403, "a reader's turn cannot push through the bare URL");
  } finally {
    rmSync(work, { recursive: true, force: true });
    await f.close();
  }
});

test("a turn's capability opens deployment git only while the turn runs and its person is still in the place it ran", async () => {
  const f = fixture();
  try {
    await f.directory.replaceChannels(
      [{ channelId: "CROOM", name: "room", isPrivate: true }],
      [
        { channelId: "CROOM", principalId: "U1" },
        { channelId: "CROOM", principalId: "U2" },
      ],
    );
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    const url = `${f.base}/v1/apps/${encodeURIComponent(d.id)}/git`;
    const lsRemote = async (capability: string) =>
      (
        await fetch(`${url}/info/refs?service=git-upload-pack`, {
          headers: { "x-agent-capability": capability },
        })
      ).status;
    const live = await capFor("U1", scopeId("channel", "CROOM"));
    assert.equal(await lsRemote(live), 200, "the owner's live turn in the room reads");
    await f.directory.replaceChannels(
      [{ channelId: "CROOM", name: "room", isPrivate: true }],
      [{ channelId: "CROOM", principalId: "U2" }],
    );
    assert.equal(await lsRemote(live), 403, "a turn whose person left the room is refused");
    const ended = await capFor("U1");
    assert.equal(await lsRemote(ended), 200);
    endRuns();
    assert.equal(await lsRemote(ended), 403, "a turn that has ended is refused");
  } finally {
    await f.close();
  }
});

test("git-url endpoint returns a clonable API URL when web and API origins differ", async () => {
  let coreBase = "";
  const ingress = createHttpServer((req, res) => {
    const upstream = httpRequest(
      new URL(req.url ?? "/", coreBase),
      { method: req.method, headers: req.headers },
      (upstreamResponse) => {
        res.writeHead(upstreamResponse.statusCode ?? 500, upstreamResponse.headers);
        upstreamResponse.pipe(res);
      },
    );
    upstream.on("error", (error) => res.destroy(error));
    req.pipe(upstream);
  });
  ingress.listen(0);
  const apiBaseUrl = `http://127.0.0.1:${(ingress.address() as AddressInfo).port}`;
  const f = fixture({ apiBaseUrl, publicUrl: "https://web.example" });
  coreBase = f.base;
  try {
    const publishedApp = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    const response = await fetch(`${f.base}/v1/apps/${encodeURIComponent(publishedApp.id)}/git-url`, {
      headers: { "x-agent-capability": await capFor("U1") },
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { url: string };
    assert.equal(new URL(body.url).origin, apiBaseUrl);
    const work = mkdtempSync(join(tmpdir(), "git-url-clone-"));
    await execFileP(
      "git",
      ["-c", `http.extraHeader=x-agent-capability: ${await capFor("U1")}`, "clone", "--quiet", body.url, work],
      { env: GIT_ENV },
    );
  } finally {
    await f.close();
    await new Promise<void>((resolve) => ingress.close(() => resolve()));
  }
});

test("git-url endpoint: an org-owned app is read for a plain member, write only with a write grant", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("org", "default-org"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    const ask = async (actor: string) =>
      fetch(`${f.base}/v1/apps/${encodeURIComponent(d.id)}/git-url`, {
        headers: { "x-agent-capability": await capFor(actor) },
      });

    const member = await ask("U2");
    assert.equal(member.status, 200);
    assert.equal(((await member.json()) as { permission: string }).permission, "read");

    await f.acl.grant(tenant, {
      ownerScopeId: scopeId("org", "default-org"),
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const promoted = await ask("U2");
    assert.equal(((await promoted.json()) as { permission: string }).permission, "write");
  } finally {
    await f.close();
  }
});

test("a garbage push body that git rejects early fails the request without crashing core", async () => {
  const f = fixture();
  const uncaught: unknown[] = [];
  const onUncaught = (error: unknown) => uncaught.push(error);
  process.on("uncaughtException", onUncaught);
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    assert.equal(await pushStatus(gitUrl(f.base, d.id), await capFor("U1"), Buffer.alloc(8_000_000, 0x5a)), 500);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(uncaught, []);
  } finally {
    process.off("uncaughtException", onUncaught);
    await f.close();
  }
});

test("an explicit unshare waits for a push already past its check, so no push writes after the unshare returns", async () => {
  const f = fixture();
  const work = mkdtempSync(join(tmpdir(), "git-rw-race-"));
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    await f.app.shareApp(d.id, scopeId("personal", "U2"), "write", { createdBy: "U1" });
    await execFileP("git", [...(await gitAs("U2")), "clone", "--quiet", gitUrl(f.base, d.id), work], { env: GIT_ENV });
    await writeFile(join(work, "server.js"), "console.log('v2')");
    await execFileP("git", ["commit", "-q", "-am", "v2"], { cwd: work, env: GIT_ENV });

    let unshared = false;
    let unshare: Promise<unknown> = Promise.resolve();
    let inLock = false;
    const permissionFor = f.app.appGitPermissionFor.bind(f.app);
    f.app.appGitPermissionFor = async (id, caller) => {
      const permission = await permissionFor(id, caller);
      if (caller.actorId === "U2" && inLock && !unshared) {
        inLock = false;
        unshare = f.app.shareApp(d.id, scopeId("personal", "U2"), null, { createdBy: "U1" }).then(() => {
          unshared = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return permission;
    };
    const pushGit = f.deploy.pushGit.bind(f.deploy);
    const writes: { ok: boolean; afterUnshare: boolean }[] = [];
    f.deploy.pushGit = (id, runReceivePack) =>
      pushGit(id, async () => {
        inLock = true;
        const out = await runReceivePack();
        writes.push({ ok: out.ok, afterUnshare: unshared });
        return out;
      });

    await execFileP("git", [...(await gitAs("U2")), "push", "origin", "HEAD:current"], {
      cwd: work,
      env: GIT_ENV,
    }).catch(() => {});
    await unshare;
    assert.ok(writes.some((w) => w.ok));
    assert.deepEqual(
      writes.filter((w) => w.ok && w.afterUnshare),
      [],
      "receive-pack wrote refs after the unshare had already returned",
    );
    assert.equal(await pushStatus(gitUrl(f.base, d.id), await capFor("U2")), 403);
  } finally {
    rmSync(work, { recursive: true, force: true });
    await f.close();
  }
});

test("a push or fetch whose turn ends after its request head arrives is refused before git runs", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    const sent = async (service: "git-receive-pack" | "git-upload-pack") => {
      const capability = await capFor("U1");
      const target = new URL(`${gitUrl(f.base, d.id)}/${service}`);
      return new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          target,
          {
            method: "POST",
            headers: { "x-agent-capability": capability, "content-type": `application/x-${service}-request` },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        req.write("0000");
        setTimeout(() => {
          endRuns();
          req.end();
        }, 200);
      });
    };
    assert.equal(await sent("git-receive-pack"), 403, "the push is refused once its turn has ended");
    assert.equal(await sent("git-upload-pack"), 403, "the fetch is refused once its turn has ended");
    assert.equal((await f.deploy.listApps())[0]!.versions.length, 1);
  } finally {
    await f.close();
  }
});

test("a public channel counts as a place everyone in the company is in, so the owner's turn there still reaches git after leaving it", async () => {
  const f = fixture();
  try {
    await f.directory.replaceChannels(
      [{ channelId: "CPUB", name: "general", isPrivate: false }],
      [
        { channelId: "CPUB", principalId: "U1" },
        { channelId: "CPUB", principalId: "U2" },
      ],
    );
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    const capability = await capFor("U1", scopeId("channel", "CPUB"));
    await f.directory.replaceChannels(
      [{ channelId: "CPUB", name: "general", isPrivate: false }],
      [{ channelId: "CPUB", principalId: "U2" }],
    );
    const res = await fetch(`${gitUrl(f.base, d.id)}/info/refs?service=git-upload-pack`, {
      headers: { "x-agent-capability": capability },
    });
    assert.equal(res.status, 200);
  } finally {
    await f.close();
  }
});

test("deployment git refuses an empty or doubled capability header and a URL token with 401", async () => {
  const f = fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "x",
      files: [{ path: "server.js", data: "1" }],
    });
    const capability = await capFor("U1");
    const target = new URL(`${gitUrl(f.base, d.id)}/info/refs?service=git-upload-pack`);
    const status = (headers: string[]) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(target, { headers: ["host", target.host, ...headers] }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on("error", reject);
        req.end();
      });
    assert.equal(await status(["x-agent-capability", capability]), 200);
    assert.equal(await status(["x-agent-capability", ""]), 401);
    assert.equal(await status(["x-agent-capability", capability, "x-agent-capability", capability]), 401);
    assert.equal(await status(["authorization", `Bearer ${capability}`]), 401);
    const urlToken = await mintSignedPayload(
      { version: 1, deploymentId: d.id, permission: "write", principalId: "U1", exp: Date.now() + 60_000 },
      SECRET,
    );
    assert.equal(
      await status(["authorization", `Basic ${Buffer.from(`deployment:${urlToken}`).toString("base64")}`]),
      401,
    );
  } finally {
    await f.close();
  }
});
async function fetchRacingUnshare(
  unshareFrom: (f: ReturnType<typeof fixture>, deploymentId: string) => Promise<unknown>,
  urlKey: (d: { id: string; name?: string }) => string = (d) => d.id,
) {
  const f = fixture();
  const end = ServerResponse.prototype.end;
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
      name: "racing-fetch",
    });
    await f.app.shareApp(d.id, scopeId("personal", "U2"), "read", { createdBy: "U1" });
    const url = gitUrl(f.base, urlKey(d));
    const commit = (await f.deploy.listApps())[0]!.versions[0]!.commit!;

    let unshared = false;
    let unshare: Promise<unknown> = Promise.resolve();
    let checks = 0;
    const permissionFor = f.app.appGitPermissionFor.bind(f.app);
    f.app.appGitPermissionFor = async (id, caller) => {
      const permission = await permissionFor(id, caller);
      if (caller.actorId === "U2" && ++checks === 2) {
        unshare = unshareFrom(f, d.id).then(() => {
          unshared = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return permission;
    };
    const sent: { status: number; afterUnshare: boolean }[] = [];
    ServerResponse.prototype.end = function (this: ServerResponse, ...args: unknown[]) {
      if (this.req?.url?.endsWith("/git-upload-pack"))
        this.once("finish", () => sent.push({ status: this.statusCode, afterUnshare: unshared }));
      return (end as (...a: unknown[]) => ServerResponse).apply(this, args);
    } as typeof end;

    const want = `want ${commit}\n`;
    const body = `${(want.length + 4).toString(16).padStart(4, "0")}${want}00000009done\n`;
    const res = await fetch(`${url}/git-upload-pack`, {
      method: "POST",
      headers: { "x-agent-capability": await capFor("U2"), "content-type": "application/x-git-upload-pack-request" },
      body,
    });
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    await unshare;
    assert.equal(checks, 2);
    assert.deepEqual(
      sent.filter((s) => s.status === 200 && s.afterUnshare),
      [],
      "the pack went out after the unshare had already returned",
    );
    assert.equal(
      (
        await fetch(`${url}/git-upload-pack`, {
          method: "POST",
          headers: {
            "x-agent-capability": await capFor("U2"),
            "content-type": "application/x-git-upload-pack-request",
          },
          body,
        })
      ).status,
      403,
    );
  } finally {
    ServerResponse.prototype.end = end;
    await f.close();
  }
}

test("an explicit unshare waits for a fetch already past its check, so no pack goes out after the unshare returns", () =>
  fetchRacingUnshare((f, id) => f.app.shareApp(id, scopeId("personal", "U2"), null, { createdBy: "U1" })));

test("a grant revoke of an app share waits for a fetch already past its check, so no pack goes out after the revoke returns", () =>
  fetchRacingUnshare((f, id) =>
    f.app.revokeGrant(tenant, scopeId("personal", "U1"), encodeRef(deployRef(id)), scopeId("personal", "U2"), "U1"),
  ));

test("a fetch through the app's name waits for an unshare the same as one through its id, so no pack goes out after the unshare returns", () =>
  fetchRacingUnshare(
    (f, id) => f.app.shareApp(id, scopeId("personal", "U2"), null, { createdBy: "U1" }),
    (d) => d.name!,
  ));
