import { byNumber, type Ledger } from "./requirements.ts";
import { GROUPS, PERM, RELS, type Group } from "./six-lists-grid.ts";
import type { Row, SixLists } from "./six-lists.ts";
import { TENANCY, tenancyText } from "./tenancy.ts";

const NO_ENTRY = "API の道も AI の道具も無い";
export const DIRECT = "あり（直）";
const VIA_PARENT = "あり（親を通して）";
export const HOLDING: readonly string[] = [DIRECT, VIA_PARENT];
export const HELD = "あり";
export const NONE = "なし";
const UNCHECKED = "未確認";
const PROMISES: Record<string, string> = {
  [DIRECT]:
    "約束の文か試験の名・中身に、その行の名が当たった。字面が当たっただけのものも含む（20 本を読んで合ったのは 9 本）",
  [VIA_PARENT]: "結んだ表の操作に約束がある",
  [NONE]: "約束が無い",
  要らない: "約束にする中身が無い",
  [UNCHECKED]: "約束との結びをまだ確かめていない",
};
const PROMISE_VALUES = [HELD, ...Object.keys(PROMISES).filter((value) => !HOLDING.includes(value))];
const CLASSES: Record<string, { note: string; style: string }> = {
  "①入口": {
    note: "物×処理×権限の表の道を通すか断るかを変える",
    style: "background:var(--cond-bg);color:var(--cond)",
  },
  "②結果": {
    note: "道は通したまま、動いた結果（大きさ・待ち時間・中身など）を変える",
    style: "background:var(--ok-bg);color:var(--ok)",
  },
  "③つなぎ先": { note: "外部システムの宛先・鍵・資格情報", style: "background:var(--unk-bg);color:var(--unk)" },
  "④土台": {
    note: "AMATE を動かす土台（URL の道・中継先・起動の仕方など）",
    style: "background:var(--hover);color:var(--muted)",
  },
  未確認: {
    note: "どこに効くかをまだ分けていない",
    style: "background:var(--unk-bg);color:var(--unk);font-weight:700",
  },
};
const TENANCY_NOTES: Record<(typeof TENANCY)[keyof typeof TENANCY], string> = {
  [TENANCY.selfNamed]:
    "呼び手が名乗った組織で動く。API の道では、名乗りを capability の鍵・portal の身元・ブラウザのセッション・起動時の組織の順に読み（src/api/request-tenant.ts の withRequestTenant）、どれも無ければ 401 で断る。ただしアプリの配備の門が有効で要求がアプリの公開の住所に来たときは、どの値の道でも名乗りを読まず、住所から組織を引く（src/api/server.ts の inRequestTenant から src/api/inbound-tenant.ts の inboundKey）。この値には組織の決め方を添えない",
  [TENANCY.none]: "組織に入らずに動き、名乗りを読まない",
  [TENANCY.optional]: "名乗りがあればその組織で、無ければ組織に入らずに動く（断らない）",
  [TENANCY.ownerRights]:
    "運用者が DB の持ち主のログイン（DATABASE_URL）で打つ。組織を名指す命令は、名指した組織に入って動く",
  [TENANCY.keyed]:
    "要求の中の鍵で組織を引き、引けなければどの組織の行も見えない空の組織で動く。括弧の中は鍵の種類。署名つきの名乗りを先に読む道もある",
  [TENANCY.tenanted]: "行は組織（tenants の 1 行）ごとに分かれ、ほかの組織の行は見えない",
  [TENANCY.onePerDeployment]: "組織をまたいで 1 つだけ持つ表。札に理由を出す",
};
const TABLE_TENANCY: readonly string[] = [TENANCY.tenanted, TENANCY.onePerDeployment];
type Mark = { tone?: string; closed?: string };
export const LABELS: Record<string, Mark> = {
  "実装なし（機能の欠け）": { tone: "ng", closed: `${NO_ENTRY}。` },
  実装あり: {},
  "権限・関係・条件は読んでいない（未確認）": {},
  内部のきっかけで動く: {
    tone: "cond",
    closed: "API の道も AI の道具も無く、内部のきっかけで動く（権限の行を持たない）",
  },
  入口が無い口: {},
  運用の道具だけの操作: {},
  上流が足した口: {},
};
const MARKS = Object.entries(LABELS);

const options = (values: string[]): string => values.map((value) => `<option>${value}</option>`).join("");
const legend = (notes: ReadonlyArray<readonly [string, string]>): string =>
  notes.map(([term, note]) => `<li><b>${term}</b>: ${note}</li>`).join("");
const tenancyLegend = (tables: boolean): string =>
  legend(Object.entries(TENANCY_NOTES).filter(([value]) => TABLE_TENANCY.includes(value) === tables));

export function forPage(rows: Row[]): void {
  for (const row of rows) {
    for (const child of row.children) {
      if (child.tenant === TENANCY.selfNamed) delete child.tenant;
      else child.tenant = tenancyText(child.tenant!);
    }
  }
}

const LEGEND = { CELLS: "perm", RELS: "rel", MARKS: "sym" };

const groupHead = (group: Group): string => {
  const legend = [LEGEND.CELLS, ...(group.width > 1 ? [LEGEND.RELS] : []), LEGEND.MARKS, group.legend].join(" ");
  return `<th colspan="${group.width}">${group.name} <button type="button" class="lgb" data-lg="${legend}" data-title="${group.name}の列" aria-label="${group.name}の列の凡例を開く" title="凡例">?</button></th>`;
};
const groupColumns = (group: Group): string =>
  group.width === 1
    ? `<th class="c first">–</th>`
    : RELS.map(([rel, note], i) => `<th class="c${i === 0 ? " first" : ""}" title="${note}">${rel}</th>`).join("");

export function renderPage(template: string, lists: SixLists, ledger: Ledger): string {
  const held: Record<string, unknown> = {
    ...lists,
    PERM,
    LABELS,
    HOLDING,
    HELD,
    NONE,
    UNCHECKED,
    PROMISES,
    CLS: Object.keys(CLASSES),
  };
  const fill = (block: string): string => {
    const used = new Set<string>();
    const filled = block.replace(/__([A-Z_]+)__/g, (whole, key: string) => {
      if (key === "PN") return whole;
      if (!(key in held)) throw new Error(`the page asks for ${key}, which the six lists do not hold`);
      const json = JSON.stringify(held[key]);
      for (const id of json.match(/PRM-\d+/g) ?? []) used.add(id);
      return json;
    });
    const names = Object.fromEntries(
      [...used].sort(byNumber).map((id) => {
        const promise = ledger.promises[id];
        if (promise === undefined) throw new Error(`the six lists name ${id}, which the ledger does not hold`);
        return [id, promise.ja];
      }),
    );
    return filled.replace("__PN__", () => JSON.stringify(names));
  };
  return Object.entries(LEGEND)
    .reduce((page, [slot, key]) => page.replace(`__LEGEND_${slot}__`, key), template)
    .replace("__PERM_HEADS__", () => GROUPS.map(groupHead).join(""))
    .replace("__PERM_COLUMNS__", () => GROUPS.map(groupColumns).join(""))
    .replace("__PERM_LEGENDS__", () =>
      GROUPS.map((group) => `<p class="lgk" data-k="${group.legend}">${group.note}</p>`).join(""),
    )
    .replace("__REL_LEGEND__", () => legend(RELS))
    .replace("__CLASS_LEGEND__", () => legend(Object.entries(CLASSES).map(([name, { note }]) => [name, note])))
    .replace("__CLASS_STYLES__", () =>
      Object.values(CLASSES)
        .map(({ style }, i) => `.cl-${i + 1}{${style}}`)
        .join(""),
    )
    .replaceAll("__PROMISE_LEGEND__", () => legend(Object.entries(PROMISES)))
    .replace("__TABLE_TENANCY_LEGEND__", () => tenancyLegend(true))
    .replace("__ROUTE_TENANCY_LEGEND__", () => tenancyLegend(false))
    .replace("__LABEL_STYLES__", () =>
      MARKS.flatMap(([label, { tone }]) =>
        tone === undefined ? [] : [`.st-${label}{color:var(--${tone});background:var(--${tone}-bg)}`],
      ).join(""),
    )
    .replaceAll("__TENANTED__", TENANCY.tenanted)
    .replaceAll("__ONE_PER_DEPLOYMENT__", TENANCY.onePerDeployment)
    .replaceAll(
      "__CLOSED_LABELS__",
      MARKS.flatMap(([label, { closed }]) => (closed === undefined ? [] : [`「${label}」`])).join(""),
    )
    .replaceAll("__NO_ENTRY__", NO_ENTRY)
    .replace("__LABEL_OPTIONS__", () =>
      options(Object.keys((lists.SUM as { labels: Record<string, number> }).labels).sort()),
    )
    .replaceAll("__PROMISE_OPTIONS__", () => options(PROMISE_VALUES))
    .replace("__CLASS_OPTIONS__", () => options(Object.keys(CLASSES)))
    .split("<script>")
    .map((part, i) => (i === 0 ? part : fill(part)))
    .join("<script>");
}
