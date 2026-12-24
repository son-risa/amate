import { brandName, languageCode } from "../i18n.ts";
import { ja } from "./i18n-ja.ts";

export const TRANSLATABLE_ATTRIBUTES = ["title", "placeholder", "aria-label", "aria-placeholder", "alt"];

export const READ_BACK_BY_THE_APP = "[data-i18n-skip], textarea, code, pre, [contenteditable]";

const CHROME_ONLY_MAX_LENGTH = 4;
const CHROME_ELEMENTS =
  "th, dt, label, button, option, optgroup, summary, legend, h1, h2, h3, h4, h5, h6, [role='columnheader']," +
  " #sc-form-mode, #conn-form-mode, .tab-section, .kpi .k, .memory-columns," +
  " .spend-chart-legend, .user-resource-links, .sm-tag, .badge, .settings-nav, .resource-tabs, [data-i18n-term]";

const SEGMENT_SEPARATOR = " · ";

const SIMULATE_EFFECTS: Array<[string, string]> = [
  ["Allow", "許可"],
  ["Deny", "拒否"],
  ["Require approval", "承認が必要"],
];

const SIMULATE_SHAPES: Array<[string, string]> = [
  ["Organization rule (\\d+) matches “([^”]+)”", "組織ルール $1 が「$2」に一致"],
  ["Organization rule (\\d+) matches", "組織ルール $1 が一致"],
  ["This scope’s rule (\\d+) matches “([^”]+)”", "このスコープのルール $1 が「$2」に一致"],
  ["This scope’s rule (\\d+) matches", "このスコープのルール $1 が一致"],
  ["No scope-policy rule matches", "一致するスコープポリシーのルールはありません"],
];

const simulatePatterns: Array<[string, string]> = SIMULATE_SHAPES.flatMap(([shape, ja]) =>
  SIMULATE_EFFECTS.map(([effect, label]): [string, string] => [`^${shape} → ${effect}$`, `${ja} → ${label}`]),
);

export const PATTERNS: Record<string, Array<[string, string]>> = Object.assign(Object.create(null), {
  ja: [
    ["^(.+) cannot run until its (.+) key is configured\\.$", "$1 は $2 のキーが設定されるまで実行できません。"],
    [
      "^Disable the (.+) model key\\? Models from this provider will stop working\\.$",
      "$1 のモデルのキーを無効化しますか？このプロバイダのモデルは動かなくなります。",
    ],
    [
      "^Clear the saved (.+) setting and use the deployment key instead\\? If the deployment has no key or subscription for this provider, its models will stop working\\.$",
      "保存した $1 の設定を消し、デプロイのキーに戻しますか？デプロイにこのプロバイダのキーもサブスクリプションも無い場合、このプロバイダのモデルは動かなくなります。",
    ],
    ["^Disabled the (.+) model key\\.$", "$1 のモデルのキーを無効化しました。"],
    [
      "^Percent of the history budget kept verbatim when a conversation compacts; empty uses the default of (\\S*)%\\. Lower keeps less recent history verbatim but compacts less often and costs less\\.$",
      "会話を圧縮するとき、履歴の上限のうち原文のまま残す割合です。空欄なら既定の $1% を使います。下げると原文のまま残る直近の履歴は減りますが、圧縮の回数が減り、費用も下がります。",
    ],
    [
      "^Ceiling in tokens on the conversation history each model sees; empty uses the default of (\\S*)\\. The budget never exceeds half of a model's usable context window\\. Lower makes long conversations cheaper on per-token providers but the model remembers less verbatim\\. Applies to every model\\.$",
      "各モデルが見る会話の履歴の上限をトークン数で決めます。空欄なら既定の $1 を使います。上限はモデルが使えるコンテキストウィンドウの半分を超えません。下げると、トークン単位で課金するプロバイダでは長い会話が安くなりますが、モデルが原文のまま覚えている量は減ります。すべてのモデルに適用します。",
    ],
    ["^Saved (.+) setting cleared\\.$", "保存した $1 の設定を消しました。"],
    [
      "^Saved (.+) setting cleared\\. Using the deployment key\\.$",
      "保存した $1 の設定を消しました。デプロイのキーを使います。",
    ],
    [
      "^Saved (.+) setting cleared\\. Using the deployment subscription\\.$",
      "保存した $1 の設定を消しました。デプロイのサブスクリプションを使います。",
    ],
    [
      "^Saved (.+) setting cleared\\. The deployment has no key for this provider\\.$",
      "保存した $1 の設定を消しました。デプロイにはこのプロバイダのキーがありません。",
    ],
    [
      "^(.+) · authenticated by subscription — no API key needed\\.$",
      "$1 ・サブスクリプションで認証済み — API キーは不要です。",
    ],
    [
      "^Duplicate bot “(.+)” — the ledger matches names case-insensitively\\.$",
      "ボット「$1」が重複しています — 台帳は名前を大文字小文字を区別せずに照合します。",
    ],
    ["^(.+) is shadowed by catch-all rule (.+)$", "$1 は包括ルール $2 に隠されています"],
    ["^Invite sent to (.+)$", "$1 に招待を送りました"],
    [
      "^(.+?) adds the secret to outgoing requests\\. It never enters a sandbox\\.$",
      "$1 が外向きの要求にシークレットを付けます。シークレットがサンドボックスに渡ることはありません。",
    ],
    ["^Delete “(.+)”\\?$", "「$1」を削除しますか？"],
    ["^Delete ([^a-z·?.!“”][^·?.!“”]*)$", "$1 を削除"],
    ["^Remove “(.+)”$", "「$1」を削除"],
    [
      "^Remove (.+)\\? Its models leave every model picker\\.$",
      "$1 を削除しますか？そのモデルはどのモデルの選択肢からも外れます。",
    ],
    [
      "^Remove '(.+)' from (.+)\\? It stops being available to agents \\(kept for audit\\)\\.$",
      "「$1」を $2 から削除しますか？エージェントからは使えなくなります（監査のために残します）。",
    ],
    ['^Remove "(.+)" from the list\\?$', "「$1」を一覧から削除しますか？"],
    [
      "^Remove unsupported legacy grant “(.+)” before saving\\. Shared credentials support people, teams, channels, or the organization\\.$",
      "保存する前に、対応していない古い付与「$1」を外してください。共有の認証情報は、人・チーム・チャンネル・組織に付与できます。",
    ],
    [
      '^Revoke access for "(.+)"\\? They will no longer be able to sign in\\.$',
      "「$1」のアクセスを取り消しますか？ログインできなくなります。",
    ],
    ["^Revoke admin access for ([^“”]+)\\?$", "「$1」の管理者権限を取り消しますか？"],
    [
      "^Make (.+) an org admin\\?\\s+They will be able to manage users, permissions, and organization settings\\.$",
      "$1 を組織の管理者にしますか？\n\nユーザ・権限・組織の設定を管理できるようになります。",
    ],
    ["^Ends (\\d{4}-\\d{2}-\\d{2}) \\(UTC\\)$", "$1（UTC）まで"],
    ["^Ended (\\d{4}-\\d{2}-\\d{2}) \\(UTC\\)$", "$1（UTC）に終了"],
    ["^Added (.+@.+)\\.$", "$1 を追加しました。"],
    ["^Revoke admin access for “(.+)”\\?", "「$1」の管理者権限を取り消しますか？"],
    ["^sync failed — (.+)$", "同期に失敗しました — $1"],
    [
      "^(.+) supports (.+) fidelity, which cannot enforce outbound host policy\\. Agents still have open outbound access\\.$",
      "$1 は $2 レベルまでの対応で、外向きホストポリシーを強制できません。エージェントは引き続き外部へ自由に接続できます。",
    ],
    ["^(.+) enforces this policy at (.+) fidelity\\.$", "$1 がこのポリシーを $2 レベルで強制しています。"],
    [
      "^(.+) supports domain policy, but the control plane cannot mint a reachable proxy token\\. Agents still have open outbound access\\.$",
      "$1 はドメインポリシーに対応していますが、コントロールプレーンが到達可能なプロキシトークンを発行できません。エージェントは引き続き外部へ自由に接続できます。",
    ],
    ["^directory lookup failed \\((.+)\\)$", "ディレクトリ検索に失敗しました（$1）"],
    ["^([\\d,]+) mins?$", "$1 分前"],
    ["^Today (\\d{1,2}:\\d{2}(?: [AP]M)?)$", "今日 $1"],
    ["^Yesterday (\\d{1,2}:\\d{2}(?: [AP]M)?)$", "昨日 $1"],
    ["^([\\d,]+) conversations?$", "会話 $1 件"],
    ["^([\\d,]+)\\+ conversations$", "会話 $1+ 件"],
    ["^Showing the ([\\d,]+) most recently active conversations\\.$", "最近動きのあった会話 $1 件を表示しています。"],
    ["^Credentials \\(([\\d,]+)\\)$", "認証情報（$1）"],
    ["^Grants \\(([\\d,]+)\\)$", "権限の付与（$1）"],
    ["^Sign-ins \\(([\\d,]+)\\)$", "ログイン（$1）"],
    ["^([\\d,]+) rules?$", "ルール $1 件"],
    ["^([\\d,]+) messages?$", "メッセージ $1 件"],
    ["^([\\d,]+) sessions?$", "セッション $1 件"],
    ["^([\\d,]+) requests?$", "リクエスト $1 件"],
    ["^([\\d,]+) steps?$", "$1 ステップ"],
    ["^([\\d,]+) tools?$", "ツール $1 個"],
    ["^turn #(\\d+)$", "ターン #$1"],
    ["^Failed \\((\\d+)\\)\\.?$", "失敗しました（$1）"],
    ["^Save failed \\((\\d+)\\)\\.$", "保存に失敗しました（$1）。"],
    ["^Couldn't load this skill \\((\\d+)\\)\\.$", "このスキルを読み込めませんでした（$1）。"],
    ["^Could not remove skill \\((\\d+)\\)\\.$", "スキルを削除できませんでした（$1）。"],
    ["^Import failed \\((\\d+)\\)\\.$", "取り込みに失敗しました（$1）。"],
    ["^Version (\\d+) restored as a new revision$", "バージョン $1 を新しい版として復元しました"],
    ["^error: ([^·]+)$", "エラー: $1"],
    ["^Replaying the last ([\\d,]+) screenings through this rubric…$", "直近 $1 件の検査を、この基準で再生しています…"],
    ["^Uploading ([\\d,]+) files?\\.\\.\\.$", "$1 個のファイルをアップロードしています…"],
    ["^Uploaded ([\\d,]+) files?\\.$", "$1 個のファイルをアップロードしました。"],
    ["^Validating with ([^·]+)…$", "$1 で確かめています…"],
    ["^Totals as of ([^·]+)\\. Updated every minute\\.$", "$1 時点の合計。1 分ごとに更新します。"],
    ["^(\\$[\\d,.]+) total$", "合計 $1"],
    ["^Expired (\\d{4}/\\d{1,2}/\\d{1,2} \\d{1,2}:\\d{2}:\\d{2})$", "$1 に期限切れ"],
    ["^Expires (\\d{4}/\\d{1,2}/\\d{1,2} \\d{1,2}:\\d{2}:\\d{2})$", "$1 まで有効"],
    ["^All ([\\d,]+)$", "すべて $1"],
    ["^Picked ([\\d,]+)$", "選択 $1"],
    ["^Declined ([\\d,]+)$", "見送り $1"],
    ["^Live (\\$[\\d,.]+)$", "ライブ $1"],
    ["^Crons (\\$[\\d,.]+)$", "定期実行 $1"],
    ["^Cron (\\S{1,8})$", "定期実行 $1"],
    ["^Loops (\\$[\\d,.]+)$", "ループ $1"],
    ["^Swarms (\\$[\\d,.]+)$", "群れ $1"],
    ["^Webhooks (\\$[\\d,.]+)$", "Webhook 経由 $1"],
    ["^Monitors (\\$[\\d,.]+)$", "監視 $1"],
    ["^Background (\\$[\\d,.]+)$", "バックグラウンド $1"],
    ["^Unknown model (\\$[\\d,.]+)$", "不明なモデル $1"],
    ["^Shared scopes (\\$[\\d,.]+)$", "共有スコープ $1"],
    ["^([\\d,]+) imported$", "取り込み済み $1 件"],
    ["^([\\d,]+) updated$", "更新 $1 件"],
    ["^([\\d,]+) skipped$", "スキップ $1 件"],
    ["^([\\d,]+) removed$", "削除 $1 件"],
    ["^last sync: ([\\d,]+) new$", "前回の同期: 新規 $1 件"],
    ["^(\\S+)\\s+last sync: ([\\d,]+) new$", "$1 前回の同期: 新規 $2 件"],
    ["^([\\d,]+) available \\(eligible\\) in this pack$", "このパックで使えるもの $1 件"],
    [
      "^Agent computers use ([^·]+), which cannot enforce host restrictions on all outbound traffic\\. A configured egress proxy still applies policy to traffic sent through it\\.$",
      "エージェントのコンピュータは $1 を使っており、すべての外向きの通信にホストの制限をかけられません。設定した外向き通信のプロキシを通る通信には、引き続きポリシーが効きます。",
    ],
    ["^Policy enforced by ([^·]+)$", "$1 がポリシーを強制しています"],
    ["^Uses named environment ([^·]+)$", "名前付き環境 $1 を使います"],
    ["^Connected to ([^·]+)\\.$", "$1 に接続済みです。"],
    ["^View the assistant web UI as ([^·]+) \\(audited\\)$", "$1 としてアシスタントの Web UI を表示（監査されます）"],
    ["^Reply in the thread rooted at ([^·]+)$", "$1 を起点とするスレッドへの返信"],
    ["^Open origin session ([^·]+)$", "起点のセッション $1 を開く"],
    ["^([^·/]+) / on behalf of ([^·/]+)$", "$1 / $2 の代理"],
    ["^on behalf of ([^·/]+)$", "$1 の代理"],
    ["^Organization: ([^·]+)$", "組織: $1"],
    ["^Filter by scope: ([^·]+)$", "スコープで絞り込む: $1"],
    ["^Feature: ?([^·]*)$", "機能: $1"],
    ["^asked by ([^·]+)$", "質問者: $1"],
    ["^(.+) cannot run until its key is configured\\.$", "$1 はキーが設定されるまで実行できません。"],
    ["^([\\d,]+) calls?$", "呼び出し $1 件"],
    ["^([\\d,]+) denied requests?$", "拒否 $1 件"],
    ["^([\\d,]+) broker requests?$", "ブローカー経由 $1 件"],
    ["^([\\d,]+) firewall requests?$", "ファイアウォール経由 $1 件"],
    ["^([\\d,]+) hosts?$", "ホスト $1 件"],
    ["^([\\d,]+) judgments?$", "判定 $1 件"],
    ["^([\\d,]+) apps?$", "アプリ $1 件"],
    [
      "^(\\S+) to (\\S+) \\(UTC, day buckets\\) · ([\\d,]+) model calls?$",
      "$1 〜 $2（UTC・日ごと）・モデル呼び出し $3 件",
    ],
    [
      "^(\\S+) to (\\S+) \\(UTC, week buckets\\) · ([\\d,]+) model calls?$",
      "$1 〜 $2（UTC・週ごと）・モデル呼び出し $3 件",
    ],
    ["^([\\d,]+) miss turns?$", "欠落ターン $1 件"],
    ["^([\\d,]+) turns? with cache data$", "キャッシュ情報のあるターン $1 件"],
    ["^([\\d,]+) turns?$", "ターン $1 件"],
    ["^([\\d,]+) errors? logged in this scope$", "このスコープのエラー $1 件"],
    ["^([\\d,]+) errors? logged in this session$", "このセッションのエラー $1 件"],
    ["^([\\d,]+) errors?$", "エラー $1 件"],
    ["^([\\d,]+) (?:entry|entries)$", "エントリ $1 件"],
    ["^All ([\\d,]+) fires? →$", "実行 $1 件すべて →"],
    ["^([\\d,]+) fires?$", "実行 $1 件"],
    ["^at least ([\\d,]+) successful uses? since (.+)$", "$2 以降 成功 少なくとも $1 件"],
    ["^([\\d,]+) successful uses? since (.+)$", "$2 以降 成功 $1 件"],
    ["^at least ([\\d,]+) successful uses? in retained broker history$", "保持中の記録で成功 少なくとも $1 件"],
    ["^([\\d,]+) successful uses? in retained broker history$", "保持中の記録で成功 $1 件"],
    ["^([\\d,]+) skills?$", "スキル $1 件"],
    ["^([\\d,]+) notebooks?$", "ノートブック $1 件"],
    ["^([\\d,]+) files? \\(newest shown\\)$", "ファイル $1 件（最新分のみ表示）"],
    ["^([\\d,]+) files?$", "ファイル $1 件"],
    ["^([\\d,]+) events? \\(newest shown\\)$", "イベント $1 件（最新分のみ表示）"],
    ["^([\\d,]+) events?$", "イベント $1 件"],
    ["^([\\d,]+) crons?$", "定期実行 $1 件"],
    ["^([\\d,]+) cron runs?$", "定期実行 $1 件"],
    ["^([\\d,]+) background runs?$", "バックグラウンドの実行 $1 件"],
    ["^([\\d,]+) deployments?$", "デプロイ $1 件"],
    ["^([\\d,]+) effective rules?$", "有効なルール $1 件"],
    ["^([\\d,]+) draft rules?$", "下書きルール $1 件"],
    ["^([\\d,]+) allowed hosts?$", "許可ホスト $1 件"],
    ["^([\\d,]+) explicitly denied hosts?$", "明示的に拒否したホスト $1 件"],
    ["^([\\d,]+) denied hosts?$", "拒否ホスト $1 件"],
    ["^([\\d,]+) active scopes?$", "有効なスコープ $1 件"],
    ["^([\\d,]+) scopes?$", "スコープ $1 件"],
    ["^([\\d,]+) enabled$", "有効 $1 件"],
    ["^([\\d,]+) enabled, in the order the picker shows them$", "有効 $1 件（選択肢に出る順）"],
    ["^([\\d,]+) background$", "バックグラウンド $1 件"],
    ["^([\\d,]+) mirrored$", "ミラー $1 件"],
    ["^([\\d,]+) members?$", "メンバー $1 名"],
    ["^([\\d,]+) characters?$", "$1 文字"],
    ["^about ([\\d,]+) tokens?$", "約 $1 トークン"],
    ["^([\\d,]+) runs?$", "実行 $1 件"],
    ["^([\\d,]+) done$", "完了 $1 件"],
    ["^([\\d,]+) failed$", "失敗 $1 件"],
    ["^([\\d.]+%) failure rate$", "失敗率 $1"],
    ["^([\\d.]+%|—) prompt-cache hit ratio$", "プロンプトキャッシュ命中率 $1"],
    ["^([\\d.]+%|—) token-weighted$", "トークン加重 $1"],
    ["^([\\d.]+%|—) stable-prefix miss rate$", "安定プレフィクス欠落率 $1"],
    ["^([\\d.,]+[km]?) tokens read$", "読み取り $1 トークン"],
    ["^([\\d.,]+[km]?) tokens written$", "書き込み $1 トークン"],
    ["^([\\d,]+) on a warm machine \\(([^·]+) median resume\\)$", "ウォームマシン $1 件（再開の中央値 $2）"],
    ["^([\\d,]+) booted cold \\(([^·]+) median boot\\)$", "コールド起動 $1 件（起動の中央値 $2）"],
    ["^Signed in as (\\S+)$", "$1 でログイン中"],
    ["^(.+) \\(([^\\s()]+@[^\\s()]+)\\)$", "$1（$2）"],
    ["^Callback URL: (https://\\S+)$", "コールバック URL: $1"],
    ["^Scopes: (https://[^·]+)$", "スコープ: $1"],
    ["^([\\d,]+) delivered$", "配信 $1 件"],
    ["^([\\d.,]+[km]?) tokens$", "$1 トークン"],
    ["^Version ([\\d,]+)$", "バージョン $1"],
    ["^Saved version ([\\d,]+)$", "バージョン $1 を保存しました"],
    ["^used by (.+)$", "$1 が使用"],
    ["^ask (\\S+)$", "依頼 $1"],
    ["^created (.+)$", "$1 に作成"],
    ["^([\\d,]+) users?$", "ユーザ $1 人"],
    ["^([\\d,]+) admins?$", "管理者 $1 人"],
    ["^([\\d,]+) offboarded hidden$", "退職処理済み $1 人を非表示"],
    ["^Show offboarded \\(([\\d,]+)\\)$", "退職処理済みを表示（$1）"],
    ["^([\\d,]+) people$", "$1 人"],
    ["^([\\d,]+) credentials?$", "認証情報 $1 件"],
    ["^([\\d,]+) model calls?$", "モデル呼び出し $1 件"],
    ["^(\\S+) to (\\S+) \\(UTC, day buckets\\)$", "$1 〜 $2（UTC・日ごと）"],
    ["^(\\S+) to (\\S+) \\(UTC, week buckets\\)$", "$1 〜 $2（UTC・週ごと）"],
    ["^(\\S+) to (\\S+) \\(UTC, daily\\)$", "$1 〜 $2（UTC・日ごと）"],
    ["^(\\S+) to (\\S+) \\(UTC, weekly\\)$", "$1 〜 $2（UTC・週ごと）"],
    ["^Yours (\\$[\\d,.]+)$", "あなたの分 $1"],
    ["^Shared spaces (\\$[\\d,.]+)$", "共有スペース $1"],
    ["^Enabled for (.+)\\.$", "$1 に対して有効にしました。"],
    ["^Disabled for (.+)\\.$", "$1 に対して無効にしました。"],
    ["^Disable for (.+)$", "$1 に対して無効にする"],
    ["^Let (.+)'s posts wake the agent$", "$1 の投稿でエージェントを起動する"],
    ["^Bot (.*) is listed twice\\.$", "ボット $1 が 2 回入っています。"],
    [
      '^"(.*)" isn\'t a bot ID\\. Use the ID shown for the bot, like B0123456789\\.$',
      "「$1」はボット ID ではありません。B0123456789 のような、ボットに表示されている ID を使ってください。",
    ],
    [
      "^standing order is capped at (\\d+) characters — it is rendered into every ambient judgment$",
      "常設指示は $1 文字までです。アンビエント判定のたびに読み込まれます。",
    ],
    [
      "^Slack wasn't connected \\((.+)\\)\\. Try Add to Slack again\\.$",
      "Slack に接続できませんでした（$1）。もう一度「Slack に追加」を試してください。",
    ],
    ...simulatePatterns,
  ],
} satisfies Record<string, Array<[string, string]>>);

type Lookup = (raw: string, chrome: boolean, key?: string) => string | null;

const INLINE = new Set(["A", "B", "CODE", "EM", "I", "KBD", "MARK", "SMALL", "SPAN", "STRONG"]);
const lookups = new WeakMap<object, Lookup>();
const observers = new WeakMap<Node, MutationObserver>();

function screenLanguage(win: Window): string {
  let stored: string | null;
  try {
    stored = win.localStorage.getItem("language");
  } catch {
    stored = null;
  }
  return languageCode(stored?.trim() || win.navigator.language);
}

function lookupFor(
  win: Window,
  dictionaries: Record<string, Record<string, string>>,
  patterns: Record<string, Array<[string, string]>>,
): { lookup: Lookup; dict: Record<string, string>; branded: (text: string) => string } | null {
  const code = screenLanguage(win);
  const brand = brandName(win.document);
  const translated = Object.hasOwn(dictionaries, code);
  if (!translated && brand === "QM") return null;
  const branded = (text: string) =>
    brand === "QM"
      ? text
      : text
          .split(brand)
          .map((part) => part.replace(/\bQM\b/g, () => brand))
          .join(brand);
  const dict: Record<string, string> = translated ? dictionaries[code]! : {};
  const rules = (Object.hasOwn(patterns, code) ? patterns[code]! : []).map(
    ([source, replacement]) => [new RegExp(source), replacement] as const,
  );
  const phrase = (text: string, chrome: boolean): string | null => {
    if (text.length <= CHROME_ONLY_MAX_LENGTH && !chrome) return null;
    if (Object.hasOwn(dict, text)) return dict[text]!;
    for (const [pattern, replacement] of rules) if (pattern.test(text)) return text.replace(pattern, replacement);
    return null;
  };
  const swap = (raw: string, text: string, next: string) => raw.replace(text, () => next);
  const translate = (raw: string, chrome: boolean): string | null => {
    const text = raw.trim();
    if (!text) return null;
    const flat = text.replace(/\s+/g, " ");
    const whole = phrase(text, chrome) ?? (flat === text ? null : phrase(flat, chrome));
    if (whole !== null) return swap(raw, text, whole);
    if (!flat.includes(SEGMENT_SEPARATOR)) return null;
    const parts = flat.split(SEGMENT_SEPARATOR);
    const next = parts.map((part) => phrase(part, chrome) ?? part);
    if (next.every((part, i) => part === parts[i])) return null;
    return swap(raw, text, next.join(SEGMENT_SEPARATOR));
  };
  const named = (raw: string, key: string) =>
    raw.trim() && key && Object.hasOwn(dict, key) ? swap(raw, raw.trim(), dict[key]!) : null;
  const lookup: Lookup = (raw, chrome, key = "") => {
    const hit = named(raw, key) ?? translate(raw, chrome);
    const source = hit ?? (chrome ? raw : null);
    const next = source === null ? raw : branded(source);
    return next === raw ? null : next;
  };
  return { lookup, dict, branded };
}

function wrapDialogs(win: Window): void {
  if (lookups.has(win)) return;
  const dialog =
    (native: (message?: string) => unknown) =>
    (message?: unknown): never =>
      native.call(
        win,
        typeof message === "string" ? (lookups.get(win)?.(message, true) ?? message) : (message as string),
      ) as never;
  win.confirm = dialog(win.confirm) as typeof win.confirm;
  win.alert = dialog(win.alert) as typeof win.alert;
}

export function startLocalizer(
  win: Window & typeof globalThis,
  root: Node = win.document.documentElement,
  dictionaries: Record<string, Record<string, string>> = { ja },
  patterns: Record<string, Array<[string, string]>> = PATTERNS,
): void {
  observers.get(root)?.disconnect();
  observers.delete(root);
  const found = lookupFor(win, dictionaries, patterns);
  wrapDialogs(win);
  lookups.set(win, found?.lookup ?? (() => null));
  if (!found) return;
  const { lookup, dict, branded } = found;
  const { Node: N, NodeFilter } = win;
  const code = screenLanguage(win);
  if (Object.hasOwn(dictionaries, code)) win.document.documentElement.lang = code;
  const elementOf = (node: Node): Element | null =>
    node.nodeType === N.ELEMENT_NODE ? (node as Element) : node.parentElement;
  const inChrome = (node: Node) => elementOf(node)?.closest(CHROME_ELEMENTS) != null;
  const readBack = (node: Node) => elementOf(node)?.closest(READ_BACK_BY_THE_APP) != null;
  const spelled = (text: string) =>
    text
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, " ");
  const termKey = (node: Node): string => {
    const term = node.parentElement?.closest("[data-i18n-term]");
    const key = term?.getAttribute("data-i18n-term") ?? "";
    if (!term || !key || spelled(node.nodeValue ?? "") !== spelled(key)) return "";
    return [...term.childNodes].every((kid) => kid === node || kid.nodeType === N.COMMENT_NODE) ? key : "";
  };
  const sentence = (el: Element) => {
    if (INLINE.has(el.nodeName)) return;
    const kids = [...el.childNodes];
    const inline = kids.filter((k) => k.nodeType === N.ELEMENT_NODE);
    if (!inline.length || !inline.every((k) => INLINE.has(k.nodeName))) return;
    const gaps: Node[][] = [[]];
    for (const k of kids) {
      if (k.nodeType === N.ELEMENT_NODE) gaps.push([]);
      else if (k.nodeType === N.TEXT_NODE) gaps[gaps.length - 1]!.push(k);
    }
    const said = gaps.map((texts) => texts.map((node) => node.nodeValue ?? "").join(""));
    if (!said.some((text) => /[A-Za-z]/.test(text))) return;
    const key = said
      .map((text, i) => (i ? "{" + (i - 1) + "}" : "") + text)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!Object.hasOwn(dict, key)) return;
    const parts = branded(dict[key]!).split(/\{(\d+)\}/);
    if (parts.length !== gaps.length * 2 - 1) return;
    for (let i = 1; i < parts.length; i += 2) if (Number(parts[i]) !== (i - 1) / 2) return;
    if (gaps.some((texts, i) => !texts.length && parts[i * 2]!.trim())) return;
    gaps.forEach((texts, i) => {
      const lead = i === 0 ? (said[0]!.match(/^\s*/) ?? [""])[0] : "";
      texts.forEach((node, j) => {
        node.nodeValue = j === 0 ? lead + parts[i * 2] : "";
      });
    });
  };
  const translateAttributes = (el: Element) => {
    for (const attr of TRANSLATABLE_ATTRIBUTES) {
      if (!el.hasAttribute(attr)) continue;
      const next = lookup(el.getAttribute(attr) ?? "", true);
      if (next !== null) el.setAttribute(attr, next);
    }
  };
  const translateNode = (node: Node) => {
    if (readBack(node)) {
      if (node.nodeType === N.ELEMENT_NODE && !(node as Element).closest("[data-i18n-skip]"))
        translateAttributes(node as Element);
      return;
    }
    if (node.nodeType === N.ELEMENT_NODE) sentence(node as Element);
    if (node.nodeType === N.TEXT_NODE) {
      const parent = node.parentNode;
      if (parent && (parent.nodeName === "SCRIPT" || parent.nodeName === "STYLE")) return;
      const next = lookup(node.nodeValue ?? "", inChrome(node), termKey(node));
      if (next !== null) node.nodeValue = next;
      return;
    }
    if (node.nodeType !== N.ELEMENT_NODE) return;
    const el = node as Element;
    translateAttributes(el);
    if (el.nodeName === "INPUT" && ["submit", "button"].includes((el as HTMLInputElement).type)) {
      const next = lookup((el as HTMLInputElement).value ?? "", true);
      if (next !== null) (el as HTMLInputElement).value = next;
    }
  };
  const walk = (start: Node) => {
    translateNode(start);
    const it = win.document.createTreeWalker(start, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = it.nextNode(); n; n = it.nextNode()) translateNode(n);
  };
  walk(root);
  const observer = new win.MutationObserver((records) => {
    const parents = new Set<Element>();
    for (const record of records)
      if (record.type === "childList" && record.target.nodeType === N.ELEMENT_NODE)
        parents.add(record.target as Element);
    for (const parent of parents) if (!readBack(parent)) sentence(parent);
    for (const record of records) {
      for (const added of record.addedNodes) walk(added);
      if (record.type === "attributes" && record.target.nodeType === N.ELEMENT_NODE) translateNode(record.target);
      if (record.type === "characterData") translateNode(record.target);
    }
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATABLE_ATTRIBUTES,
  });
  observers.set(root, observer);
}
