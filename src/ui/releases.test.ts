import { afterEach, describe, expect, it, vi } from "vitest";
import { NEWS, releases } from "../i18n/releases.ts";
import { newsBody, newsLink, ReleaseHistory, unreadCount } from "./releases.ts";

afterEach(() => vi.unstubAllGlobals());

describe("release notes", () => {
  it("highlights one issue on first use and includes each missed version after a gap", () => {
    const history = ["0.3.0", "0.2.1", "0.2.0", "0.1.0"].map(version => ({ ...releases[0], version }));
    expect(unreadCount(null, history)).toBe(1);
    expect(unreadCount("0.3.0", history)).toBe(0);
    expect(unreadCount("0.2.0", history)).toBe(2);
    expect(unreadCount("unexpected", history)).toBe(1);
    expect(newsBody(2).match(/class="news-issue" open/g)).toHaveLength(2);
  });

  it("shows a consistent version and keeps older notes available after reading", () => {
    const link = newsLink(0);
    expect(link).toContain(releases[0].version);
    expect(link).not.toContain("news-badge");
    expect(newsLink(1)).toContain("news-badge");
    const html = newsBody(0);
    for (const entry of releases) {
      expect(html).toContain(entry.version);
      expect(html).toContain(entry.title);
    }
    expect(html).toContain(NEWS.updates);
    expect(html.match(/class="news-issue" open/g)).toHaveLength(1);
  });

  it("remembers a visit across reloads without touching the game archive", () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    const first = new ReleaseHistory();
    expect(first.unread()).toBe(1);
    expect(stored.size).toBe(0);
    expect(first.open()).toBe(1);
    expect(stored.size).toBe(1);
    expect(new ReleaseHistory().unread()).toBe(0);
  });

  it("keeps the notes usable when browser storage is blocked", () => {
    vi.stubGlobal("localStorage", undefined);
    const history = new ReleaseHistory();
    expect(history.open()).toBe(1);
    expect(history.unread()).toBe(0);
  });
});
