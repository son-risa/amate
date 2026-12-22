const JA = {
  "To-dos": "やること",
  "Let's take things off your plate": "たまっていることを片づけましょう",
  "from {source}": "{source} から",
  Dismiss: "見送る",
  "Dismiss: {title}": "見送る: {title}",
  "Open To-dos from the sidebar to see what's waiting on you.":
    "あなたを待っているものを見るには、横の一覧から「やること」を開いてください。",
  "Looking across your conversations…": "会話を見渡しています…",
  "Nothing is waiting on you.": "あなたを待っているものはありません。",
};

export const language = new URLSearchParams(location.search).get("lang") || navigator.language || "en";

const dictionary = language.split("-")[0] === "ja" ? JA : {};

export const t = (key, vars = {}) =>
  Object.entries(vars).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, () => value),
    Object.hasOwn(dictionary, key) ? dictionary[key] : key,
  );
