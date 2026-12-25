import test from "node:test";
import assert from "node:assert/strict";
import { administersCron } from "../../../../src/api/cron-administration.ts";
import type { Cron } from "../../../../src/triggers/types.ts";
import { scopeId } from "../../../../src/types.ts";

const app = {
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

test("admin-alice's capability minted in channel C1 without her person authority does not administer bob's personal cron, and the same capability carrying it does", async () => {
  assert.equal(await as({ actorId: "admin-alice@example.com", scopeId: "channel:C1" }), false);
  assert.equal(await as({ actorId: "admin-alice@example.com", scopeId: "channel:C1", personAuthority: true }), true);
  assert.equal(await as({ actorId: "carol@example.com", scopeId: "channel:C1", personAuthority: true }), false);
});
