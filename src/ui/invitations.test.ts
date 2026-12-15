import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvitationReport } from "../account/invitations.ts";
import { ApiError, type User } from "../account/profile.ts";
import {
  buildInviteLink,
  canRevokeInvitation,
  classifyInvitation,
  computeInvitationStats,
  DAY_MS,
  GUEST_DURATION_MS,
  HOUR_MS,
  MAX_INVITE_LABEL,
  mountInvitations,
  normalizeInviteLabel,
  renderInvitationsView,
  type Invitation,
  type InvitationsViewState,
} from "./invitations.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const ADMIN_USER: User = { id: "admin-1", name: "Niklas", admin: true };

function invite(id: string, patch: Partial<Invitation> = {}): Invitation {
  return {
    id,
    label: "",
    created: NOW - 2 * DAY_MS,
    expires: NOW + 5 * DAY_MS,
    redeemed: null,
    revoked: null,
    registered: null,
    name: null,
    ...patch,
  };
}

function makeReport(invitations: Invitation[], patch: Partial<InvitationReport> = {}): InvitationReport {
  return { closed: true, now: NOW, invitations, ...patch };
}

function baseUi(patch: Partial<InvitationsViewState> = {}): InvitationsViewState {
  return {
    busy: false,
    error: null,
    status: null,
    filter: "all",
    draftLabel: "",
    draftDays: 7,
    confirm: null,
    secret: null,
    origin: "https://hafenkrone.heer.family",
    ...patch,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Minimal HTML element stub for exercising mountInvitations in Vitest's node environment. */
class FakeNode {
  attrs: Record<string, string> = {};
  value = "";
  name = "";
  disabled = false;
  checked = false;
  textContent = "";
  focused = false;
  selected = false;
  selectionRange: [number, number] | null = null;
  classes = new Set<string>();
  classList = {
    toggle: (cls: string, force?: boolean) => {
      if (force === undefined) {
        if (this.classes.has(cls)) this.classes.delete(cls);
        else this.classes.add(cls);
      } else if (force) this.classes.add(cls);
      else this.classes.delete(cls);
    },
  };
  constructor(
    public tagName: string,
    attrs: Record<string, string> = {},
  ) {
    this.attrs = attrs;
    this.value = attrs.value ?? "";
    this.name = attrs.name ?? "";
    this.disabled = "disabled" in attrs;
    this.checked = "checked" in attrs;
  }
  hasAttribute(name: string) {
    return Object.hasOwn(this.attrs, name);
  }
  getAttribute(name: string) {
    return Object.hasOwn(this.attrs, name) ? this.attrs[name]! : null;
  }
  closest(selector: string): FakeNode | null {
    return selector
      .split(",")
      .map((s) => s.trim())
      .some((part) => this.matches(part))
      ? this
      : null;
  }
  matches(selector: string): boolean {
    if (selector === "button") return this.tagName === "BUTTON";
    const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(selector);
    if (attrMatch) {
      const [, attr, val] = attrMatch;
      if (!Object.hasOwn(this.attrs, attr!)) return false;
      return val === undefined || this.attrs[attr!] === val;
    }
    return false;
  }
  focus() {
    this.focused = true;
  }
  select() {
    this.selected = true;
  }
  setSelectionRange(start: number, end: number) {
    this.selectionRange = [start, end];
  }
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const [, key, val] = match;
    attrs[key!] = (val ?? "")
      .replaceAll("&quot;", '"')
      .replaceAll("&gt;", ">")
      .replaceAll("&lt;", "<")
      .replaceAll("&amp;", "&");
  }
  return attrs;
}

class FakePanel {
  isConnected = true;
  private _html = "";
  private nodes: FakeNode[] = [];
  onclick: ((e: unknown) => void) | null = null;
  onsubmit: ((e: unknown) => void) | null = null;
  oninput: ((e: unknown) => void) | null = null;
  onchange: ((e: unknown) => void) | null = null;

  get innerHTML() {
    return this._html;
  }
  set innerHTML(html: string) {
    this._html = html;
    this.nodes = [];
    const tagRe = /<(button|input|form|span|p)\b([^>]*)>/gi;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(html)) !== null) {
      this.nodes.push(new FakeNode(m[1]!.toUpperCase(), parseAttributes(m[2]!)));
    }
  }

  querySelector<T = FakeNode>(selector: string): T | null {
    if (selector === 'input[name="invite-days"]:checked') {
      return (this.nodes.find((n) => n.tagName === "INPUT" && n.name === "invite-days" && n.checked) ?? null) as T | null;
    }
    return (this.nodes.find((n) => n.matches(selector)) ?? null) as T | null;
  }

  click(selector: string) {
    const target = this.querySelector(selector);
    if (!target) throw new Error(`Element not found for click: ${selector}`);
    this.onclick?.({ target });
  }

  submit() {
    const form = this.querySelector("[data-invite-form]");
    if (!form) throw new Error("Create form not found");
    this.onsubmit?.({ target: form, preventDefault() {} });
  }

  inputLabel(value: string) {
    const input = this.querySelector("[data-invite-label]");
    if (!input) throw new Error("Label input not found");
    input.value = value;
    this.oninput?.({ target: input });
  }

  chooseDays(days: 1 | 7 | 30) {
    for (const node of this.nodes) {
      if (node.tagName === "INPUT" && node.name === "invite-days") {
        node.checked = node.value === String(days);
      }
    }
    const chosen = this.querySelector('input[name="invite-days"]:checked');
    if (chosen) this.onchange?.({ target: chosen });
  }
}

describe("invitation lifecycle classification and rules", () => {
  it("classifies every lifecycle state and honors expiration and 30-day guest rules", () => {
    const open = invite("open", { expires: NOW + DAY_MS });
    const expired = invite("expired", { expires: NOW });
    const revoked = invite("revoked", { revoked: NOW - HOUR_MS });
    // Invite expiration only applies to unredeemed invitations: an active guest stays active even past `expires`.
    const guestActive = invite("guest-active", {
      created: NOW - 10 * DAY_MS,
      expires: NOW - 9 * DAY_MS,
      redeemed: NOW - 5 * DAY_MS,
    });
    const guestExpired = invite("guest-expired", {
      created: NOW - 40 * DAY_MS,
      expires: NOW - 39 * DAY_MS,
      redeemed: NOW - GUEST_DURATION_MS,
    });
    const guestRevoked = invite("guest-revoked", {
      redeemed: NOW - 2 * DAY_MS,
      revoked: NOW - HOUR_MS,
    });
    // Registered accounts never expire and cannot be revoked.
    const registered = invite("registered", {
      created: NOW - 60 * DAY_MS,
      expires: NOW - 59 * DAY_MS,
      redeemed: NOW - 50 * DAY_MS,
      registered: NOW - 45 * DAY_MS,
      name: "Kapitänin Lena",
    });

    expect(classifyInvitation(open, NOW)).toBe("open");
    expect(classifyInvitation(expired, NOW)).toBe("expired");
    expect(classifyInvitation(revoked, NOW)).toBe("revoked");
    expect(classifyInvitation(guestActive, NOW)).toBe("guest_active");
    expect(classifyInvitation(guestExpired, NOW)).toBe("guest_expired");
    expect(classifyInvitation(guestRevoked, NOW)).toBe("guest_revoked");
    expect(classifyInvitation(registered, NOW)).toBe("registered");

    expect(canRevokeInvitation(open, NOW)).toBe(true);
    expect(canRevokeInvitation(guestActive, NOW)).toBe(true);
    expect(canRevokeInvitation(expired, NOW)).toBe(false);
    expect(canRevokeInvitation(revoked, NOW)).toBe(false);
    expect(canRevokeInvitation(guestExpired, NOW)).toBe(false);
    expect(canRevokeInvitation(guestRevoked, NOW)).toBe(false);
    expect(canRevokeInvitation(registered, NOW)).toBe(false);
  });

  it("normalizes optional labels to max 48 trimmed characters and builds invite links", () => {
    expect(normalizeInviteLabel("   ")).toBe("");
    expect(normalizeInviteLabel("  Spielrunde Nord  ")).toBe("Spielrunde Nord");
    expect(normalizeInviteLabel(`  ${"x".repeat(60)}  `)).toHaveLength(MAX_INVITE_LABEL);
    expect(buildInviteLink("ABCD-1234", "https://hafenkrone.heer.family")).toBe(
      "https://hafenkrone.heer.family/#invite=ABCD-1234",
    );
  });
});

describe("conversion statistics and 28-day graph", () => {
  it("computes funnel conversion rates, medians, and 28-day UTC buckets", () => {
    const report = makeReport([
      invite("i1", {
        created: NOW - 10 * DAY_MS,
        redeemed: NOW - 9 * DAY_MS,
        registered: NOW - 7 * DAY_MS,
        name: "Maren",
      }),
      invite("i2", {
        created: NOW - 5 * DAY_MS,
        redeemed: NOW - 2 * DAY_MS,
        registered: NOW - 1 * DAY_MS,
        name: "Timo",
      }),
      invite("i3", {
        created: NOW - 3 * DAY_MS,
        expires: NOW - 2 * DAY_MS,
        redeemed: NOW - 2 * DAY_MS,
      }),
      invite("i4", { created: NOW - 1 * DAY_MS, expires: NOW + 6 * DAY_MS }),
      invite("i5", { created: NOW - 40 * DAY_MS, expires: NOW - 33 * DAY_MS }),
    ]);

    const stats = computeInvitationStats(report);
    expect(stats.issued).toBe(5);
    expect(stats.redeemed).toBe(3);
    expect(stats.registered).toBe(2);
    expect(stats.activeGuests).toBe(1);
    expect(stats.counts.open).toBe(1);
    expect(stats.counts.expired).toBe(1);
    expect(stats.redeemRate).toBeCloseTo(3 / 5);
    expect(stats.registerOfRedeemedRate).toBeCloseTo(2 / 3);
    expect(stats.registerOfIssuedRate).toBeCloseTo(2 / 5);
    // Durations to redeem: 1d, 3d, 1d -> median 1d; to register: 2d, 1d -> median 1.5d
    expect(stats.medianToRedeemMs).toBe(DAY_MS);
    expect(stats.medianToRegisterMs).toBe(1.5 * DAY_MS);
    expect(stats.series).toHaveLength(28);
    // i5 was created 40 days ago so it is outside the 28-day window.
    expect(stats.totals28).toEqual({ created: 4, redeemed: 3, registered: 2 });
    expect(stats.maxDayValue).toBe(2);
  });

  it("renders required attributes, escapes untrusted strings, and omits revoke on registered accounts", () => {
    const report = makeReport([
      invite("open-1", { label: `<script>alert(1)</script>` }),
      invite("guest-1", { label: "Gasttest", redeemed: NOW - DAY_MS, expires: NOW - 2 * DAY_MS }),
      invite("reg-1", {
        label: "Freundin",
        redeemed: NOW - 5 * DAY_MS,
        registered: NOW - 4 * DAY_MS,
        name: `<b>"Käptn&Co"</b>`,
      }),
    ]);

    const html = renderInvitationsView(
      report,
      baseUi({
        secret: { code: `CODE"<>1`, label: "<b>Neu</b>", id: "open-1", feedback: null, feedbackKind: "ok" },
      }),
    );

    expect(html).toContain("data-invite-create");
    expect(html).toContain("data-invite-label");
    expect(html).toContain("data-invite-mode");
    expect(html).toContain("data-invite-link");
    expect(html).toContain('value="https://hafenkrone.heer.family/#invite=CODE&quot;&lt;&gt;1"');
    expect(html).toContain('data-invite-revoke="open-1"');
    expect(html).toContain('data-invite-revoke="guest-1"');
    expect(html).not.toContain('data-invite-revoke="reg-1"');
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;&quot;Käptn&amp;Co&quot;&lt;/b&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html.match(/class="invite-day-col/g)).toHaveLength(28);
  });
});

describe("mountInvitations interactive workflows", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const docListeners = new Map<string, Set<() => void>>();
  const winListeners = new Map<string, Set<() => void>>();
  let docHidden = false;
  let execCommandResult = false;
  const execCommandSpy = vi.fn(() => execCommandResult);
  let clipboardWrite: ReturnType<typeof vi.fn> | undefined;

  beforeEach(() => {
    fetchMock.mockReset();
    docListeners.clear();
    winListeners.clear();
    docHidden = false;
    execCommandResult = false;
    execCommandSpy.mockClear();
    clipboardWrite = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("location", { origin: "https://hafenkrone.heer.family" });
    vi.stubGlobal("navigator", { clipboard: { writeText: clipboardWrite } });
    vi.stubGlobal("document", {
      get hidden() {
        return docHidden;
      },
      execCommand: execCommandSpy,
      addEventListener: (type: string, fn: () => void) => {
        const set = docListeners.get(type) ?? new Set();
        set.add(fn);
        docListeners.set(type, set);
      },
      removeEventListener: (type: string, fn: () => void) => {
        docListeners.get(type)?.delete(fn);
      },
    });
    vi.stubGlobal("window", {
      addEventListener: (type: string, fn: () => void) => {
        const set = winListeners.get(type) ?? new Set();
        set.add(fn);
        winListeners.set(type, set);
      },
      removeEventListener: (type: string, fn: () => void) => {
        winListeners.get(type)?.delete(fn);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates an invite, displays one-time link & code, handles clipboard and manual fallback copy, and clears secret on refresh/hide", async () => {
    const initial = makeReport([]);
    const afterCreate = {
      ...makeReport([invite("inv-new", { label: "Familie Nord", created: NOW, expires: NOW + 30 * DAY_MS })]),
      code: "HAFEN-7742",
    };
    fetchMock
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json(afterCreate))
      .mockResolvedValueOnce(Response.json(makeReport(afterCreate.invitations)));

    const panel = new FakePanel();
    const denied = vi.fn<(error: unknown) => boolean>(() => false);
    mountInvitations(panel as unknown as HTMLElement, ADMIN_USER, denied);
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/admin/invitations");
    expect(panel.innerHTML).toContain("data-invite-create");

    panel.inputLabel("  Familie Nord  ");
    panel.chooseDays(30);
    panel.submit();
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      op: "create",
      label: "Familie Nord",
      days: 30,
    });
    expect(panel.querySelector("[data-invite-link]")?.value).toBe("https://hafenkrone.heer.family/#invite=HAFEN-7742");
    expect(panel.querySelector("[data-invite-code]")?.value).toBe("HAFEN-7742");

    // Copy link succeeds via Clipboard API
    panel.click('[data-invite-copy="link"]');
    await flush();
    expect(clipboardWrite).toHaveBeenCalledWith("https://hafenkrone.heer.family/#invite=HAFEN-7742");
    expect(panel.querySelector("[data-invite-copy-feedback]")?.textContent).toContain("kopiert");

    // Fallback when Clipboard API rejects and execCommand succeeds
    clipboardWrite?.mockRejectedValueOnce(new Error("denied"));
    execCommandResult = true;
    panel.click('[data-invite-copy="code"]');
    await flush();
    expect(execCommandSpy).toHaveBeenCalledWith("copy");
    expect(panel.querySelector("[data-invite-copy-feedback]")?.textContent).toContain("kopiert");

    // Fallback when Clipboard API rejects and execCommand also fails -> input selected + manual guidance
    clipboardWrite?.mockRejectedValueOnce(new Error("denied"));
    execCommandResult = false;
    panel.click('[data-invite-copy="code"]');
    await flush();
    const codeInput = panel.querySelector("[data-invite-code]");
    expect(codeInput?.selected).toBe(true);
    expect(codeInput?.focused).toBe(true);
    expect(panel.querySelector("[data-invite-copy-feedback]")?.textContent).toContain("manuell");

    // Refresh clears the sensitive one-time secret
    panel.click("[data-invite-refresh]");
    await flush();
    expect(panel.querySelector("[data-invite-link]")).toBeNull();
    expect(panel.innerHTML).not.toContain("HAFEN-7742");

    // Visibility hidden also clears a sensitive code immediately
    fetchMock.mockResolvedValueOnce(Response.json(afterCreate));
    panel.submit();
    await flush();
    expect(panel.innerHTML).toContain("HAFEN-7742");
    docHidden = true;
    for (const fn of docListeners.get("visibilitychange") ?? []) fn();
    expect(panel.innerHTML).not.toContain("HAFEN-7742");

    // pagehide also clears a sensitive code immediately
    docHidden = false;
    fetchMock.mockResolvedValueOnce(Response.json(afterCreate));
    panel.submit();
    await flush();
    expect(panel.innerHTML).toContain("HAFEN-7742");
    for (const fn of winListeners.get("pagehide") ?? []) fn();
    expect(panel.innerHTML).not.toContain("HAFEN-7742");
  });

  it("requires confirmation for mode toggle and revoke, and keeps dashboard usable on errors", async () => {
    const openInv = invite("inv-open", { label: "Testgast" });
    const guestInv = invite("inv-guest", { label: "Aktiv", redeemed: NOW - DAY_MS });
    const initial = makeReport([openInv, guestInv], { closed: true });
    const afterMode = makeReport([openInv, guestInv], { closed: false });
    const afterRevoke = makeReport(
      [openInv, { ...guestInv, revoked: NOW }],
      { closed: false },
    );

    fetchMock
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(new Response("err", { status: 500 }))
      .mockResolvedValueOnce(Response.json(afterMode))
      .mockResolvedValueOnce(Response.json(afterRevoke));

    const panel = new FakePanel();
    const denied = vi.fn<(error: unknown) => boolean>(() => false);
    mountInvitations(panel as unknown as HTMLElement, ADMIN_USER, denied);
    await flush();

    // Clicking mode toggle does NOT POST until confirmed
    panel.click("[data-invite-mode]");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(panel.querySelector("[data-invite-confirm]")).not.toBeNull();

    // First confirm fails with 500 -> dashboard stays usable and shows error alert
    panel.click("[data-invite-confirm]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(panel.innerHTML).toContain('role="alert"');
    expect(panel.innerHTML).toContain("Testgast");
    expect(panel.querySelector("[data-invite-confirm]")).not.toBeNull();

    // Retry confirm succeeds
    panel.click("[data-invite-confirm]");
    await flush();
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({ op: "mode", closed: false });
    expect(panel.innerHTML).toContain("Offen für alle");
    expect(panel.querySelector("[data-invite-confirm]")).toBeNull();

    // Revoking active guest also requires confirmation
    panel.click('[data-invite-revoke="inv-guest"]');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(panel.querySelector("[data-invite-confirm]")).not.toBeNull();

    panel.click("[data-invite-confirm]");
    await flush();
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({ op: "revoke", id: "inv-guest" });
    expect(panel.querySelector('[data-invite-revoke="inv-guest"]')).toBeNull();
    expect(panel.innerHTML).toContain("Gastzugang beendet");
  });

  it("delegates 401/403/428 errors to denied() and ignores stale responses on re-mount", async () => {
    let resolveFirst!: (res: Response) => void;
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveFirst = r; }))
      .mockResolvedValueOnce(Response.json(makeReport([invite("fresh", { label: "Aktuell" })])));

    const panel = new FakePanel();
    const denied = vi.fn<(error: unknown) => boolean>(() => false);
    mountInvitations(panel as unknown as HTMLElement, ADMIN_USER, denied);
    mountInvitations(panel as unknown as HTMLElement, ADMIN_USER, denied);
    await flush();
    expect(panel.innerHTML).toContain("Aktuell");

    // Stale first response arrives late and must be ignored.
    resolveFirst(Response.json(makeReport([invite("stale", { label: "Veraltet" })])));
    await flush();
    expect(panel.innerHTML).toContain("Aktuell");
    expect(panel.innerHTML).not.toContain("Veraltet");

    // Denied auth error on refresh delegates to denied() and stops.
    fetchMock.mockResolvedValueOnce(new Response("denied", { status: 403 }));
    denied.mockReturnValueOnce(true);
    panel.click("[data-invite-refresh]");
    await flush();
    expect(denied).toHaveBeenCalledTimes(1);
    expect(denied.mock.calls[0]?.[0]).toBeInstanceOf(ApiError);
  });

  it("filters invitations, prevents overlapping mutations, and clears secret when its invite is revoked", async () => {
    let resolveCreate!: (res: Response) => void;
    const regInv = invite("reg-1", { redeemed: NOW - 4 * DAY_MS, registered: NOW - 3 * DAY_MS, name: "Hanna" });
    const createdInv = invite("new-1", { label: "Neu", created: NOW, expires: NOW + 7 * DAY_MS });
    fetchMock
      .mockResolvedValueOnce(Response.json(makeReport([regInv])))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveCreate = r; }))
      .mockResolvedValueOnce(Response.json(makeReport([regInv, { ...createdInv, revoked: NOW }])));

    const panel = new FakePanel();
    const denied = vi.fn<(error: unknown) => boolean>(() => false);
    mountInvitations(panel as unknown as HTMLElement, ADMIN_USER, denied);
    await flush();

    // Filter to registered only
    panel.click('[data-invite-filter="registered"]');
    expect(panel.innerHTML).toContain("Hanna");
    panel.click('[data-invite-filter="open"]');
    expect(panel.innerHTML).toContain("keine Einladungen");

    // Submit twice while pending -> only one POST sent
    panel.inputLabel("Neu");
    panel.submit();
    panel.submit();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    resolveCreate(Response.json({ ...makeReport([regInv, createdInv]), code: "ONCE-9999" }));
    await flush();
    expect(panel.innerHTML).toContain("ONCE-9999");

    // Revoking the newly created invite clears its one-time secret
    panel.click('[data-invite-revoke="new-1"]');
    panel.click("[data-invite-confirm]");
    await flush();
    expect(panel.innerHTML).not.toContain("ONCE-9999");
    expect(panel.innerHTML).toContain("Einladung zurückgezogen");
  });
});
