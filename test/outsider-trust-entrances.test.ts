import "./support/auto-fake-sprites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeId } from "../src/types.ts";
import { signedServer } from "./support/signed-server.ts";
import { testTenant } from "./support/test-tenant.ts";

const { built, signed } = signedServer("outsider-trust");
const org = scopeId("org", "default-org");
const outsider = (id: string) => ({ externalId: id, isExternalGuest: true, outsiderKey: `T2:${id}` });
const trust = (person: string, room: string) =>
  built.slackCore.trustOutsiders(testTenant, { externalId: person }, `channel:${room}`, ["T2:G9"]);
const ask = async (room: string, ...outsiders: object[]) => {
  const res = await signed(null, "POST", "/v1/turns", {
    surface: "slack",
    actor: { externalId: "U1" },
    conversation: {
      kind: "channel",
      channelRef: room,
      threadRef: `slack:${room}:1`,
      audience: [{ externalId: "U1" }, ...outsiders],
    },
    text: "hello",
  });
  return res.json.status;
};

test("PRM-2150: a Slack room with outsiders is answered only for the ones an admin trusted there", async () => {
  assert.equal(await ask("C1"), "ok");
  assert.equal(await ask("C1", outsider("G9")), "refused");
  await assert.rejects(trust("U1", "C1"), /owner or admin/);
  assert.equal(await ask("C1", outsider("G9")), "refused");

  await trust("admin-alice", "C1");
  assert.equal(await ask("C1", outsider("G9")), "ok");
  assert.equal(await ask("C2", outsider("G9")), "refused");
  assert.equal(await ask("C1", outsider("G9"), outsider("G8")), "refused");

  await built.config.setExternalSlackParticipants(org, false);
  await assert.rejects(trust("admin-alice", "C2"), /turned off/);
  assert.equal(await ask("C2", outsider("G9")), "refused");
});
