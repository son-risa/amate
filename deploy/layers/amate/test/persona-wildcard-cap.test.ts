import test from "node:test";
import assert from "node:assert/strict";
import type { DecisionBackend, DecisionQuestion, DecisionRule } from "../../../../src/decisions/decisions.ts";
import { createDecisionHooks } from "../../../../src/decisions/hooks.ts";
import { testTenant as tenant } from "../../../../test/support/test-tenant.ts";

const rule: DecisionRule = {
  id: "p-route",
  hook: "turn_start",
  question: "Which persona should answer?",
  options: {
    keep: { description: "stay", action: "keep" },
    any: { description: "any", action: "use_persona", persona: "*" },
  },
  model: { provider: "gw", model: "example/decision-model" },
  mode: "enforce",
  onError: "keep",
};

const personasOf = (count: number, description: (i: number) => string = () => "d".repeat(10)) =>
  Array.from({ length: count }, (_, i) => ({ id: `x${i}`, name: `P${i}`, description: description(i) }));

async function decideWith(personas: ReturnType<typeof personasOf>) {
  const sent: Record<string, DecisionQuestion>[] = [];
  const backend: DecisionBackend = {
    async choose({ questions }) {
      sent.push(questions);
      return Object.fromEntries(Object.keys(questions).map((k) => [k, { keep: 1 }]));
    },
  };
  const rows: { status?: string; detail?: string }[] = [];
  const audit = { record: (_tenant: unknown, row: { status?: string; detail?: string }) => rows.push(row) } as never;
  const decide = createDecisionHooks({ rules: async () => [rule] } as never, backend, audit, async () => personas);
  const [result] = await decide("turn_start", "hi", { tenant, actorId: "u1", scopeLabel: "personal:u1" });
  return { result, options: Object.values(sent[0]?.["p-route"]?.options ?? {}), sent, rows };
}

test("with 8 personas behind a wildcard option beside one fixed option, the turn_start classifier is not asked, the rule falls to its onError option, and the error names the 8 granted personas and the limit of 8", async () => {
  const { result, sent, rows } = await decideWith(personasOf(8));
  assert.equal(sent.length, 0);
  assert.equal(result?.option, "keep");
  assert.equal(result?.error, "p-route: 8 granted personas exceed the limit of 8 options this rule can send");
  assert.equal(rows[0]?.status, "error");
});

test("with 7 personas behind a wildcard option beside one fixed option, every persona is an option the classifier is sent, a 900-character description is sent as its first 500 characters, and the audit row counts 1 description clipped", async () => {
  const personas = personasOf(7, (i) => "d".repeat(i === 0 ? 900 : 10));
  const { options, rows } = await decideWith(personas);
  assert.deepEqual(options, [
    "stay",
    `P0: ${"d".repeat(900)}`.slice(0, 500),
    ...personas.slice(1).map((p) => `${p.name}: ${p.description}`),
  ]);
  assert.deepEqual(JSON.parse(rows[0]?.detail ?? "{}").personasCut, { clipped: 1 });
});

test("a description whose 500th character is the first half of an emoji is sent without that half", async () => {
  const { options } = await decideWith(personasOf(2, (i) => (i === 0 ? `${"a".repeat(495)}😀tail` : "")));
  assert.equal(options[1], `P0: ${"a".repeat(495)}`);
  assert.ok(options[1]!.isWellFormed());
});
