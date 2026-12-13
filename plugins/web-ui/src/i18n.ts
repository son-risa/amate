import { ja } from "./i18n-ja.ts";

const DICTIONARIES: Record<string, Record<string, string>> = Object.assign(Object.create(null), { ja } satisfies Record<
  string,
  Record<string, string>
>);

const SOURCE_LANGUAGE = "en";
const SUPPORTED = new Set([SOURCE_LANGUAGE, ...Object.keys(DICTIONARIES)]);

let resolved: string | null = null;

function storedLanguage(): string | null {
  try {
    const store = (globalThis as { localStorage?: Storage }).localStorage;
    return typeof store?.getItem === "function" ? store.getItem("language") : null;
  } catch {
    return null;
  }
}

function inBrowser(): boolean {
  return typeof document !== "undefined";
}

function browserLanguage(): string | null {
  try {
    const owner = (globalThis as { document?: Document }).document?.defaultView;
    return owner?.navigator?.language ?? (globalThis as { navigator?: Navigator }).navigator?.language ?? null;
  } catch {
    return null;
  }
}

export function refreshLanguage(): void {
  resolved = null;
}

export function languageCode(requested: string | null | undefined): string {
  const code = requested?.trim().split("-")[0]?.toLowerCase() || SOURCE_LANGUAGE;
  return SUPPORTED.has(code) ? code : SOURCE_LANGUAGE;
}

function currentLanguage(): string {
  if (resolved !== null) return resolved;
  if (!inBrowser()) return SOURCE_LANGUAGE;
  resolved = languageCode(storedLanguage()?.trim() || browserLanguage());
  const root = (globalThis as { document?: Document }).document?.documentElement;
  if (root && root.lang !== resolved) root.lang = resolved;
  root?.style?.setProperty?.("--copied-label", JSON.stringify(cssContentLabel(resolved, "Copied")));
  return resolved;
}

function cssContentLabel(language: string, key: string): string {
  const dictionary = DICTIONARIES[language];
  return dictionary && Object.hasOwn(dictionary, key) ? dictionary[key]! : key;
}

export function locale(): string {
  const language = currentLanguage();
  const requested = browserLanguage();
  return requested && requested.split("-")[0]?.toLowerCase() === language ? requested : language;
}

export function brandName(doc: Document | undefined = (globalThis as { document?: Document }).document): string {
  if (!doc) return "QM";
  return doc.querySelector?.<HTMLMetaElement>('meta[name="brand-self-label"]')?.content || "QM";
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const dictionary = DICTIONARIES[currentLanguage()];
  const found = dictionary && Object.hasOwn(dictionary, key) ? dictionary[key]! : key;
  const brand = brandName();
  const text = brand === "QM" ? found : found.replace(/\bQM\b/g, () => brand);
  if (!vars) return text;
  return Object.entries(vars).reduce((s, [name, value]) => s.split(`{${name}}`).join(String(value)), text);
}

export function serverText(text: string): string {
  return t(text);
}

export function knownText(text: string): string {
  const dictionary = DICTIONARIES[currentLanguage()];
  return dictionary && Object.hasOwn(dictionary, text) ? t(text) : text;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === "language") refreshLanguage();
  });
}
