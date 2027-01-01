import assert from "node:assert/strict";
import test from "node:test";
import { browserEnv } from "./browser-env.ts";

const note = {
  app: null,
  startedAt: Date.UTC(2026, 10, 23, 18, 2),
  endedAt: Date.UTC(2026, 10, 23, 18, 47),
  live: false,
  lastSeenAt: Date.UTC(2026, 10, 23, 18, 47),
  calendar: "none",
  event: null,
  brief: null,
  briefing: false,
  notes: "",
  transcript: [],
  flags: [],
  writeup: null,
  followUps: [],
  writing: false,
};
const refused = { status: "refused", reason: "The organization does not allow this model." };

test("PRM-2160: a meeting whose write-up was refused or failed says so, with the reason for the person who recorded it, in both languages", async (t) => {
  let shown: object = {};
  const env = await browserEnv({ fetch: async () => Response.json({ ...note, ...shown }) });
  t.after(env.close);
  const { mountMeetingNote } = await env.vite.ssrLoadModule("/src/meeting-note.ts");
  const { refreshLanguage } = await env.vite.ssrLoadModule("/src/i18n.ts");
  const alertOf = async (answer: object) => {
    shown = answer;
    const host = document.createElement("div");
    document.body.append(host);
    mountMeetingNote(host, "Weekly sync", "s1", "m1", false, ...Array(3).fill(() => {}));
    await t.waitFor(() => assert.ok(host.querySelector(".meeting-meta")));
    const words = host.querySelector(".meeting-body [role=alert]")?.textContent?.replace(/\s+/g, " ").trim();
    host.remove();
    return words;
  };
  const own = { canShare: true, writeUpFailure: refused };
  assert.equal(await alertOf(own), `QM couldn't write up this meeting. ${refused.reason}`);
  const failed = { canShare: true, writeUpFailure: { status: "failed", reason: "made-up words of the failure" } };
  assert.equal(
    await alertOf(failed),
    "QM couldn't write up this meeting. I couldn't finish that: something went wrong on my end.",
  );
  assert.equal(
    await alertOf({ canShare: true, writeUpFailure: { ...failed.writeUpFailure, errorCode: "auth" } }),
    "QM couldn't write up this meeting. I couldn't finish that: the model provider refused the model key (made-up words of the failure); whoever owns that key needs to fix its billing or access, or replace it.",
  );
  assert.equal(
    await alertOf({ canShare: false, writeUpFailure: { status: "refused" } }),
    "QM couldn't write up this meeting.",
  );
  assert.equal(await alertOf({ canShare: true, writeUpFailure: null }), undefined);
  const spent = { status: "refused", reason: "made-up words with a link to Settings", setupCard: "model_connect" };
  localStorage.setItem("language", "ja");
  refreshLanguage();
  assert.equal(
    await alertOf(failed),
    "QM はこの会議のまとめを書けませんでした。 最後まで終えられませんでした（こちら側で問題が起きました）。",
  );
  assert.equal(await alertOf(own), `QM はこの会議のまとめを書けませんでした。 ${refused.reason}`);
  assert.equal(
    await alertOf({ canShare: true, writeUpFailure: spent }),
    "QM はこの会議のまとめを書けませんでした。 このワークスペースは、含まれるモデルの予算を使い切りました。",
  );
});
