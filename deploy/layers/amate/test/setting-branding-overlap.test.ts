import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../../../src/config.ts";
import type { OrgBranding } from "../../../../src/resolution/config-store.ts";
import { resolveBranding } from "../../../../src/resolution/branding.ts";
import { scopeId } from "../../../../src/types.ts";
import { withTenant } from "../../../../src/tenants/context.ts";
import { TEST_TENANT } from "../../../../test/support/test-tenant-id.ts";

const ORG = scopeId("org", "acme");
const FIELDS = [
  ["accent", "ORG_BRAND_ACCENT"],
  ["mark", "ORG_BRAND_MARK"],
  ["selfLabel", "ORG_BRAND_SELF_LABEL"],
  ["orgName", "ORG_BRAND_ORG_NAME"],
] as const;
type Field = (typeof FIELDS)[number][0];
const VALUE_SETS: { env: Record<Field, string>; stored: Record<Field, string> }[] = [
  {
    env: { accent: "#112233", mark: "E", selfLabel: "envbot", orgName: "Env Org" },
    stored: { accent: "#445566", mark: "S", selfLabel: "storebot", orgName: "Store Org" },
  },
  {
    env: { accent: "#abc", mark: "EV", selfLabel: "e", orgName: "E" },
    stored: { accent: "#12345678", mark: "ST", selfLabel: "stored assistant", orgName: "S" },
  },
];
const SUBSETS = Array.from({ length: 1 << FIELDS.length }, (_, bits) =>
  FIELDS.filter((_, index) => bits & (1 << index)).map(([field]) => field),
);

test("the organization's accent, mark, assistant name and organization name each come from the stored branding when it has that field and from ORG_BRAND_ACCENT, ORG_BRAND_MARK, ORG_BRAND_SELF_LABEL or ORG_BRAND_ORG_NAME when it does not, field by field, for every combination of saved fields and set env values", async () => {
  const actual: Record<string, OrgBranding> = {};
  const expected: Record<string, OrgBranding> = {};
  for (const [set, values] of VALUE_SETS.entries()) {
    for (const envFields of SUBSETS) {
      const env = Object.fromEntries(
        FIELDS.filter(([field]) => envFields.includes(field)).map(([field, name]) => [name, values.env[field]]),
      );
      const brandingDefault = loadConfig(env).brandingDefault;
      for (const storedFields of SUBSETS) {
        const stored = storedFields.length
          ? Object.fromEntries(storedFields.map((field) => [field, values.stored[field]]))
          : null;
        const key = `set ${set} env [${envFields.join(" ")}] stored [${storedFields.join(" ")}]`;
        actual[key] = await withTenant(TEST_TENANT, () =>
          resolveBranding({ getBrandingDurable: async () => stored }, ORG, brandingDefault),
        );
        expected[key] = Object.fromEntries(
          FIELDS.flatMap(([field]) => {
            if (storedFields.includes(field)) return [[field, values.stored[field]]];
            if (envFields.includes(field)) return [[field, values.env[field]]];
            return [];
          }),
        );
      }
    }
  }
  assert.deepEqual(actual, expected);
});
