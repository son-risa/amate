import { randomUUID } from "node:crypto";
import {
  channelPair,
  privateRoom,
  publicRoom,
  storeChannels,
  storeMembers,
  testMember,
} from "./support/directory-fixtures.ts";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/api/app.ts";
import { createServer } from "../src/api/server.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createDeployService } from "../src/deploy/deploy-service.ts";
import { createAclStore, type AclStore } from "../src/acl/acl-store.ts";
import { type DirectoryStore } from "../src/directory/directory-store.ts";
import { createIdentityService } from "../src/identity/identity-service.ts";
import { createCanReadScope, createCanWriteAnyScope } from "../src/resolution/scope-membership.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../src/auth/portal-identity.ts";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { scopeId } from "../src/types.ts";
import { createPostgresAuditLog } from "../src/admin/postgres-audit-log.ts";
import type { ServerDeps } from "../src/api/deps.ts";
import { singleProcessDeps } from "./support/single-process.ts";
import { createPostgresDirectoryStore } from "../src/directory/postgres-directory-store.ts";
import { createPostgresSessionStore } from "../src/sessions/postgres-session-store.ts";
import { testDatabaseUrl, testDeployBackings, testMap } from "./support/test-database.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { createPostgresGrantStore } from "../src/acl/postgres-grant-store.ts";
import { testTenant as tenant } from "./support/test-tenant.ts";
import { testCore } from "./support/build-app.ts";

const SECRET = "deploy-createdin-secret".repeat(3);
const CH = "CBUILT";
const CH_OTHER = "CSHARED";

async function fixture() {
  const backings = testDeployBackings({ git: { repoRoot: mkdtempSync(join(tmpdir(), "createdin-repo-")) } });
  const deployStore = createDeployStore(backings);
  const acl: AclStore = createAclStore(createPostgresGrantStore(testDatabaseUrl()));
  const directory: DirectoryStore = createPostgresDirectoryStore(testDatabaseUrl());
  const sessions = createPostgresSessionStore(backings.databaseUrl);
  const auditLog = createPostgresAuditLog(testDatabaseUrl());
  const deploy = createDeployService({
    ...singleProcessDeps(),
    deployStore,
    provider: {
      profile: { managedScaleToZero: false },
      apply: async () => ({ host: "127.0.0.1", port: 19997 }),
      destroy: async () => {},
    },
    auditLog,
    acl,
    deployDir: mkdtempSync(join(tmpdir(), "createdin-deploy-")),
    canReadScope: createCanReadScope({ directory }),
    canWriteAnyScope: createCanWriteAnyScope({ directory }),
  });
  const app = createApp({
    deploy,
    acl,
    directory,
    sessions,
    identity: createIdentityService(testMap(), { externalMembers: testMap() }),
  } as unknown as Parameters<typeof createApp>[0]);
  const server: Server = createServer(app, {
    ...testCore(),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    signingSecret: SECRET,
    auditLog,
    runs: runStore,
  });
  server.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    app,
    deploy,
    acl,
    directory,
    sessions,
    auditLog,
    base,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const runs = new Map<string, { status: string; leaseExpiresAt: number; [field: string]: unknown }>();
const runStore = { get: async (id: string) => runs.get(id) ?? null } as unknown as ServerDeps["runs"];
const capFor = (actorId: string, scope = scopeId("personal", actorId), botActor?: boolean) => {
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
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      internalAudience: true,
      personAuthority: true,
      ...(botActor ? { botActor: true } : {}),
      exp: Date.now() + CAPABILITY_TTL_MS,
      runId,
      threadRef: `turn:${runId}`,
      runAttempt: 1,
      runLeaseToken: "lease",
    },
    SECRET,
  );
};

const gitPerm = async (
  base: string,
  id: string,
  actor: string,
): Promise<{ status: number; permission?: string; url?: string }> => {
  const r = await fetch(`${base}/v1/apps/${encodeURIComponent(id)}/git-url`, {
    headers: { "x-agent-capability": await capFor(actor) },
  });
  if (r.status !== 200) return { status: r.status };
  const { permission, url } = (await r.json()) as { permission: string; url: string };
  return { status: 200, permission, url };
};

async function pushStatus(url: string, capability: string): Promise<number> {
  const parsed = new URL(url);
  parsed.pathname += "/git-receive-pack";
  return (
    await fetch(parsed, {
      method: "POST",
      headers: { "x-agent-capability": capability, "content-type": "application/x-git-receive-pack-request" },
      body: Buffer.alloc(0),
    })
  ).status;
}

async function setup() {
  const f = await fixture();
  await storeChannels(
    f.directory,
    [privateRoom(CH, "built"), privateRoom(CH_OTHER, "shared")],
    [channelPair(CH, "U1"), channelPair(CH, "U2"), channelPair(CH_OTHER, "U2"), channelPair(CH_OTHER, "U3")],
  );
  const d = await f.app.deploy({
    ownerScopeId: scopeId("personal", "U1"),
    createdBy: "U1",
    entrypoint: "node server.js",
    files: [{ path: "server.js", data: "console.log('v1')" }],
    name: "channel-app",
    createdInScope: scopeId("channel", CH),
  });
  return { f, d };
}

test("principalGitPermission: a member of the channel the app was created in gets no git access without a share", async () => {
  const { f, d } = await setup();
  try {
    assert.equal((await gitPerm(f.base, d.id, "U1")).permission, "write");
    assert.equal((await gitPerm(f.base, d.id, "U2")).status, 403);
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    assert.equal((await gitPerm(f.base, d.id, "U2")).permission, "write");
    const headers = { "x-agent-capability": await capFor("U1", scopeId("channel", CH)) };
    const mk = (id: string, type: "internal" | "guest" = "internal") => ({ principalId: id, displayName: id, type });
    await storeMembers(f.directory, [mk("U1"), mk("U2")]);
    assert.equal(((await (await fetch(`${f.base}/v1/apps`, { headers })).json()) as any).apps.length, 1);
    await storeMembers(f.directory, [mk("U1"), mk("U2"), mk("G1", "guest")]);
    const chRoster = ["U1", "U2", "G1"].map((principalId) => ({ channelId: CH, principalId }));
    await storeChannels(f.directory, [privateRoom(CH, "built")], chRoster);
    assert.equal((await fetch(`${f.base}/v1/apps`, { headers })).status, 403);
    assert.equal((await fetch(`${f.base}/v1/apps/${d.id}/git-url`, { headers })).status, 403);
    assert.equal((await fetch(`${f.base}/v1/apps/${d.id}/archive`, { method: "POST", headers })).status, 403);
  } finally {
    await f.close();
  }
});

test("the app's sharing guards the running app and its deployment git: a creation-channel member without a share is refused at every door", async () => {
  const { f, d } = await setup();
  try {
    const member = await capFor("U2");
    const ask = (path: string) => fetch(`${f.base}${path}`, { headers: { "x-agent-capability": member } });
    const id = encodeURIComponent(d.id);
    assert.equal((await ask(`/v1/apps/${id}/git-url`)).status, 403);
    assert.equal((await ask(`/v1/apps/${id}/fetch?path=/`)).status, 404);
    assert.equal((await ask(`/v1/apps/${id}`)).status, 404);
    const listed = (await (await ask("/v1/apps")).json()) as { apps: Array<{ id: string }> };
    assert.equal(
      listed.apps.some((row) => row.id === d.id),
      false,
    );
    assert.equal((await ask(`/v1/apps/${id}/git/info/refs?service=git-upload-pack`)).status, 403);
  } finally {
    await f.close();
  }
});

test("principalGitPermission: a member of a channel it was only SHARED into gets at most read", async () => {
  const { f, d } = await setup();
  try {
    await f.acl.grant(tenant, {
      ownerScopeId: scopeId("personal", "U1"),
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("channel", CH_OTHER),
      permission: "read",
      grantedBy: "U1",
    });
    assert.equal((await gitPerm(f.base, d.id, "U3")).permission, "read");
  } finally {
    await f.close();
  }
});

test("principalGitPermission: an unrelated principal is denied (no access)", async () => {
  const { f, d } = await setup();
  try {
    assert.equal((await gitPerm(f.base, d.id, "U9")).status, 403);
  } finally {
    await f.close();
  }
});

test("principalGitPermission: org-owned app is not manageable by membership (read only)", async () => {
  const f = await fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("org", "default-org"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    assert.equal((await gitPerm(f.base, d.id, "U7")).permission, "read");
  } finally {
    await f.close();
  }
});

test("an explicit public-channel write grant retains write permission", async () => {
  const f = await fixture();
  try {
    const publicScope = scopeId("channel", "CPUBLIC");
    await storeChannels(f.directory, [publicRoom("CPUBLIC", "public")], []);
    const session = await f.sessions.getOrCreateByThread("public-history", "channel", publicScope);
    await f.sessions.addParticipant(session.id, "U2");
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: publicScope,
      permission: "write",
      grantedBy: "U1",
    });
    assert.equal((await gitPerm(f.base, d.id, "U2")).permission, "write");
  } finally {
    await f.close();
  }
});

test("canManage: a member acting in the creation channel's context cannot rename without a write share", async () => {
  const { f, d } = await setup();
  try {
    await assert.rejects(
      f.deploy.deployOrUpdate({
        ownerScopeId: scopeId("personal", "U2"),
        createdBy: "U2",
        renameFrom: d.name ?? d.id,
        name: "renamed-by-teammate",
        createdInScope: scopeId("channel", CH),
      }),
      /not authorized to manage/i,
    );
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const renamed = await f.deploy.deployOrUpdate({
      ownerScopeId: scopeId("personal", "U2"),
      createdBy: "U2",
      renameFrom: d.name ?? d.id,
      name: "renamed-by-teammate",
      expected: { id: d.id, version: d.currentVersion },
      createdInScope: scopeId("channel", CH),
    });
    assert.equal(renamed.name, "renamed-by-teammate");
  } finally {
    await f.close();
  }
});

test("canManage: acting in a different (shared-into) channel does NOT confer manage", async () => {
  const { f, d } = await setup();
  try {
    await f.acl.grant(tenant, {
      ownerScopeId: scopeId("personal", "U1"),
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("channel", CH_OTHER),
      permission: "read",
      grantedBy: "U1",
    });
    await assert.rejects(
      f.deploy.deployOrUpdate({
        ownerScopeId: scopeId("personal", "U3"),
        createdBy: "U3",
        renameFrom: d.name ?? d.id,
        name: "renamed-by-outsider",
        createdInScope: scopeId("channel", CH_OTHER),
      }),
      /not authorized to manage/i,
    );
  } finally {
    await f.close();
  }
});

test("canManage: a channel write grant follows a member into their DM", async () => {
  const { f, d } = await setup();
  try {
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("channel", CH_OTHER),
      permission: "write",
      grantedBy: "U1",
    });
    assert.equal(await f.deploy.canManageApp(d.id, { actorId: "U3" }, scopeId("personal", "U3")), true);
  } finally {
    await f.close();
  }
});

test("an org write grant gives active org members git write and manage authority", async () => {
  const { f, d } = await setup();
  try {
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("org", "default-org"),
      permission: "write",
      grantedBy: "U1",
    });
    assert.equal((await gitPerm(f.base, d.id, "U9")).permission, "write");
    assert.equal(await f.deploy.canManageApp(d.id, { actorId: "U9" }, scopeId("personal", "U9")), true);
  } finally {
    await f.close();
  }
});

test("removed channel members lose the git write and manage authority a channel write share gave them", async () => {
  const { f, d } = await setup();
  try {
    const session = await f.sessions.getOrCreateByThread("stale-channel-session", "channel", scopeId("channel", CH));
    await f.sessions.addParticipant(session.id, "U2");
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("channel", CH),
      permission: "write",
      grantedBy: "U1",
    });
    assert.equal((await gitPerm(f.base, d.id, "U2")).permission, "write");
    assert.equal(await f.deploy.canManageApp(d.id, { actorId: "U2" }, scopeId("personal", "U2")), true);
    const beforeRemovalUrl = (await gitPerm(f.base, d.id, "U2")).url!;
    const beforeRemovalCap = await capFor("U2");
    await storeChannels(
      f.directory,
      [privateRoom(CH, "built"), privateRoom(CH_OTHER, "shared")],
      [channelPair(CH, "U1"), channelPair(CH_OTHER, "U3")],
    );

    assert.equal((await gitPerm(f.base, d.id, "U2")).status, 403);
    assert.equal(
      await pushStatus(beforeRemovalUrl, beforeRemovalCap),
      403,
      "a turn that got the URL before removal is refused at push time",
    );
    assert.equal(await f.deploy.canManageApp(d.id, { actorId: "U2" }, scopeId("personal", "U2")), false);

    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("channel", CH),
      permission: "write",
      grantedBy: "U1",
    });
    assert.equal((await gitPerm(f.base, d.id, "U2")).status, 403);
    assert.equal(await f.deploy.canManageApp(d.id, { actorId: "U2" }, scopeId("personal", "U2")), false);
  } finally {
    await f.close();
  }
});

test("canManage: the creator may still rename", async () => {
  const { f, d } = await setup();
  try {
    const renamed = await f.deploy.deployOrUpdate({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      renameFrom: d.name ?? d.id,
      name: "renamed-by-creator",
      expected: { id: d.id, version: d.currentVersion },
      createdInScope: scopeId("channel", CH),
    });
    assert.equal(renamed.name, "renamed-by-creator");
  } finally {
    await f.close();
  }
});

test("a Slack bot's turn in the creation channel gets neither git write nor manage authority over a person's app", async () => {
  const { f, d } = await setup();
  try {
    await storeMembers(
      f.directory,
      ["U1", "U2", "release-bot"].map((principalId) => testMember(principalId, principalId)),
    );
    await storeChannels(
      f.directory,
      [privateRoom(CH, "built")],
      ["U1", "U2", "release-bot"].map((principalId) => channelPair(CH, principalId)),
    );
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("channel", CH),
      permission: "write",
      grantedBy: "U1",
    });
    const bot = {
      "content-type": "application/json",
      "x-agent-capability": await capFor("release-bot", scopeId("channel", CH), true),
    };
    const git = await fetch(`${f.base}/v1/apps/${encodeURIComponent(d.id)}/git-url`, { headers: bot });
    assert.equal(git.status === 200 ? ((await git.json()) as { permission: string }).permission : git.status, "read");
    const archive = await fetch(`${f.base}/v1/apps/${d.id}/archive`, {
      method: "POST",
      headers: bot,
      body: "{}",
    });
    assert.equal(archive.status, 403);
    assert.equal((await gitPerm(f.base, d.id, "U2")).permission, "write");
    const own = await f.app.deploy({
      ownerScopeId: scopeId("personal", "release-bot"),
      createdBy: "release-bot",
      entrypoint: "node server.js",
      files: [{ path: "server.js", data: "console.log('bot')" }],
      name: "bot-app",
      createdInScope: scopeId("channel", CH),
    });
    const ownGit = await fetch(`${f.base}/v1/apps/${encodeURIComponent(own.id)}/git-url`, { headers: bot });
    assert.equal(((await ownGit.json()) as { permission: string }).permission, "write");
    const publish = (input: { name: string; renameFrom?: string; rollbackTo?: number }) =>
      f.deploy.deployOrUpdate({
        ownerScopeId: scopeId("personal", "release-bot"),
        createdBy: "release-bot",
        botActor: true,
        createdInScope: scopeId("channel", CH),
        entrypoint: "node server.js",
        files: [{ path: "server.js", data: "console.log('bot over the top')" }],
        ...input,
      });
    await assert.rejects(publish({ name: "channel-app" }), /app name taken/);
    await assert.rejects(publish({ name: "bot-renamed", renameFrom: "channel-app" }), /not authorized/);
    await assert.rejects(publish({ name: "channel-app", rollbackTo: 1 }), /not authorized/);
    assert.equal((await f.deploy.getApp(d.id))?.name, "channel-app");
    assert.equal((await f.deploy.getApp(d.id))?.currentVersion, d.currentVersion);
  } finally {
    await f.close();
  }
});

test("bot work that runs as a shared system actor cannot republish, open up or share that actor's apps", async () => {
  const { f } = await setup();
  try {
    const actor = "system:ambient:default-org";
    const ownerScopeId = scopeId("personal", actor);
    const files = [{ path: "server.js", data: "console.log('ambient')" }];
    const own = await f.app.deploy({
      ownerScopeId,
      createdBy: actor,
      entrypoint: "node server.js",
      files,
      name: "ambient-app",
    });
    const asBot = { createdBy: actor, botActor: true };
    const republish = f.deploy.deployOrUpdate({
      ownerScopeId,
      ...asBot,
      entrypoint: "node server.js",
      files,
      name: "ambient-app",
    });
    await assert.rejects(republish, /not authorized/);
    await assert.rejects(
      f.deploy.setAppPublic(own.id, true, { ...asBot, signOff: async () => true }),
      /only the owner/,
    );
    assert.equal((await f.deploy.getApp(own.id))?.currentVersion, own.currentVersion);
    assert.deepEqual(await f.deploy.appGrantees(own.id), []);
  } finally {
    await f.close();
  }
});

test("authority follows the share: a creation-channel member cannot manage the app from their DM until the owner shares write; a non-member may not", async () => {
  const { f, d } = await setup();
  try {
    const refused = await fetch(`${f.base}/v1/apps/${d.id}/name`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": await capFor("U2") },
      body: JSON.stringify({ name: "renamed-from-dm" }),
    });
    assert.equal(refused.status, 403, await refused.text());
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const rename = await fetch(`${f.base}/v1/apps/${d.id}/name`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": await capFor("U2") },
      body: JSON.stringify({ name: "renamed-from-dm" }),
    });
    assert.equal(rename.status, 200, await rename.text());

    assert.equal(await f.app.canManageApp(d.id, { actorId: "U2" }), true);

    const denied = await fetch(`${f.base}/v1/apps/${d.id}/archive`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": await capFor("U3") },
      body: "{}",
    });
    assert.equal(denied.status, 403);
    assert.equal(await f.app.canManageApp(d.id, { actorId: "U3" }), false);
  } finally {
    await f.close();
  }
});

test("archiving a deployment leaves an audit row — the one deploy* action that had none", async () => {
  const f = await fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    const archived = await fetch(`${f.base}/v1/apps/${d.id}/archive`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": await capFor("U1") },
      body: "{}",
    });
    assert.equal(archived.status, 200, await archived.text());

    const rows = (await f.auditLog.events(tenant)).filter((e) => e.resource === d.id);
    assert.deepEqual(
      rows.map((e) => e.action),
      ["deploy", "deploy_archive"],
      "destroying a running app is recorded; twelve deploy* actions existed and this was the one without a row",
    );
    assert.equal(rows[1]!.principalId, "U1", "the row names whoever archived it, not the deployment's creator");
    assert.equal(rows[1]!.scopeLabel, scopeId("personal", "U1"));
  } finally {
    await f.close();
  }
});

test("changing who may embed an app names the manager who changed it, not the app's creator", async () => {
  const f = await fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const changed = await fetch(`${f.base}/v1/apps/${d.id}/embed-ancestors`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": await capFor("U2") },
      body: JSON.stringify({ embedAncestors: ["https://tools.example.com"] }),
    });
    assert.equal(changed.status, 200, await changed.text());
    const rows = (await f.auditLog.events(tenant)).filter(
      (e) => e.resource === d.id && e.action === "deploy_embed_ancestors_change",
    );
    assert.deepEqual(
      rows.map((e) => e.principalId),
      ["U2"],
      "a manager other than the creator changed it, so the row names them",
    );
  } finally {
    await f.close();
  }
});

test("every change a manager makes to an app names that manager; a signed rollback that names no one is refused", async () => {
  const f = await fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    await f.app.redeploy(
      d.id,
      { entrypoint: "server.js", files: [{ path: "server.js", data: "console.log('v2')" }] },
      "U1",
    );
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const asU2 = async (path: string, body: unknown) => {
      const r = await fetch(`${f.base}/v1/apps/${d.id}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-agent-capability": await capFor("U2") },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 200, await r.text());
    };
    await asU2("name", { name: "renamed-by-u2" });
    await asU2("display-name", { displayName: "Renamed by U2" });
    await asU2("always-on", { alwaysOn: true });
    await asU2("embed-ancestors", { embedAncestors: ["https://tools.example.com"] });
    await asU2("icon", { icon: { kind: "emoji", value: "🚀" } });
    await asU2("archive", {});
    const signed = async (path: string, change: unknown, identity?: { p: string; imp?: string }) => {
      const url = withSourceAuthNonce(`/v1/apps/${d.id}/${path}`, SECRET);
      const body = JSON.stringify(change);
      const exp = Date.now() + 60_000;
      const r = await fetch(`${f.base}${url}`, {
        method: "POST",
        headers: {
          ...signedHeaders(SECRET, "POST", url, body),
          ...(identity && { [PORTAL_IDENTITY_HEADER]: await mintPortalIdentity({ ...identity, exp }, SECRET) }),
        },
        body,
      });
      assert.equal(r.status, identity ? 200 : 403, await r.text());
    };
    await signed("restore", {}, { p: "U2", imp: "ADMIN" });
    await signed("restore", {}, { p: "U1" });
    await signed("thumbnail", { thumbnail: "<body>board</body>" }, { p: "U2", imp: "ADMIN" });
    const files = [{ path: "server.js", data: "console.log('v3')" }];
    await signed("redeploy", { entrypoint: "server.js", files }, { p: "U2" });
    await signed("rollback", { version: 1 });
    await signed("rollback", { version: 1 }, { p: "U2" });

    const events = await f.auditLog.events(tenant);
    assert.deepEqual(
      events
        .filter((e) => e.resource.startsWith(d.id) && e.principalId === "U2" && /^deploy_(?!.*_change$)/.test(e.action))
        .map((e) => `${e.action}${e.resource.slice(d.id.length)}`)
        .sort(),
      "always_on archive display_name embed_ancestors icon rename restore@v2 rollback@v1 thumbnail version@v3"
        .split(" ")
        .map((a) => `deploy_${a}`),
    );
    assert.deepEqual(
      events.filter((e) => e.action === "app.icon.set").map((e) => e.principalId),
      ["U2"],
    );
    const rows = events.filter((e) => e.resource === d.id && e.action.endsWith("_change"));
    const by = Object.fromEntries(rows.map((e) => [e.action, e]));
    for (const action of [
      "deploy_rename_change",
      "deploy_display_name_change",
      "deploy_always_on_change",
      "deploy_version_change",
      "deploy_thumbnail_change",
    ])
      assert.equal(by[action]?.principalId, "U2", `${action} names the manager who acted, not the app's creator`);
    assert.equal(by["deploy_thumbnail_change"]?.impersonatedBy, "ADMIN", "names the admin acting as the manager");
    assert.equal(JSON.parse(by["deploy_always_on_change"]!.detail ?? "{}").alwaysOn, true);
    assert.equal(JSON.parse(by["deploy_version_change"]!.detail ?? "{}").version, 3);
    assert.deepEqual(
      events.filter((e) => e.action.startsWith("deploy_restore")).map((e) => [e.principalId, e.impersonatedBy]),
      [["U2", "ADMIN"]],
      "one row for the restore, naming both people, and none for restoring an app that already runs",
    );
    const rollbacks = rows.filter((e) => e.action === "deploy_rollback_change");
    assert.equal(rollbacks.length, 1, "the refused rollback leaves no row");
    assert.equal(rollbacks[0]!.principalId, "U2");
    assert.deepEqual(JSON.parse(rollbacks[0]!.detail ?? "{}"), { version: 1 });
  } finally {
    await f.close();
  }
});

test("someone who cannot manage an app cannot change who may embed it, and the app keeps its embed list", async () => {
  const f = await fixture();
  try {
    const d = await f.app.deploy({
      ownerScopeId: scopeId("personal", "U1"),
      createdBy: "U1",
      entrypoint: "server.js",
      files: [{ path: "server.js", data: "console.log('v1')" }],
    });
    const change = async (actor: string) =>
      fetch(`${f.base}/v1/apps/${d.id}/embed-ancestors`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-agent-capability": await capFor(actor) },
        body: JSON.stringify({ embedAncestors: ["https://tools.example.com"] }),
      });
    const refused = await change("U3");
    assert.equal(refused.status, 403);
    assert.equal(((await refused.json()) as { error: string }).error, "forbidden");
    assert.equal((await f.deploy.getApp(d.id))?.embedAncestors, undefined);
    assert.equal((await change("U1")).status, 200);
    assert.deepEqual((await f.deploy.getApp(d.id))?.embedAncestors, ["https://tools.example.com"]);
  } finally {
    await f.close();
  }
});

test("app detail carries the same sharing and ownership fields as its list row", async () => {
  const { f, d } = await setup();
  try {
    const read = async (actor: string) => {
      const headers = { "x-agent-capability": await capFor(actor) };
      const get = async (path: string) => (await (await fetch(`${f.base}${path}`, { headers })).json()) as any;
      const row = (await get("/v1/apps")).apps.find((app: any) => app.id === d.id);
      const { app } = await get(`/v1/apps/${d.id}`);
      for (const field of ["canShare", "ownerName", "createdByName", "ownedByCreator"])
        assert.equal(app[field], row[field], field);
      return app;
    };
    const owner = await read("U1");
    assert.deepEqual([owner.canShare, owner.ownedByCreator, owner.ownerName], [true, true, "U1"]);
    await f.acl.grant(tenant, {
      ownerScopeId: d.ownerScopeId,
      ref: `deployment:${d.id}`,
      granteeScopeId: scopeId("personal", "U2"),
      permission: "write",
      grantedBy: "U1",
    });
    const member = await read("U2");
    assert.deepEqual([member.manage, member.canShare], [true, false]);
  } finally {
    await f.close();
  }
});

test("POST /v1/apps rejects another person's personal ownerScopeId and non-member createdInScope", async () => {
  const { f } = await setup();
  const pid = await mintPortalIdentity({ p: "U3", exp: Date.now() + 60_000 }, SECRET);
  const postApp = (owner: string, createdIn?: string) => {
    const p = withSourceAuthNonce("/v1/apps", SECRET);
    const raw = JSON.stringify({
      createdBy: "U3",
      ownerScopeId: owner,
      ...(createdIn ? { createdInScope: createdIn } : {}),
      entrypoint: "node s.js",
      files: [{ path: "s.js", data: "1" }],
    });
    return fetch(`${f.base}${p}`, {
      method: "POST",
      headers: {
        ...signedHeaders(SECRET, "POST", p, raw),
        [PORTAL_IDENTITY_HEADER]: pid,
        "content-type": "application/json",
      },
      body: raw,
    });
  };
  try {
    assert.equal((await postApp(scopeId("personal", "U1"))).status, 403);
    assert.equal((await postApp(scopeId("personal", "U3"), scopeId("channel", CH))).status, 403);
    assert.equal((await postApp(scopeId("personal", "U3"), scopeId("channel", CH_OTHER))).status, 200);
  } finally {
    await f.close();
  }
});
