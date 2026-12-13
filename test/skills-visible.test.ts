import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./support/build-app.ts";
import type { Config } from "../src/config.ts";
import { scopeId, type ScopeId } from "../src/types.ts";
import { testConfig } from "./support/test-config.ts";
import { createSkillStore, type Skill } from "../src/skills/skill-store.ts";
import { testMap, testAdvisoryLock } from "./support/test-database.ts";

function freshApp() {
  const config: Config = testConfig({
    dataDir: mkdtempSync(join(tmpdir(), "ap-skvis-")),
    orgId: "acme",
    seedSkills: false,
  });
  return buildApp(config);
}

async function publish(
  skills: ReturnType<typeof buildApp>["skills"],
  scope: ScopeId,
  name: string,
  description: string,
) {
  const sk = await skills.create({
    scopeId: scope,
    manifest: { name, description, requiredCapabilities: [], body: `# ${name}\n${description}` },
    createdBy: "author",
  });
  await skills.review(sk.id, "reviewer-1", []);
  return skills.publish(sk.id);
}

test("listVisibleSkills returns a principal's personal + org skills with scope labels", async () => {
  const { app, skills } = freshApp();
  await publish(skills, scopeId("personal", "U1"), "make-digest", "assemble a morning digest");
  await publish(skills, scopeId("org", "default-org"), "deploy-bot", "ship the bot to prod");

  const visible = await app.listVisibleSkills("U1", false);
  const byName = new Map(visible.map((r) => [r.skill!.manifest.name, r]));
  assert.equal(byName.get("make-digest")!.skill!.scopeId, scopeId("personal", "U1"));
  assert.equal(byName.get("deploy-bot")!.skill!.scopeId, scopeId("org", "default-org"));
});

test("a personal skill shadows a same-named org skill (most-specific wins, shadow surfaced)", async () => {
  const { app, skills } = freshApp();
  await publish(skills, scopeId("org", "default-org"), "notes", "the org-wide notes skill");
  await publish(skills, scopeId("personal", "U1"), "notes", "U1's own notes skill");

  const visible = await app.listVisibleSkills("U1", false);
  const notes = visible.filter((r) => r.skill!.manifest.name === "notes");
  assert.equal(notes.length, 1, "one winner per name");
  assert.equal(notes[0]!.skill!.scopeId, scopeId("personal", "U1"), "personal wins over org");
  assert.equal(notes[0]!.shadowed.length, 1, "the org skill it shadows is surfaced");
  assert.equal(notes[0]!.shadowed[0]!.scopeId, scopeId("org", "default-org"));
});

test("another principal does not see U1's personal skill (scope boundary)", async () => {
  const { app, skills } = freshApp();
  await publish(skills, scopeId("personal", "U1"), "make-digest", "assemble a morning digest");

  const visible = await app.listVisibleSkills("U2", false);
  assert.ok(!visible.some((r) => r.skill!.manifest.name === "make-digest"));
});

test("an unpublished (draft/reviewed) skill is not visible", async () => {
  const { app, skills } = freshApp();
  const draft = await skills.create({
    scopeId: scopeId("personal", "U1"),
    manifest: { name: "wip", description: "not ready", requiredCapabilities: [], body: "# wip" },
    createdBy: "U1",
  });
  await skills.review(draft.id, "reviewer-1", []);

  const visible = await app.listVisibleSkills("U1", false);
  assert.ok(!visible.some((r) => r.skill!.manifest.name === "wip"));
});

test("visibleFor reads the requested scopes once, not once per skill name", async () => {
  const backing = testMap<Skill>();
  let allReads = 0;
  let selectReads = 0;
  const originalAll = backing.all.bind(backing);
  const originalSelect = backing.select.bind(backing);
  backing.all = () => {
    allReads += 1;
    return originalAll();
  };
  backing.select = (query) => {
    selectReads += 1;
    return originalSelect(query);
  };
  const skills = createSkillStore({ advisoryLock: testAdvisoryLock(), backing });

  const org = scopeId("org", "default-org");
  const personal = scopeId("personal", "U1");
  for (let i = 0; i < 200; i++) {
    const scope = i % 2 === 0 ? org : personal;
    const sk = await skills.create({
      scopeId: scope,
      manifest: { name: `skill-${i}`, description: `skill ${i}`, requiredCapabilities: [], body: `# skill-${i}` },
      createdBy: "author",
    });
    await skills.review(sk.id, "reviewer-1", []);
    await skills.publish(sk.id);
  }
  const shadowing = await skills.create({
    scopeId: personal,
    manifest: { name: "skill-0", description: "personal override", requiredCapabilities: [], body: "# skill-0" },
    createdBy: "U1",
  });
  await skills.review(shadowing.id, "reviewer-1", []);
  await skills.publish(shadowing.id);

  allReads = 0;
  const visible = await skills.visibleFor([personal, org]);

  assert.equal(allReads, 0, "no full skills table read");
  assert.equal(selectReads, 1, "one scoped skills read per visibleFor call");
  assert.equal(visible.length, 200);
  const shadowed = visible.find((r) => r.skill!.manifest.name === "skill-0")!;
  assert.equal(shadowed.skill!.scopeId, personal);
  assert.equal(shadowed.shadowed.length, 1);
  assert.equal(shadowed.shadowed[0]!.scopeId, org);
});

test("a draft skill cannot be published until it is reviewed", async () => {
  const skills = createSkillStore({ advisoryLock: testAdvisoryLock(), backing: testMap() });
  const sk = await skills.create({
    scopeId: scopeId("org", "acme"),
    manifest: { name: "draft-only", description: "d", requiredCapabilities: [], body: "# b" },
    createdBy: "u1",
  });
  await assert.rejects(skills.publish(sk.id), /must be reviewed before it is published/);
  assert.equal((await skills.get(sk.id))?.status, "draft");
});

test("a skill whose required capabilities are not all granted cannot be published, and the error names them", async () => {
  const skills = createSkillStore({ advisoryLock: testAdvisoryLock(), backing: testMap() });
  const sk = await skills.create({
    scopeId: scopeId("org", "acme"),
    manifest: { name: "needs-net", description: "d", requiredCapabilities: ["net", "fs"], body: "# b" },
    createdBy: "u1",
  });
  await skills.review(sk.id, "reviewer", ["fs"]);
  await assert.rejects(skills.publish(sk.id), /ungranted capabilities: net/);
  assert.notEqual((await skills.get(sk.id))?.status, "published");
});

test("a skill whose content changed after it was signed cannot be reviewed", async () => {
  const table = testMap<Skill>();
  const skills = createSkillStore({ advisoryLock: testAdvisoryLock(), backing: table });
  const sk = await skills.create({
    scopeId: scopeId("org", "acme"),
    manifest: { name: "signed", description: "d", requiredCapabilities: [], body: "# b" },
    createdBy: "u1",
  });
  const stored = (await table.get(sk.id))!;
  await table.put(sk.id, { ...stored, manifest: { ...stored.manifest, body: "# changed" } });
  await assert.rejects(skills.review(sk.id, "reviewer", []), /tampered/);
  assert.equal((await skills.get(sk.id))?.status, "draft");
});

test("with a signing key configured, a published skill changed after signing is withheld from use and reported, but stays listed", async () => {
  const table = testMap<Skill>();
  const tampered: string[] = [];
  const skills = createSkillStore({
    advisoryLock: testAdvisoryLock(),
    backing: table,
    signingSecret: "k",
    onTampered: (s) => tampered.push(s.id),
  });
  const org = scopeId("org", "acme");
  const make = async (name: string) => {
    const sk = await skills.create({
      scopeId: org,
      manifest: { name, description: "d", requiredCapabilities: [], body: "# b" },
      createdBy: "u1",
    });
    await skills.review(sk.id, "reviewer", []);
    return skills.publish(sk.id);
  };
  const kept = await make("kept");
  const changed = await make("changed");
  const stored = (await table.get(changed.id))!;
  await table.put(changed.id, { ...stored, manifest: { ...stored.manifest, body: "# rewritten" } });
  const visible = (await skills.visibleFor([org], [])).map((r) => r.skill?.manifest.name);
  assert.deepEqual(visible, ["kept"]);
  assert.equal((await skills.resolve("changed", [org])).skill, null);
  assert.equal((await skills.resolve("kept", [org])).skill?.id, kept.id);
  assert.ok(tampered.includes(changed.id));
  assert.ok(!tampered.includes(kept.id));
  assert.ok(
    (await skills.list()).some((s) => s.id === changed.id),
    "an admin still sees it",
  );
});

test("without a configured signing key the store keeps serving every published skill", async () => {
  const table = testMap<Skill>();
  const skills = createSkillStore({ advisoryLock: testAdvisoryLock(), backing: table });
  const org = scopeId("org", "acme");
  const sk = await skills.create({
    scopeId: org,
    manifest: { name: "dev-only", description: "d", requiredCapabilities: [], body: "# b" },
    createdBy: "u1",
  });
  await skills.review(sk.id, "reviewer", []);
  await skills.publish(sk.id);
  const stored = (await table.get(sk.id))!;
  await table.put(sk.id, { ...stored, signature: "from-another-process" });
  assert.equal((await skills.resolve("dev-only", [org])).skill?.id, sk.id);
});
