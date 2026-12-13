import { test } from "node:test";
import assert from "node:assert/strict";
import { createSurfaceToolDeps, type SurfaceToolsContext } from "../src/surfaces/surface-tools.ts";
import { turnPostKeys } from "../src/core/orchestrator/turn-helpers.ts";
import { createMemoryBlobTransferStore } from "../src/persistence/blob-transfer.ts";
import { scopeId, type Destination } from "../src/types.ts";
import { testSurfaces } from "./support/single-process.ts";

function tools(defaultDestination: Destination) {
  const enqueued: { destination: Destination; text: string }[] = [];
  const deps = createSurfaceToolDeps({
    deps: {
      surfaces: testSurfaces(),
      deliveries: {
        async enqueue(input: { destination: Destination; text: string }) {
          enqueued.push({ destination: input.destination, text: input.text });
          return { id: `d${enqueued.length}` };
        },
        async posted() {
          return null;
        },
      },
    },
    input: { surfaceTools: true },
    actor: { id: "U1" },
    conversation: { kind: "channel" },
    session: { id: "S1" },
    scopeId: scopeId("personal", "U1"),
    defaultDestination,
    strictReadOnly: false,
    provision: async () => {
      throw new Error("no sandbox");
    },
    blobTransfer: createMemoryBlobTransferStore(),
    postProvenance() {
      return {};
    },
    postKeys: turnPostKeys("run-react-edit-delete"),
    spine: { surfaceOutboundCount: 0, crossConversationPosts: 0 },
  } as unknown as SurfaceToolsContext)!;
  return { deps, enqueued };
}

const thread: Destination = { type: "slack", target: "C1:1700.1" };

test("react enqueues an empty delivery to the conversation that carries the message and emoji", async () => {
  const { deps, enqueued } = tools(thread);
  const r = await deps.react({ ts: "1700.2", emoji: "eyes" });
  assert.equal(r.ok, true);
  assert.deepEqual(enqueued, [
    { destination: { type: "slack", target: "C1:1700.1", react: { messageTs: "1700.2", emoji: "eyes" } }, text: "" },
  ]);
});

test("react in a conversation with a person is refused without enqueueing", async () => {
  const { deps, enqueued } = tools({ type: "principal", target: "U1" });
  const r = await deps.react({ ts: "1700.2", emoji: "eyes" });
  assert.deepEqual(r, {
    ok: false,
    message: "I can only react to a message in a channel, group DM, or this conversation.",
  });
  assert.equal(enqueued.length, 0);
});

test("edit enqueues the new text to the conversation with the message to replace as edit", async () => {
  const { deps, enqueued } = tools(thread);
  const r = await deps.edit({ ref: "1700.2", text: "fixed" });
  assert.equal(r.ok, true);
  assert.deepEqual(enqueued, [
    { destination: { type: "slack", target: "C1:1700.1", edit: { messageTs: "1700.2" } }, text: "fixed" },
  ]);
});

test("delete enqueues an empty delivery to the conversation that names the message to remove", async () => {
  const { deps, enqueued } = tools(thread);
  const r = await deps.delete({ ref: "1700.2" });
  assert.equal(r.ok, true);
  assert.deepEqual(enqueued, [
    { destination: { type: "slack", target: "C1:1700.1", delete: { messageTs: "1700.2" } }, text: "" },
  ]);
});
