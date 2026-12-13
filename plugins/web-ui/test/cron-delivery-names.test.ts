import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

const { vite, close } = await browserEnv();
after(close);

test("the cron delivery list names each person it knows and shows the raw id for the rest", async () => {
  const { render } = await vite.ssrLoadModule("lit");
  const { rememberScopeLabels } = await vite.ssrLoadModule("/src/scope-labels.ts");
  const { cronDeliveryList } = await vite.ssrLoadModule("/src/cron-delivery.ts");
  rememberScopeLabels(
    { "personal:oidc:google:1234": "personal:oidc:google:1234" },
    { "personal:oidc:google:1234": "Kim Lee", "personal:owner-0001": "山田 花子" },
  );
  const host = document.createElement("div");
  document.body.append(host);
  render(
    cronDeliveryList(
      {
        id: "c-1",
        owner: "owner-0001",
        ownerScopeId: "personal:owner-0001",
        enabled: true,
        copies: [{ id: "c-2", owner: "jean-luc@acme.com", status: "on", deliversTo: "web" }],
      },
      false,
      [
        { scope: "personal:oidc:google:1234", permission: "read" },
        { scope: "personal:oidc:google:9999", permission: "read" },
      ],
      () => {},
    ),
    host,
  );
  const text = host.textContent ?? "";
  for (const shown of ["山田 花子", "jean-luc@acme.com", "Kim Lee", "oidc:google:9999"])
    assert.match(text, new RegExp(shown));
  assert.doesNotMatch(text, /Jean Luc|Owner 0001|Unknown person/);
});

test("the cron delivery list names an organization share and shows the raw id for a bot or team share", async () => {
  const { render } = await vite.ssrLoadModule("lit");
  const { cronDeliveryList } = await vite.ssrLoadModule("/src/cron-delivery.ts");
  const { appState } = await vite.ssrLoadModule("/src/shell-state.ts");
  appState.me = { ...appState.me, companyName: "Acme" };
  const host = document.createElement("div");
  document.body.append(host);
  render(
    cronDeliveryList(
      { id: "c-3", owner: "owner-0001", ownerScopeId: "personal:owner-0001", enabled: true, copies: [] },
      true,
      [
        { scope: "org:default", permission: "read" },
        { scope: "persona:p1", permission: "read" },
        { scope: "team:t1", permission: "read" },
      ],
      () => {},
    ),
    host,
  );
  const who = [...host.querySelectorAll(".cron-delivery-who")].map((el) => el.textContent?.trim() ?? "");
  assert.ok(
    who.some((text) => text.includes("Acme")),
    who.join(" | "),
  );
  assert.ok(
    who.some((text) => text.includes("persona:p1")),
    who.join(" | "),
  );
  assert.ok(
    who.some((text) => text.includes("team:t1")),
    who.join(" | "),
  );
  assert.doesNotMatch(host.textContent ?? "", /Personal/);
});
