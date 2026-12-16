// The registry is shared by the picker, build checks and catalogue generator.
// Codes also name the translation and voice directories.
export const languages = {
  de: { name: "Deutsch", region: "de-DE" },
  en: { name: "English", region: "en-GB" },
} as const;

export type Language = keyof typeof languages;
export const languageCodes = Object.keys(languages) as Language[];
export const languageKey = "hafenkrone.language";

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}

export function resolveLanguage(search: string, saved?: string | null): Language {
  const requested = new URLSearchParams(search).get("lang");
  return isLanguage(requested) ? requested : isLanguage(saved) ? saved : "de";
}

function initialLanguage(): Language {
  if (typeof window === "undefined") return "de";
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(languageKey); } catch { /* Private browsing. */ }
  return resolveLanguage(window.location.search, saved);
}

export const language = initialLanguage();
export const region = languages[language].region;

// Keep IDs, tuple positions, formatter inputs and public types aligned. Only
// copy varies. The structural check also covers functions with literal results.
type Translation<T> =
  T extends string ? string :
  T extends (...args: infer Args) => infer R ? (...args: Args) => Translation<R> :
  T extends Date | Intl.DateTimeFormat ? T :
  T extends object ? { [K in keyof T]: Translation<T[K]> } : T;

export function catalogue<T>(packs: { de: T } & Record<Language, Translation<NoInfer<T>>>): T {
  return packs[language] as T;
}
