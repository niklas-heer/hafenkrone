import { language, languageCodes, languages, languageKey, isLanguage, pagePath, preferredLanguage, type Language } from "../i18n/locale.ts";
import { LANGUAGE as T } from "../i18n/language.ts";

export function languagePicker(inGame = false) {
  const options = languageCodes.map(code =>
    `<option value="${code}" lang="${code}"${code === language ? " selected" : ""}>${languages[code].name}</option>`
  ).join("");
  return `<label class="language-picker${inGame ? " language-settings" : ""}">
    <span>${T.label}${inGame ? `<small>${T.restart}</small>` : ""}</span>
    <span class="language-choice">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.25" ry="9.5"/><path d="M3 9h18M3 15h18"/>
      </svg>
      <select aria-label="${T.change}" data-language>${options}</select>
    </span>
  </label>`;
}

/** The same page in another language. Keeps options such as ?engine=. */
function languageUrl(code: Language): string {
  const search = new URLSearchParams(globalThis.location?.search);
  search.set("lang", code);
  return `${pagePath(code)}?${search}`;
}

/** Offers a newcomer the language their browser asks for. Never switches on its own. */
export function languageOffer(wanted = preferredLanguage()): string {
  return wanted === language ? "" :
    `<a class="title-offer" href="${languageUrl(wanted).replaceAll("&", "&amp;")}" lang="${wanted}" hreflang="${wanted}">${languages[wanted].play}</a>`;
}

// Restart the page so every formatter, canvas, menu and audio queue starts in
// the same language. The caller must finish saving before leaving a live game.
export function switchLanguage(value: string, invitation?: string | null) {
  if (!isLanguage(value) || value === language) return;
  const url = new URL(languageUrl(value), location.href);
  url.hash = location.hash;
  if (invitation) url.hash = new URLSearchParams({ invite: invitation }).toString();
  try { localStorage.setItem(languageKey, value); } catch { /* The URL works without storage. */ }
  location.replace(url.href);
}
