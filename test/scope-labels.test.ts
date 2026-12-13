import { test } from "node:test";
import assert from "node:assert/strict";
import { viewerScopeLabels } from "../src/api/routes/directory.ts";

const directoryReads: string[][] = [];

const ctx = (members: Record<string, string>, failing = false) =>
  ({
    app: {},
    capability: undefined,
    deps: {
      directory: {
        getMany: async (ids: readonly string[]) => {
          directoryReads.push([...ids]);
          if (failing) throw new Error("db down");
          return new Map(ids.filter((id) => members[id]).map((id) => [id, { id, displayName: members[id] }]));
        },
      },
    },
  }) as unknown as Parameters<typeof viewerScopeLabels>[0];

const scopes = ["personal:owner-0001", "personal:gone-0003", "personal:oidc:google:1234", "team:eng"];

const ids = {
  "personal:owner-0001": "personal:owner-0001",
  "personal:gone-0003": "personal:gone-0003",
  "personal:oidc:google:1234": "personal:oidc:google:1234",
  "team:eng": "team:eng",
};

test("scope labels stay ids, and names come back only for people the directory knows", async () => {
  assert.deepEqual(await viewerScopeLabels(ctx({ "owner-0001": "Ada Owner" }), undefined, scopes), {
    labels: ids,
    names: { "personal:owner-0001": "Ada Owner" },
  });
});

test("a failed name lookup returns no names, so callers keep showing ids", async () => {
  assert.deepEqual(await viewerScopeLabels(ctx({ "owner-0001": "Ada Owner" }, true), undefined, scopes), {
    labels: ids,
    names: {},
  });
});

test("an email-form id with no name is named by the email itself, and a signed-in user's stored name is used", async () => {
  const withUsers = {
    app: {},
    capability: undefined,
    deps: {
      directory: { getMany: async () => new Map() },
      users: {
        resolve: async (ids: readonly string[]) =>
          new Map(
            ids
              .filter((id) => id === "oidc:google:1234")
              .map((id) => [
                id,
                { id: "u1", principalId: id, aliases: ["kim@acme.com"], kind: "internal", displayName: "Kim Lee" },
              ]),
          ),
      },
    },
  } as unknown as Parameters<typeof viewerScopeLabels>[0];
  const { names } = await viewerScopeLabels(withUsers, undefined, [
    "personal:bo@acme.com",
    "personal:oidc:google:1234",
  ]);
  assert.deepEqual(names, { "personal:bo@acme.com": "bo@acme.com", "personal:oidc:google:1234": "Kim Lee" });
});

test("names for many people come from one directory read", async () => {
  directoryReads.length = 0;
  const people = Array.from({ length: 5 }, (_, i) => `personal:p-000${i}`);
  const { names } = await viewerScopeLabels(ctx({ "p-0001": "Bo" }), undefined, [...people, people[0]!]);
  assert.deepEqual(names, { "personal:p-0001": "Bo" });
  assert.equal(directoryReads.length, 1);
  for (const scope of people) assert.ok(directoryReads[0]!.includes(scope.slice("personal:".length)), scope);
});
