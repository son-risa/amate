import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

let grantees: Array<{ scope: string; permission: string }> = [];
const { dom, vite, close } = await browserEnv({
  dom: { url: "http://localhost/apps" },
  fetch: (input, init) => {
    const url = String(input);
    if (url.includes("/api/directory/resolve")) return Promise.resolve(Response.json({ matches: [] }));
    if (init?.method === "POST") {
      grantees = [{ scope: "personal:kim@acme.com", permission: "read" }];
      return Promise.resolve(
        Response.json({
          grantees,
          labels: { "personal:kim@acme.com": "personal:kim@acme.com" },
          names: { "personal:kim@acme.com": "Kim Lee" },
          target: { scope: "personal:kim@acme.com" },
        }),
      );
    }
    return Promise.resolve(
      Response.json({
        public: false,
        externalSharing: true,
        offers: { org: true, manage: true, email: true, public: true },
        grantees,
        contexts: [],
      }),
    );
  },
});
after(close);
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};

const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

test("a known person added by email shows under the name the server returns, not the typed address", async () => {
  const { openShare } = await vite.ssrLoadModule("/src/share-dialog.ts");
  await openShare({ type: "deploy", id: "app-1", title: "App", owner: "personal:tester" });
  await settle();
  const input = document.querySelector<HTMLInputElement>("#app-people-query")!;
  input.value = "kim@acme.com";
  input.dispatchEvent(new window.Event("input"));
  await settle(250);
  const offer = [...document.querySelectorAll<HTMLButtonElement>(".project-member-result")].find((b) =>
    (b.textContent ?? "").includes("kim@acme.com"),
  );
  assert.ok(offer, "the dialog offers to add the typed address");
  offer.click();
  await settle();
  const add = [...document.querySelectorAll<HTMLButtonElement>(".share-dialog .btn.primary")].find(
    (b) => (b.textContent ?? "").trim() === "Add",
  );
  assert.ok(add, "the dialog shows an Add button");
  add.click();
  await settle(10);
  const rows = [...document.querySelectorAll(".share-dialog .permission-person-label")].map((el) =>
    (el.textContent ?? "").replace(el.querySelector("small")?.textContent ?? "", "").trim(),
  );
  assert.ok(rows.includes("Kim Lee"), JSON.stringify(rows));
  assert.ok(!rows.includes("kim@acme.com"), JSON.stringify(rows));
});
