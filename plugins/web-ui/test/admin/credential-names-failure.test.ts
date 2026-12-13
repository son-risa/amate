import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "../browser-env.ts";

const { vite, close } = await browserEnv({
  fetch: (input) =>
    String(input).startsWith("/api/scope-labels")
      ? Promise.resolve(Response.json({ error: "internal", message: "names down" }, { status: 500 }))
      : Promise.resolve(Response.json({})),
});
after(close);

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("a names failure on the credentials page shows on its own line and leaves the save message alone", async () => {
  await vite.ssrLoadModule("/src/admin/settings.ts");
  const { credentialState, credentialsCard, loadCredentials } = await vite.ssrLoadModule(
    "/src/admin/settings-credentials.ts",
  );
  const { render } = await vite.ssrLoadModule("lit");
  Object.assign(credentialState, { message: "Could not save credential.", tone: "err" });
  await loadCredentials({
    orgScope: "org:acme",
    fullAdmin: false,
    current: () => true,
    api: async () => ({
      ok: true,
      status: 200,
      data: {
        serviceCredentials: [
          { slug: "shared", name: "Shared", host: "example.com", updatedAt: 1, grantees: ["personal:u-0601"] },
        ],
      },
    }),
  });
  await settle();
  const root = document.createElement("div");
  render(credentialsCard(), root);
  const alert = root.querySelector("[role=alert]")?.textContent?.trim();
  assert.equal(alert, "names down");
  assert.equal(root.querySelector("#st-service-credentials")?.textContent?.trim(), "Could not save credential.");
});
