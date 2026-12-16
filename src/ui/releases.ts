import { region } from "../i18n/locale.ts";
import { NEWS, releases, type Release } from "../i18n/releases.ts";
import { escapeHtml } from "./format.ts";
import { icon } from "./icons.ts";

const current = releases[0].version;
const storageKey = "hafenkrone.releases.read";
const date = new Intl.DateTimeFormat(region, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// A first visit highlights just the current issue. After a gap, expand every
// release since the last one read, even if several updates arrived overnight.
export function unreadCount(lastRead: string | null, history: readonly Release[] = releases) {
  const index = history.findIndex(entry => entry.version === lastRead);
  return index < 0 ? 1 : index;
}

export class ReleaseHistory {
  private seen = false;

  unread() {
    if (this.seen) return 0;
    try {
      return unreadCount(localStorage.getItem(storageKey));
    } catch {
      return 1;
    }
  }

  open() {
    const unread = this.unread();
    this.seen = true;
    try {
      localStorage.setItem(storageKey, current);
    } catch {
      // The session still remembers the visit when storage is disabled.
    }
    return unread;
  }
}

const badge = `<span class="news-badge">${NEWS.badge}</span>`;

export function newsLink(unread: number) {
  const engine = import.meta.env.MODE === "rust"
    ? `<b data-renderer>${document.documentElement.dataset.renderer ?? "WebGL"}</b><br>` : "";
  return `<button class="news-link" data-action="open-modal" data-modal="releases" aria-haspopup="dialog">
    ${icon("book")}<strong>${NEWS.title}</strong>${unread ? badge : ""}
    <span class="news-version">${engine}v${current}</span>${icon("chevronRight")}</button>`;
}

function issue(entry: Release, index: number, unread: number) {
  const label = entry.version.includes("-") ? NEWS.preview : index === 0 ? NEWS.current : "";
  const stamp = entry.date
    ? `<time datetime="${entry.date}">${date.format(new Date(entry.date))}</time>` : "";
  const changes = entry.changes.map(([glyph, title, copy]) =>
    `<li>${icon(glyph)}<div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(copy)}</p></div></li>`).join("");
  return `<details class="news-issue"${!index || index < unread ? " open" : ""}>
    <summary>
      <img alt="" src="/sprites/${entry.art}.webp">
      <span class="news-heading">
        <span class="news-meta">${label ? label + " · " : ""}v${entry.version}</span>
        <strong>${escapeHtml(entry.title)}</strong>
        ${stamp}
      </span>
      ${index < unread ? badge : ""}${icon("chevronDown")}
    </summary>
    <ul>${changes}</ul>
  </details>`;
}

export function newsBody(unread: number) {
  return `${issue(releases[0], 0, unread)}
    <details class="news-help">
      <summary>${icon("info")}<strong>${NEWS.updates}</strong>${icon("chevronDown")}</summary>
      <ol>${NEWS.steps.map(([glyph, copy]) => `<li>${icon(glyph)}<p>${copy}</p></li>`).join("")}</ol>
    </details>
    <h3>${NEWS.earlier}</h3>
    ${releases.slice(1).map((entry, i) => issue(entry, i + 1, unread)).join("")}`;
}
