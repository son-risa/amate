import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "../browser-env.ts";

const { vite, close } = await browserEnv();
after(close);

test("a credential grantee known only by remembered name still shows their id beside the name", async () => {
  await vite.ssrLoadModule("/src/admin/settings.ts");
  const { rememberScopeLabels } = await vite.ssrLoadModule("/src/scope-labels.ts");
  const { credentialState, credentialsCard } = await vite.ssrLoadModule("/src/admin/settings-credentials.ts");
  const { render } = await vite.ssrLoadModule("lit");
  rememberScopeLabels({ "personal:u-0001": "personal:u-0001" }, { "personal:u-0001": "山田 花子" });
  credentialState.directory = [];
  credentialState.begin({
    slug: "shared",
    name: "Shared",
    host: "example.com",
    updatedAt: 1,
    grantees: ["personal:u-0001"],
  });
  const root = document.createElement("div");
  render(credentialsCard(), root);
  const chips = [...root.querySelectorAll(".identity-chip")].map((el) => el.textContent ?? "");
  assert.ok(
    chips.some((text) => text.includes("山田 花子") && text.includes("u-0001")),
    JSON.stringify(chips),
  );
});

test("a directory entry with a blank display name falls back to the remembered name", async () => {
  const { rememberScopeLabels } = await vite.ssrLoadModule("/src/scope-labels.ts");
  const { credentialState, credentialsCard } = await vite.ssrLoadModule("/src/admin/settings-credentials.ts");
  const { render } = await vite.ssrLoadModule("lit");
  rememberScopeLabels({ "personal:u-0002": "personal:u-0002" }, { "personal:u-0002": "佐藤 次郎" });
  credentialState.directory = [{ principalId: "u-0002", displayName: "" }];
  credentialState.begin({
    slug: "shared",
    name: "Shared",
    host: "example.com",
    updatedAt: 1,
    grantees: ["personal:u-0002"],
  });
  const root = document.createElement("div");
  render(credentialsCard(), root);
  const chips = [...root.querySelectorAll(".identity-chip")].map((el) => el.textContent ?? "");
  assert.ok(
    chips.some((text) => text.includes("佐藤 次郎") && text.includes("u-0002")),
    JSON.stringify(chips),
  );
});
