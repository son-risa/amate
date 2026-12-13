export type Group = { name: string; width: number; legend: string; note: string; actors: string[] };
export const GROUPS: ReadonlyArray<Group> = [
  {
    name: "運用者",
    width: 1,
    legend: "who-o",
    note: "配備の運用者（DB の持ち主でつなぐ人）が運用の道具（CLI）から操作するときの権限です。物との関係を持たないので 1 列です。組織の物と運用の道具の行だけ値を決め、ほかは「該当しない」です。",
    actors: ["運用者"],
  },
  {
    name: "人",
    width: 5,
    legend: "who-h",
    note: "人が画面や API から操作するときの権限です。",
    actors: ["人", "管理者"],
  },
  {
    name: "AI（頼まれた回）",
    width: 5,
    legend: "who-ar",
    note: "人に頼まれて AI が操作するときの権限です。",
    actors: ["AI（頼まれた回）"],
  },
  {
    name: "AI（自分で動く回）",
    width: 5,
    legend: "who-as",
    note: "見回りや予定など、人の頼み無しに AI が操作するときの権限です。",
    actors: ["AI（自分で動く回）"],
  },
  {
    name: "仕組み",
    width: 1,
    legend: "who-s",
    note: "内部のきっかけで本体が操作するときの権限です。物との関係では分けず 1 列です。",
    actors: ["仕組み"],
  },
];
export const RELS = [
  ["作", "その物を作った人"],
  ["持", "その物の持ち主"],
  ["メ", "その物（プロジェクト・チャンネルなど）のメンバー"],
  ["管", "組織の管理者"],
  ["無", "その物と関係の無い人"],
] as const;
export const REL_KEYS: readonly string[] = RELS.map(([rel]) => rel);
export const OFFSETS = GROUPS.map((_, i) => GROUPS.slice(0, i).reduce((sum, group) => sum + group.width, 0));
export const ACTORS = new Map(GROUPS.flatMap((group, i) => group.actors.map((actor) => [actor, i] as const)));
const HUMAN = GROUPS.findIndex((group) => group.name === "人");
export const CELLS = GROUPS.reduce((sum, group) => sum + group.width, 0);
export const PERM = {
  firsts: OFFSETS,
  human: [OFFSETS[HUMAN]!, OFFSETS[HUMAN]! + GROUPS[HUMAN]!.width],
};
