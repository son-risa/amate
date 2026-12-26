import { ERROR_MESSAGES } from "./error-messages.ts";
import { ja } from "./i18n-ja.ts";
import { brandText } from "../resolution/branding.ts";

const DICTIONARIES: Record<string, Record<string, string>> = { ja };

const SOURCE_LANGUAGE = "en";
const SUPPORTED = new Set([SOURCE_LANGUAGE, ...Object.keys(DICTIONARIES)]);

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function languageFrom(header: string | undefined): string {
  const ranked = (header ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.split(";");
      const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/.exec(p)?.[1]).find(Boolean);
      return { code: tag?.trim().split("-")[0]?.toLowerCase() ?? "", weight: q === undefined ? 1 : Number(q) };
    })
    .filter((entry) => entry.code && Number.isFinite(entry.weight) && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  return ranked.find((entry) => SUPPORTED.has(entry.code))?.code ?? SOURCE_LANGUAGE;
}

export const SUPPORTED_LANGUAGES: readonly string[] = [...SUPPORTED].sort();

export function catalogFor(code: string | undefined): string | undefined {
  const bare = (code ?? "").trim().split(/[-_]/)[0]?.toLowerCase() ?? "";
  return SUPPORTED.has(bare) ? bare : undefined;
}

export function supportedLanguage(code: string | undefined): string {
  return catalogFor(code) ?? SOURCE_LANGUAGE;
}

const LANGUAGE_NAMES: Record<string, string> = { ja: "Japanese" };

export function languageName(code: string | undefined): string | undefined {
  return LANGUAGE_NAMES[supportedLanguage(code)];
}

function lookup(language: string, key: string): string | undefined {
  const dictionary = DICTIONARIES[language];
  return dictionary && Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
}

export function hasTranslation(language: string, key: string): boolean {
  return lookup(language, key) !== undefined;
}

export function translator(language: string): Translate {
  return (key, vars) => {
    const text = brandText(lookup(language, key) ?? key);
    if (!vars) return text;
    return Object.entries(vars).reduce((s, [name, value]) => s.split(`{${name}}`).join(String(value)), text);
  };
}

export function joinSentences(...parts: readonly string[]): string {
  return parts.reduce((out, part) => {
    if (!part) return out;
    if (!out) return part;
    if (/[。！？]$/u.test(out)) return `${out}${part}`;
    return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー）」』]$/u.test(out)
      ? `${out}。${part}`
      : `${out} ${part}`;
  }, "");
}

export function translatorFor(header: string | undefined): Translate {
  return translator(languageFrom(header));
}

export function htmlLang(header: string | undefined): string {
  return languageFrom(header);
}

export function errorMessage(language: string, code: string, message: unknown): string | undefined {
  if (typeof message === "string") return hasTranslation(language, message) ? translator(language)(message) : message;
  if (message !== undefined || !Object.hasOwn(ERROR_MESSAGES, code)) return undefined;
  return translator(language)(ERROR_MESSAGES[code]!);
}
