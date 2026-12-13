import assert from "node:assert/strict";
import test from "node:test";
import { mountPage } from "./fixture.ts";

test("Connector editor lists every catalog provider and switches the guide when another is chosen", async () => {
  const saves: unknown[] = [];
  const admin = await mountPage("/settings/connectors", {
    "/connector-catalog": {
      catalog: [
        {
          provider: "google",
          redirectPath: "google",
          scopes: [],
          setupGuide: { url: "https://g.example", console: "Google", steps: ["G"] },
        },
        {
          provider: "microsoft",
          redirectPath: "microsoft",
          scopes: [],
          setupGuide: { url: "https://m.example", console: "Entra", steps: ["M"] },
        },
      ],
    },
    "/scopes/org:acme": { connectors: [] },
    "PUT /scopes/org:acme/connectors": ({ body }) => (saves.push(body), { ok: true }),
  });
  await admin.settle();
  const doc = admin.document;
  doc.querySelector<HTMLButtonElement>("#add-oauth-app")!.click();
  await admin.settle();
  const select = doc.getElementById("conn-provider") as HTMLSelectElement;
  assert.deepEqual(
    [...select.options].map((o) => o.value),
    ["google", "microsoft"],
  );
  assert.match(doc.getElementById("conn-guide")!.textContent!, /oauth\/google/);
  select.value = "microsoft";
  select.dispatchEvent(new admin.window.Event("change", { bubbles: true }));
  await admin.settle();
  assert.match(doc.getElementById("conn-guide")!.textContent!, /oauth\/microsoft/);
  assert.equal((doc.getElementById("conn-provider") as HTMLSelectElement).value, "microsoft");
  for (const [id, value] of [
    ["conn-client-id", "mid"],
    ["conn-client-secret", "msecret"],
  ] as const) {
    const input = doc.getElementById(id) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new admin.window.Event("input", { bubbles: true }));
  }
  doc.querySelector<HTMLButtonElement>("#conn-save")!.click();
  await admin.settle();
  assert.deepEqual(JSON.parse(JSON.stringify(saves)), [
    { provider: "microsoft", clientId: "mid", clientSecret: "msecret", enabled: true },
  ]);
  admin.close();
});
