import { ACTORS, GROUPS, OFFSETS, REL_KEYS } from "./six-lists-grid.ts";
import type { SixLists } from "./six-lists.ts";

type StepRefs = Record<"ops" | "screens" | "settings" | "ext" | "xops" | "dm", string[]>;
type Step = { id: string; stage: string; who: string; rel?: string; proof: string } & StepRefs;
export type Setting = { id: string; who?: string };
export type Goal = { id: string; needs?: string[]; steps: Step[] };

const PROOFS = new Set(["prod", "guide", "none", "AI の選び次第"]);
const STAGES = new Set(["外部の準備", "配備の設定", "組織の設定", "本人の準備", "物×処理"]);
const ALLOWS = new Set(["可", "条件つき"]);
const OPERATOR = "運用者";
const SETTERS = new Set([OPERATOR, "組織の管理者", "本人", "変えられない"]);

const ids = (rows: unknown, key: string): Set<string> =>
  new Set((rows as Array<Record<string, string>>).map((row) => row[key]!));

const single = (who: string): boolean => GROUPS[ACTORS.get(who)!]!.width === 1;

function permitted(cells: string[], who: string, rel: string): boolean {
  const base = OFFSETS[ACTORS.get(who)!]!;
  if (single(who)) return ALLOWS.has(cells[base]!);
  return ALLOWS.has(cells[base + REL_KEYS.indexOf(rel)]!);
}

export function checkSteps(lists: SixLists, goals: Goal[]): void {
  const known: Record<keyof StepRefs, Set<string>> = {
    ops: new Set(Object.keys(lists.PA)),
    screens: ids(lists.SCREENS, "id"),
    settings: ids(lists.ST, "id"),
    ext: ids(lists.XS, "id"),
    xops: ids(lists.XOR, "id"),
    dm: ids(lists.DMR, "did"),
  };
  const cells = new Map(lists.ROWS.map((row) => [row.id, row.cells]));
  const setter = new Map<string, string | undefined>();
  for (const row of lists.ST) {
    if (row.who !== undefined && !SETTERS.has(row.who)) throw new Error(`${row.id} is set by ${row.who}`);
    setter.set(row.id, row.who);
  }
  const goalIds = new Set(goals.map((goal) => goal.id));
  const seen = new Set<string>();
  for (const goal of goals) {
    for (const need of goal.needs ?? []) {
      if (!goalIds.has(need)) throw new Error(`${goal.id} needs ${need}, which steps.json does not hold`);
    }
    for (const step of goal.steps) {
      if (seen.has(step.id)) throw new Error(`steps.json uses ${step.id} twice`);
      seen.add(step.id);
      if (!PROOFS.has(step.proof)) throw new Error(`${step.id} has proof ${step.proof}`);
      if (!STAGES.has(step.stage)) throw new Error(`${step.id} has stage ${step.stage}`);
      if (!ACTORS.has(step.who)) throw new Error(`${step.id} has who ${step.who}`);
      if (step.rel !== undefined && !REL_KEYS.includes(step.rel)) throw new Error(`${step.id} has rel ${step.rel}`);
      for (const list of Object.keys(known) as Array<keyof StepRefs>) {
        for (const ref of step[list]) {
          if (!known[list].has(ref))
            throw new Error(`${step.id} names ${ref}, which the six lists' ${list} do not hold`);
        }
      }
      if (step.who === OPERATOR) {
        for (const ref of step.settings) {
          if (setter.get(ref) !== OPERATOR)
            throw new Error(`${step.id} is the operator's step but ${ref} is set by ${setter.get(ref)}`);
        }
      }
      if (step.ops.length > 0 && !single(step.who) && step.rel === undefined)
        throw new Error(`${step.id} names ${step.ops[0]} without rel`);
      for (const op of step.ops) {
        const row = cells.get(op);
        if (row === undefined) throw new Error(`${step.id} names ${op}, which has no permission row`);
        if (!permitted(row, step.who, step.rel ?? ""))
          throw new Error(`${step.id} names ${op}, which does not allow ${step.who}`);
      }
    }
  }
}
