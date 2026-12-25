import test from "node:test";
import assert from "node:assert/strict";
import { administersCron } from "../../../../src/api/cron-administration.ts";
import type { Cron } from "../../../../src/triggers/types.ts";
import { mayOpenPrivateThings } from "../../../../src/auth/self-read-audience.ts";
import type { SharingPosture } from "../../../../src/resolution/sharing-posture.ts";
import { scopeId } from "../../../../src/types.ts";

let posture: SharingPosture = "isolated";

const app = {
  opensPrivateThings: (actor: Parameters<typeof mayOpenPrivateThings>[0]) =>
    mayOpenPrivateThings(actor, { resolveSharingPostureDurable: async () => posture }),
  membershipControlsScope: async () => false,
  managesScope: async () => false,
  isCurrentSharedScopeMember: async () => false,
  artifactGrantPermission: async () => null,
  samePerson: async (a: string, b: string) => a === b,
  isOrgAdmin: async (id: string) => id === "admin-alice@example.com",
};

const bobsCron = {
  id: "c1",
  owner: "bob@example.com",
  createdBy: "bob@example.com",
  ownerScopeId: scopeId("personal", "bob@example.com"),
} as Cron;

const as = (actor: { actorId: string; botActor?: boolean; scopeId?: string; personAuthority?: boolean }) =>
  administersCron(app, bobsCron, actor);

test("admin-alice, an org admin, administers bob's personal cron by id, and carol, who is not, does not", async () => {
  assert.equal(await as({ actorId: "admin-alice@example.com" }), true);
  assert.equal(await as({ actorId: "carol@example.com" }), false);
});

test("a bot turn carrying admin-alice's id does not administer bob's personal cron", async () => {
  assert.equal(await as({ actorId: "admin-alice@example.com", botActor: true }), false);
});

test("admin-alice's capability minted in channel C1 administers a room's cron from there and bob's personal cron only while the channel is Open, neither without her person authority, and the one minted in her own DM administers bob's", async (t) => {
  const roomsCron = { ...bobsCron, ownerScopeId: scopeId("channel", "C2") };
  const alice = { actorId: "admin-alice@example.com", scopeId: "channel:C1", personAuthority: true };
  const without = { ...alice, personAuthority: false };
  assert.equal(await as(alice), false);
  assert.equal(await administersCron(app, roomsCron, alice), true);
  assert.equal(await administersCron(app, roomsCron, without), false);
  assert.equal(await as({ ...alice, scopeId: "personal:admin-alice@example.com" }), true);
  posture = "open";
  t.after(() => (posture = "isolated"));
  assert.equal(await as(alice), true);
  assert.equal(await as(without), false);
  assert.equal(await as({ ...alice, actorId: "carol@example.com" }), false);
});
