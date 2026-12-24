const JA = {
  "All day": "終日",
  "Request failed ({status})": "うまくいきませんでした（{status}）",
  "Couldn't load your calendar.": "予定表を読み込めませんでした。",
  "Couldn't send your reply.": "返事を送れませんでした。",
  "(No title)": "（題なし）",
  "Nothing scheduled this week": "この週の予定はありません",
  Today: "今日",
  "Previous week": "前の週",
  "Next week": "次の週",
  "Connect Google Calendar": "Google カレンダーをつなぐ",
  "Reconnect Google Calendar": "Google カレンダーをつなぎ直す",
  "Google stopped accepting access to your calendar. Sign in again to see your schedule.":
    "Google カレンダーを読めなくなりました。もう一度サインインすると予定が見えます。",
  "See your schedule and answer invitations here.": "ここで予定を見て、招待に返事ができます。",
  "Connect Google": "Google をつなぐ",
  "Reconnect Google": "Google をつなぎ直す",
  "Open the Calendar tab to connect Google.": "Google をつなぐには「予定表」のタブを開いてください。",
  Yes: "参加",
  No: "不参加",
  Maybe: "未定",
  Going: "参加",
  "Not going": "不参加",
  "{count} yes": "参加 {count}",
  "{count} no": "不参加 {count}",
  "{count} maybe": "未定 {count}",
  "{count} awaiting": "返事待ち {count}",
  "{count} guest": "ゲスト {count} 人",
  "{count} guests": "ゲスト {count} 人",
  "{name} (you)": "{name}（あなた）",
  Organizer: "主催者",
  "Open in Google Calendar": "Google カレンダーで開く",
  Close: "閉じる",
  "Join with Google Meet": "Google Meet で参加",
  "Going?": "出欠",
  "Your response": "あなたの返事",
  Calendar: "予定表",
  Retry: "もう一度試す",
  "This calendar belongs to the person who owns the app.": "この予定表は、アプリの持ち主だけが見られます。",
  "Something went wrong loading your calendar.": "予定表の読み込み中に問題が起きました。",
  "That event no longer exists.": "その予定はもうありません。",
  "Connect your Google account to see your calendar.": "Google をつなぐと予定表が見えます。",
  "Reconnect Google to use your calendar.": "予定表を使うには、Google をつなぎ直してください。",
  "Google Calendar answered {status}.": "Google カレンダーからエラーが返りました（{status}）。",
};

export const language =
  (globalThis.location && new URLSearchParams(location.search).get("lang")) || globalThis.navigator?.language || "en";

const dictionary = language.split("-")[0] === "ja" ? JA : {};

export const t = (key, vars = {}) =>
  Object.entries(vars).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, () => value),
    Object.hasOwn(dictionary, key) ? dictionary[key] : key,
  );
