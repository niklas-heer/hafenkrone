// The registry is shared by the picker, build checks and catalogue generator.
// Codes also name the translation and voice directories.
export const languages = {
  de: { name: "Deutsch", region: "de-DE", play: "Auf Deutsch spielen" },
  en: { name: "English", region: "en-GB", play: "Play in English" },
} as const;

export type Language = keyof typeof languages;
export const languageCodes = Object.keys(languages) as Language[];
export const languageKey = "hafenkrone.language";

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}

/** German lives at `/`, every other language at `/<code>/`. */
export const pagePath = (code: Language) => code === "de" ? "/" : `/${code}/`;
export const manifestPath = (code: Language) => code === "de" ? "/manifest.webmanifest" : `/manifest.${code}.webmanifest`;

export function pathLanguage(path: string): Language | undefined {
  const code = path.split("/")[1];
  return isLanguage(code) ? code : undefined;
}

/**
 * A link decides first: `?lang=`, then an address such as `/en/`. The language saved on
 * the device comes next, then German. An installed game always starts at the address it
 * was installed from, so there the saved language comes before the address.
 */
export function resolveLanguage(search: string, saved?: string | null, path = "/", installed = false): Language {
  const address = pathLanguage(path);
  const [first, second] = installed ? [saved, address] : [address, saved];
  return [new URLSearchParams(search).get("lang"), first, second].find(isLanguage) ?? "de";
}

/** The language to offer a newcomer. A browser without any of ours gets English. */
export function preferredLanguage(wanted: readonly string[] = navigator.languages): Language {
  return wanted.map((tag) => tag.toLowerCase().split("-")[0]).find(isLanguage) ?? "en";
}

function initialLanguage(): Language {
  if (typeof window === "undefined") return "de";
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(languageKey); } catch { /* Private browsing. */ }
  const installed = !!window.matchMedia?.("(display-mode: standalone)").matches;
  return resolveLanguage(window.location.search, saved, window.location.pathname, installed);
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
