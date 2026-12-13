import { test } from "node:test";
import assert from "node:assert/strict";
import { brandText, resolveBranding, sanitizeBranding } from "../src/resolution/branding.ts";
import { scopeId } from "../src/types.ts";
import { withTenant } from "../src/tenants/context.ts";
import { TEST_TENANT } from "./support/test-tenant.ts";

const ORG = scopeId("org", "acme");

test("sanitizeBranding strips template braces and control characters from every field", () => {
  assert.deepEqual(sanitizeBranding({ selfLabel: "{{straylight}}", orgName: "Acme {{Corp}}" }), {
    selfLabel: "straylight",
    orgName: "Acme Corp",
  });
  assert.deepEqual(sanitizeBranding({ selfLabel: "a<b>\u0000c", mark: '"{Q}"' }), { selfLabel: "abc", mark: "Q" });
  assert.equal(sanitizeBranding({ selfLabel: "x".repeat(80) })?.selfLabel?.length, 40);
  assert.equal(sanitizeBranding({ selfLabel: "x".repeat(39) + "💚💚" })?.selfLabel, "x".repeat(39) + "💚");
  assert.doesNotMatch(
    sanitizeBranding({ selfLabel: "💚".repeat(50) })?.selfLabel ?? "",
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/,
  );
  assert.deepEqual(sanitizeBranding({ accent: "#6366f1" }), { accent: "#6366f1" });
  assert.equal(sanitizeBranding({ accent: "#abcde" }), undefined);
  assert.equal(sanitizeBranding({ accent: "#aabbccddee" }), undefined);
  assert.equal(sanitizeBranding({}), undefined);
  assert.equal(sanitizeBranding({ selfLabel: "  ", orgName: "{{}}" }), undefined);
});

test("sanitizeBranding accepts only https mark image urls that cannot break out of a CSS declaration", () => {
  assert.deepEqual(sanitizeBranding({ markUrl: "https://cdn.example.com/icon.png" }), {
    markUrl: "https://cdn.example.com/icon.png",
  });
  assert.equal(sanitizeBranding({ markUrl: "http://cdn.example.com/icon.png" }), undefined);
  assert.equal(sanitizeBranding({ markUrl: "javascript:alert(1)" }), undefined);
  assert.equal(sanitizeBranding({ markUrl: 'https://a/");background:url("evil' }), undefined);
  assert.equal(sanitizeBranding({ markUrl: "https://a/x;color:red" }), undefined);
  assert.equal(sanitizeBranding({ markUrl: "https://a/</style><script>alert(1)</script>" }), undefined);
  assert.equal(sanitizeBranding({ markUrl: "https://a/ b" }), undefined);
  assert.equal(sanitizeBranding({ markUrl: `https://a/${"x".repeat(500)}` }), undefined);
});

test("resolveBranding prefers the store per field and fills the rest from the default", () =>
  withTenant(TEST_TENANT, async () => {
    const config = { getBrandingDurable: async () => ({ selfLabel: "storebot" }) };
    assert.deepEqual(await resolveBranding(config, ORG, { selfLabel: "envbot", orgName: "Env Org" }), {
      selfLabel: "storebot",
      orgName: "Env Org",
    });
    assert.deepEqual(await resolveBranding(undefined, ORG, { selfLabel: "envbot" }), { selfLabel: "envbot" });
    assert.deepEqual(await resolveBranding({ getBrandingDurable: async () => null }, ORG), {});
  }));

test("resolveBranding degrades to the default identity when the durable read fails", () =>
  withTenant(TEST_TENANT, async () => {
    const config = {
      getBrandingDurable: async (): Promise<never> => {
        throw new Error("postgres hiccup");
      },
    };
    assert.deepEqual(await resolveBranding(config, ORG, { selfLabel: "envbot" }), { selfLabel: "envbot" });
    assert.deepEqual(await resolveBranding(config, ORG), {});
  }));

test("resolveBranding sanitizes stored values that predate write-side sanitization", async () => {
  const config = { getBrandingDurable: async () => ({ selfLabel: "{{legacy}}", orgName: "Acme <{Corp}>" }) };
  assert.deepEqual(await resolveBranding(config, ORG), { selfLabel: "legacy", orgName: "Acme Corp" });
});

test("brandText names the organization's selfLabel where QM stands alone, and only for the tenant that resolved it", async () => {
  const text = "Open in QM. QM's QMS export and the qm CLI keep their names.";
  const labelled = (selfLabel: string | null) => ({
    getBrandingDurable: async () => (selfLabel ? { selfLabel } : null),
  });
  await withTenant(TEST_TENANT, async () => {
    await resolveBranding(labelled("AMATE"), ORG);
    assert.equal(brandText(text), "Open in AMATE. AMATE's QMS export and the qm CLI keep their names.");
    await resolveBranding(labelled("$&-$1 bot"), ORG);
    assert.equal(brandText("Ask QM"), "Ask $&-$1 bot");
    await resolveBranding(labelled("QM Pro"), ORG);
    assert.equal(brandText("Ask QM, then thank QM Pro."), "Ask QM Pro, then thank QM Pro.");
    assert.equal(brandText(brandText("Ask QM")), "Ask QM Pro");
  });
  await withTenant("00000000-0000-4000-8000-0000000000aa", async () => {
    assert.equal(brandText(text), text);
  });
  await withTenant(TEST_TENANT, async () => {
    await resolveBranding(undefined, ORG, { selfLabel: "envbot" });
    assert.equal(brandText("Ask QM"), "Ask envbot");
    await resolveBranding(labelled(null), ORG);
    assert.equal(brandText(text), text);
  });
});
