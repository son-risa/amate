import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

const { dom, vite, close } = await browserEnv({
  dom: { url: "http://localhost/apps" },
  fetch: () =>
    Promise.resolve(
      Response.json({
        public: false,
        externalSharing: true,
        offers: { org: true, manage: true, email: true, public: true },
        grantees: [
          { scope: "channel:C0123", permission: "read" },
          { scope: "persona:p1", permission: "read" },
        ],
        labels: { "channel:C0123": "#general" },
        contexts: [],
      }),
    ),
});
after(close);
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};

test("a channel row's access menu is announced by the channel's name, not its raw scope id", async () => {
  const { openShare } = await vite.ssrLoadModule("/src/share-dialog.ts");
  await openShare({ type: "deploy", id: "app-1", title: "App", owner: "personal:tester" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const announced = [...document.querySelectorAll(".share-dialog [aria-label]")]
    .map((el) => el.getAttribute("aria-label") ?? "")
    .filter((label) => label.startsWith("Access for"));
  assert.ok(announced.length > 0, "the channel row has an access menu");
  assert.ok(
    announced.every((label) => !label.includes("channel:C0123")),
    JSON.stringify(announced),
  );
  assert.ok(
    announced.some((label) => label.includes("general")),
    JSON.stringify(announced),
  );
});

test("a row shared with an unknown bot is announced as a bot, not as someone's personal space", async () => {
  const { openShare } = await vite.ssrLoadModule("/src/share-dialog.ts");
  await openShare({ type: "deploy", id: "app-1", title: "App", owner: "personal:tester" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const announced = [...document.querySelectorAll(".share-dialog [aria-label]")]
    .map((el) => el.getAttribute("aria-label") ?? "")
    .filter((label) => label.startsWith("Access for"));
  assert.ok(announced.includes("Access for Bot"), JSON.stringify(announced));
  assert.ok(!announced.includes("Access for Personal"), JSON.stringify(announced));
  const shown = [...document.querySelectorAll(".share-dialog .permission-person-label")].map((el) =>
    (el.textContent ?? "").trim(),
  );
  assert.ok(shown.includes("Bot"), JSON.stringify(shown));
  assert.ok(!shown.includes("Personal"), JSON.stringify(shown));
});
