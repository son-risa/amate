import { ja } from "./i18n-ja.ts";

const DICTIONARIES: Record<string, Record<string, string>> = Object.assign(Object.create(null), { ja } satisfies Record<
  string,
  Record<string, string>
>);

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

let brandLabel = "QM";

export function setBrandLabel(label: string | undefined): void {
  brandLabel = label?.trim() || "QM";
}

export function translator(language: string): Translate {
  const dictionary = DICTIONARIES[language];
  return (key, vars) => {
    const found = dictionary && Object.hasOwn(dictionary, key) ? dictionary[key]! : key;
    const brand = brandLabel;
    const text = brand === "QM" ? found : found.replace(/\bQM\b/g, () => brand);
    if (!vars) return text;
    return Object.entries(vars).reduce((s, [name, value]) => s.split(`{${name}}`).join(String(value)), text);
  };
}

export function hasTranslation(key: string): boolean {
  return Object.values(DICTIONARIES).some((dictionary) => Object.hasOwn(dictionary, key));
}

export function translatorFor(header: string | undefined): Translate {
  return translator(languageFrom(header));
}

export function htmlLang(header: string | undefined): string {
  return languageFrom(header);
}
