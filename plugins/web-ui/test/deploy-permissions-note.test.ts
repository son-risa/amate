import assert from "node:assert/strict";
import test, { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

let grantees: Array<{ scope: string; permission: string }> = [];
let isPublic = false;
const { dom, vite, close } = await browserEnv({
  dom: { url: "http://localhost/apps" },
  fetch: () =>
    Promise.resolve(
      Response.json({
        public: isPublic,
        externalSharing: true,
        offers: { org: true, manage: true, email: true, public: true },
        grantees,
      }),
    ),
});
after(close);
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
dom.window.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function notesFor(language: string, type: "deploy" | "cron" | "skill" | "file"): Promise<string[]> {
  dom.window.localStorage.setItem("language", language);
  for (const dialog of document.querySelectorAll("dialog")) dialog.remove();
  vite.moduleGraph.invalidateAll();
  const { openShare } = await vite.ssrLoadModule("/src/share-dialog.ts");
  await openShare({ type, id: "item-1", title: "Item", owner: "personal:tester" });
  await settle();
  return [...document.querySelectorAll(".share-dialog .permission-note")].map((note) =>
    (note.textContent ?? "").replace(/\s+/g, " ").trim(),
  );
}

for (const [language, sentence] of [
  [
    "en",
    "Sharing guards the running app: its page, its settings and its git. Source left in the workspace of the channel or project where it was built stays readable by the AI of everyone there.",
  ],
  [
    "ja",
    "共有が守るのは、動いているアプリ（画面・設定・git）です。アプリを作ったチャンネルやプロジェクトの作業場に残したソースは、そこにいる全員の AI が読めます。",
  ],
] as const) {
  test(`sharing an app says, in ${language}, that sharing does not guard the source in the workspace`, async () => {
    const notes = await notesFor(language, "deploy");
    assert.ok(notes.includes(sentence), JSON.stringify(notes));
  });

  test(`sharing anything other than an app leaves the source note out, in ${language}`, async () => {
    for (const type of ["cron", "skill", "file"] as const) {
      const notes = await notesFor(language, type);
      assert.ok(!notes.includes(sentence), `${type}: ${JSON.stringify(notes)}`);
      assert.ok(document.querySelector(".share-dialog"), `${type}: the dialog opened`);
    }
  });
}

async function generalAccessFor(
  language: string,
  translate: (ja: Record<string, string>) => void = () => {},
): Promise<{ label: string; note: string; t: (key: string) => string }> {
  dom.window.localStorage.setItem("language", language);
  for (const dialog of document.querySelectorAll("dialog")) dialog.remove();
  vite.moduleGraph.invalidateAll();
  translate((await vite.ssrLoadModule("/src/i18n-ja.ts")).ja);
  const { openShare } = await vite.ssrLoadModule("/src/share-dialog.ts");
  const { t } = await vite.ssrLoadModule("/src/i18n.ts");
  await openShare({ type: "deploy", id: "item-1", title: "Item", owner: "personal:tester" });
  await settle();
  const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const general = document.querySelector(".share-dialog .general-access-control")?.closest(".permission-row");
  return {
    label: text(general?.querySelector(".general-access-menu .menu-option.active")),
    note: text(general?.querySelector("small")),
    t,
  };
}

for (const [language, label, note] of [
  ["en", "Your organization", "Anyone signed in to your organization can open"],
  ["ja", "あなたの組織", "あなたの組織 にログインしている人なら誰でも開けます"],
] as const) {
  test(`sharing with an unnamed organization, in ${language}, titles it and names it in the note through the chassis helpers core also calls`, async () => {
    grantees = [{ scope: "org", permission: "read" }];
    try {
      const shown = await generalAccessFor(language);
      assert.deepEqual([shown.label, shown.note], [label, note]);
      const { orgAccessNote, orgDisplayName } = await import("../../chassis/src/app-access.ts");
      assert.deepEqual(
        [shown.label, shown.note],
        [orgDisplayName(undefined, shown.t), orgAccessNote(undefined, shown.t)],
      );
    } finally {
      grantees = [];
    }
  });
}

for (const [language, note] of [
  ["en", "Anyone on the internet with the link can open. No sign-in required"],
  ["ja", "リンクを知っていれば誰でも開けます。ログインは要りません"],
] as const) {
  test(`sharing publicly, in ${language}, opens the note with the chassis public note core also shows`, async () => {
    isPublic = true;
    try {
      const shown = await generalAccessFor(language);
      assert.equal(shown.note, note);
      const { publicAccessNote } = await import("../../chassis/src/app-access.ts");
      assert.ok(
        shown.note.startsWith(publicAccessNote(shown.t)),
        JSON.stringify([shown.note, publicAccessNote(shown.t)]),
      );
    } finally {
      isPublic = false;
    }
  });
}

test("the public note follows the chassis public note when its translation changes", async () => {
  isPublic = true;
  try {
    const shown = await generalAccessFor("ja", (ja) => {
      ja["Anyone on the internet with the link can open"] = "URL を知る人は誰でも開けます";
    });
    assert.equal(shown.note, "URL を知る人は誰でも開けます。ログインは要りません");
  } finally {
    isPublic = false;
  }
});
