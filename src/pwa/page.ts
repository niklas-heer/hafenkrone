// Writes what a visitor sees before any script runs: search engines, link
// previews and browsers without JavaScript. Only the build imports this file.
import { ENTRANCE } from "../i18n/de/entrance.ts";
import { PAGE as de } from "../i18n/de/page.ts";
import { PAGE as en } from "../i18n/en/page.ts";
import { languageCodes, languages, manifestPath, pagePath, type Language } from "../i18n/locale.ts";
import { gameOrigin } from "../site-events.ts";

export const sharePicture = { width: 1200, height: 630 };
const pages: Record<Language, typeof de> = { de, en };
const name = ENTRANCE.game;
/** The page for visitors whose language we do not have. */
const fallback: Language = "en";

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const address = (code: Language) => gameOrigin + pagePath(code);
const picture = (code: Language) => `${gameOrigin}/share/${code}.jpg`;
const locale = (code: Language) => languages[code].region.replace("-", "_");

function head(code: Language): string {
  const page = pages[code];
  const meta = (kind: "name" | "property", key: string, content: string | number) =>
    `<meta ${kind}="${key}" content="${escape(String(content))}" />`;
  const game = {
    "@context": "https://schema.org",
    "@type": ["VideoGame", "WebApplication"],
    name,
    url: address(code),
    description: page.description,
    image: picture(code),
    inLanguage: languageCodes,
    genre: "City builder",
    gamePlatform: "Web browser",
    playMode: "https://schema.org/SinglePlayer",
    applicationCategory: "GameApplication",
    browserRequirements: "JavaScript, WebGL 2 or WebGPU",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: 0, priceCurrency: "EUR" },
  };
  return [
    `<title>${escape(page.title)}</title>`,
    meta("name", "description", page.description),
    `<link rel="canonical" href="${address(code)}" />`,
    ...languageCodes.map((other) => `<link rel="alternate" hreflang="${other}" href="${address(other)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${address(fallback)}" />`,
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", name),
    meta("property", "og:locale", locale(code)),
    ...languageCodes.filter((other) => other !== code)
      .map((other) => meta("property", "og:locale:alternate", locale(other))),
    meta("property", "og:url", address(code)),
    meta("property", "og:title", page.shareTitle),
    meta("property", "og:description", page.shareText),
    meta("property", "og:image", picture(code)),
    meta("property", "og:image:width", sharePicture.width),
    meta("property", "og:image:height", sharePicture.height),
    meta("property", "og:image:alt", page.picture),
    meta("name", "twitter:card", "summary_large_image"),
    // A data block, not a script: browsers never run it, so the security policy allows it.
    `<script type="application/ld+json">${JSON.stringify(game).replaceAll("<", "\\u003c")}</script>`,
  ].join("\n    ");
}

function text(code: Language): string {
  return `<noscript>
      <h1>${name}</h1>
      ${pages[code].about.map((line) => `<p>${escape(line)}</p>`).join("\n      ")}
      ${languageCodes.filter((other) => other !== code)
        .map((other) => `<p><a href="${pagePath(other)}" hreflang="${other}" lang="${other}">${escape(pages[other].link)}</a></p>`)
        .join("\n      ")}
    </noscript>`;
}

/** The parts of the page that differ between languages. */
const parts = (code: Language) => [
  `<html lang="${code}">`,
  head(code),
  `<link rel="manifest" href="${manifestPath(code)}" />`,
  text(code),
];

function swap(html: string, from: string, to: string): string {
  if (html.split(from).length !== 2) throw Error("Expected once in the page: " + from.slice(0, 80));
  return html.replace(from, () => to);
}

/** Fills the German page from `index.html`. */
export function fillPage(html: string): string {
  return [["<!--page-head-->", head("de")], ["<!--page-text-->", text("de")], ["{{launchTitle}}", name]]
    .reduce((page, [slot, value]) => swap(page, slot!, value!), html);
}

/** Turns the finished German page into the same page in another language. */
export function translatePage(html: string, code: Language): string {
  const target = parts(code);
  return parts("de").reduce((page, part, i) => swap(page, part, target[i]!), html);
}
