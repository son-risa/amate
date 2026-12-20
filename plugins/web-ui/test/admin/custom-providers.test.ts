import assert from "node:assert/strict";
import test from "node:test";
import { mountPage, type Route } from "./fixture.ts";

type Page = Awaited<ReturnType<typeof mountPage>>;
const HINT = "Leave empty to fetch the Gemini models from the endpoint.";

async function providersPage(providers: object[] = []) {
  const saves: unknown[] = [];
  const record: Route = ({ path, body }) => (saves.push([decodeURIComponent(path), body]), { ok: true });
  const admin = await mountPage("/settings/models", {
    "/scopes/org:acme": { baseModelOptions: [], webuiModels: [] },
    "/custom-providers": { providers },
    "PUT /custom-providers/local": record,
    "PUT /custom-providers/gemini": record,
    "PUT /custom-providers/swap": record,
  });
  await admin.settle();
  return { admin, saves };
}
const field = (admin: Page, id: string) => admin.document.getElementById(id) as HTMLInputElement;
const enter = (admin: Page, id: string, value: string) => {
  const input = field(admin, id);
  input.value = value;
  input.dispatchEvent(new admin.window.Event("input", { bubbles: true }));
};
const check = (admin: Page, id: string, checked: boolean) => {
  const input = field(admin, id);
  input.checked = checked;
  input.dispatchEvent(new admin.window.Event("change", { bubbles: true }));
};
const hinted = (admin: Page) => admin.document.querySelector(".custom-provider-models")!.textContent!.includes(HINT);
const status = (admin: Page) => admin.document.getElementById("st-custom-provider")!.textContent!.trim();
const save = async (admin: Page) => {
  admin.document.getElementById("custom-provider-save")!.click();
  await admin.settle();
};
const edit = async (admin: Page, row: number) => {
  const buttons = [
    ...admin.document.querySelectorAll<HTMLButtonElement>("#custom-providers .settings-row-action button"),
  ];
  buttons.filter((b) => b.textContent!.trim() === "Edit")[row]!.click();
  await admin.settle();
};
const draft = async (admin: Page, values: Record<string, string>) => {
  admin.document.getElementById("add-custom-provider")!.click();
  await admin.settle();
  for (const [id, value] of Object.entries(values)) enter(admin, `custom-provider-${id}`, value);
  await admin.settle();
};

test("a google provider saves with no models and says the endpoint's models are fetched", async () => {
  const gemini = {
    id: "gemini",
    name: "Gemini",
    protocol: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: [],
  };
  const { admin, saves } = await providersPage([{ ...gemini, hasKey: true }]);

  await draft(admin, { id: "local", name: "Local", url: "http://localhost:8000/v1" });
  assert.equal(hinted(admin), false);
  await save(admin);
  assert.deepEqual(saves, []);
  assert.equal(status(admin), "Provider id, name, base URL, and at least one model are required.");
  admin.document.getElementById("custom-provider-cancel")!.click();
  await admin.settle();

  await draft(admin, { id: "gemini", name: "Gemini", protocol: "google", url: gemini.baseUrl });
  assert.equal(hinted(admin), false);
  await save(admin);
  assert.deepEqual(saves, []);
  assert.match(status(admin), /at least one model/);

  enter(admin, "custom-provider-key", "AIza-test");
  await admin.settle();
  assert.equal(hinted(admin), true);
  enter(admin, "custom-provider-key", "");
  await admin.settle();
  assert.equal(hinted(admin), false);
  admin.document.getElementById("custom-provider-cancel")!.click();
  await admin.settle();

  await edit(admin, 0);
  assert.equal(hinted(admin), true);
  await save(admin);
  assert.deepEqual(JSON.parse(JSON.stringify(saves)), [
    ["/custom-providers/gemini", { name: "Gemini", protocol: "google", baseUrl: gemini.baseUrl, models: [] }],
  ]);
  admin.close();
});

test("switching the protocol or the key check redraws whether google models are fetched", async () => {
  const { admin, saves } = await providersPage([
    { id: "swap", name: "Swap", protocol: "openai", baseUrl: "https://gw.example.com/v1", models: [], hasKey: true },
  ]);
  await edit(admin, 0);
  assert.equal(hinted(admin), false);
  enter(admin, "custom-provider-protocol", "google");
  await admin.settle();
  assert.equal(hinted(admin), true);

  check(admin, "custom-provider-validate", false);
  await admin.settle();
  assert.equal(hinted(admin), false);
  await save(admin);
  assert.deepEqual(saves, []);
  assert.equal(status(admin), "Provider id, name, base URL, and at least one model are required.");

  check(admin, "custom-provider-validate", true);
  await admin.settle();
  assert.equal(hinted(admin), true);
  enter(admin, "custom-provider-name", "");
  await save(admin);
  assert.deepEqual(saves, []);
  assert.equal(status(admin), "Provider id, name, and base URL are required.");
  admin.close();
});

test("each custom provider row says whether its key is set in Japanese", async () => {
  const admin = await mountPage(
    "/settings/models",
    {
      "/scopes/org:acme": { baseModelOptions: [], webuiModels: [] },
      "/custom-providers": {
        providers: [
          { id: "keyed", name: "Keyed", baseUrl: "https://a.example", protocol: "openai", models: [], hasKey: true },
          { id: "open", name: "Open", baseUrl: "https://b.example", protocol: "openai", models: [], hasKey: false },
        ],
      },
    },
    { setup: (window) => window.localStorage.setItem("language", "ja") },
  );
  await admin.settle();
  const keys = [...admin.document.querySelectorAll("#custom-providers .settings-row-note")].map((note) =>
    note.textContent!.trim().split(" · ").at(-1),
  );
  assert.deepEqual(keys, ["設定済み（書き込み専用）", "なし"]);
  admin.close();
});
