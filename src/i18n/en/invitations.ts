import { formatNumber } from "./de.ts";

const invites = (n: number) => (n === 1 ? "1 invitation" : `${formatNumber(n)} invitations`);

export const INVITATIONS = {
  title: "Invitations",
  refresh: "Refresh",
  refreshing: "Refreshing …",
  loading: "Loading invitations …",
  retry: "Try again",
  cancel: "Cancel",
  nothing: "–",

  // Access mode
  modeTitle: "Access to Hafenkrone",
  modeClosed: "Invitation only",
  modeOpen: "Open to everyone",
  modeClosedDesc:
    "New visitors need a valid invitation link or code. Existing Captain’s Accounts can still sign in.",
  modeOpenDesc: "Anyone can try Hafenkrone without an invitation and create their own account.",
  switchToOpen: "Open access",
  switchToClosed: "Switch to invitations",
  confirmOpenTitle: "Open access to everyone?",
  confirmOpenBody:
    "Anyone will then be able to play and create an account without an invitation. Existing invitations and accounts will be kept.",
  confirmOpenAction: "Yes, open access",
  confirmClosedTitle: "Switch to invitation-only access?",
  confirmClosedBody:
    "Guests without an invitation will need a code at their next online check. Existing accounts and invited guests keep their access. Offline play is possible for up to seven days.",
  confirmClosedAction: "Yes, invitation only",
  modeSavedClosed: "Access is now set to “Invitation only”.",
  modeSavedOpen: "Access is now open to everyone.",

  // Create form
  createTitle: "Issue a new invitation",
  createNote:
    "Each code works once. It lets a guest play in the same browser for up to 30 days and create an account.",
  labelField: "Note (optional)",
  labelPlaceholder: "e.g. name or playtest group",
  labelCount: (n: number, max: number) => `${formatNumber(n)} / ${formatNumber(max)} characters`,
  daysField: "Time to redeem",
  days: {
    1: "1 day",
    7: "7 days",
    30: "30 days",
  },
  createAction: "Create invitation",
  creating: "Creating …",
  createdStatus: "Invitation created. Copy the link or code now.",

  // One-time secret display
  secretTitle: "Invitation ready: visible only now",
  secretWarning:
    "For security, the link and code are shown only this once. You can’t retrieve them after hiding them, refreshing or switching tabs.",
  secretFor: (label: string) => `Note: ${label}`,
  linkLabel: "Invitation link",
  codeLabel: "Invitation code",
  copyLink: "Copy link",
  copyCode: "Copy code",
  copiedLink: "Invitation link copied.",
  copiedCode: "Invitation code copied.",
  copyFallback:
    "Automatic copying isn’t available. The text is selected, so you can copy it yourself (⌘C / Ctrl+C).",
  dismissSecret: "Hide",

  // Overview, conversion stats and graphs
  overview: "Invitations at a glance",
  scope: (total: number) =>
    total === 0
      ? "No invitations issued yet."
      : `${invites(total)} in this report. Days are counted in UTC.`,
  few: "Fewer than five invitations are hardly enough for a reliable trend.",
  of: (n: number, total: number) => `${formatNumber(n)} of ${formatNumber(total)}`,
  tiles: {
    issued: "Issued",
    issuedNote: (open: number, closedUnused: number) =>
      `${formatNumber(open)} open, ${formatNumber(closedUnused)} ended unused`,
    redeemed: "Redeemed",
    redeemedNote: (pct: string) => `${pct} of all invitations used`,
    redeemedEmpty: "no invitations issued yet",
    guests: "Valid guest access",
    guestsNote: "within the 30-day period",
    registered: "Account created",
    registeredNote: (ofRedeemed: string, ofIssued: string) =>
      `${ofRedeemed} of those redeemed (${ofIssued} overall)`,
    registeredEmpty: "none redeemed yet",
  },

  funnelTitle: "From invitation to account",
  funnelNote: "From being issued and redeemed to a permanent Captain’s Account.",
  funnelSteps: {
    issued: "Issued",
    redeemed: "Redeemed",
    registered: "Account created",
  },
  funnelReading: {
    none: "This shows how many guests create an account.",
    waiting: (open: number) =>
      open === 1
        ? "1 invitation is still waiting to be redeemed."
        : `${formatNumber(open)} invitations are still waiting to be redeemed.`,
    noRedeemed: "No invitations have been redeemed so far.",
    activeGuests: (guests: number, registered: number) =>
      `${guests === 1 ? "1 guest still has" : `${formatNumber(guests)} guests still have`} guest access. ${
        registered === 1 ? "1 person has" : `${formatNumber(registered)} people have`
      } already created an account.`,
    settled: (registered: number, redeemed: number) =>
      `${formatNumber(registered)} of ${formatNumber(redeemed)} redeemed invitations led to an account.`,
  },
  timingRedeem: (duration: string) => `Typical time to redeem: ${duration}`,
  timingRegister: (duration: string) => `Typical time from guest to account: ${duration}`,

  breakdownTitle: "Breakdown by status",
  breakdownNote: "Current status of all invitations issued.",
  breakdownAlt: (summary: string) => `Breakdown of invitations by status: ${summary}`,
  breakdownLabels: {
    registered: "Account created",
    guest_active: "Valid guest access",
    open: "Open",
    guest_ended: "Guest period ended",
    unused_ended: "Ended unused",
  },

  chartTitle: "The last 28 days",
  chartNote: "Events per UTC day: created, redeemed and registered as an account.",
  chartEmpty: "There have been no invitation events in the last 28 days.",
  chartAlt: (max: number, created: number, redeemed: number, registered: number) =>
    `History over 28 days: ${formatNumber(created)} created, ${formatNumber(redeemed)} redeemed, ${formatNumber(registered)} registered. Highest value in one day: ${formatNumber(max)}.`,
  chartDay: (day: string, created: number, redeemed: number, registered: number) =>
    `${day}: ${formatNumber(created)} created, ${formatNumber(redeemed)} redeemed, ${formatNumber(registered)} registered`,
  series: {
    created: "Created",
    redeemed: "Redeemed",
    registered: "Registered",
  },
  today: "Today",

  // List
  listTitle: "Invitation list",
  listNote:
    "Newest invitations first. Entries disappear 90 days after expiry, withdrawal or registration.",
  filters: {
    all: "All",
    open: "Open",
    guest: "Valid guest access",
    registered: "Registered",
    ended: "Ended",
  },
  emptyAll: "No invitations yet. Create your first one above.",
  emptyFilter: "There are no invitations in this view.",
  untitled: "No note",
  states: {
    open: "Open",
    guest_active: "Guest access valid",
    registered: "Account created",
    expired: "Expired",
    revoked: "Withdrawn",
    guest_expired: "Guest period expired",
    guest_revoked: "Guest access ended",
  },
  meta: {
    created: (date: string) => `Created ${date}`,
    expiresAt: (date: string, remaining: string) => `Valid until ${date} (${remaining})`,
    expiredAt: (date: string) => `Expired on ${date}`,
    redeemedAt: (date: string) => `Redeemed ${date}`,
    guestUntil: (date: string, remaining: string) => `Guest access until ${date} (${remaining})`,
    guestExpiredAt: (date: string) => `Guest period ended ${date}`,
    revokedAt: (date: string) => `Ended ${date}`,
    registeredAt: (date: string) => `Account since ${date}`,
    accountName: (name: string) => `Account: ${name}`,
    accountFallback: "Captain’s Account active",
    registeredProtected: "Permanent account, cannot be withdrawn",
  },
  remainingDays: (days: number) => (days === 1 ? "1 day left" : `${formatNumber(days)} days left`),
  remainingHours: (hours: number) => (hours <= 1 ? "under 1 hr left" : `${formatNumber(hours)} hrs left`),
  durationDays: (days: number) => (days === 1 ? "1 day" : `${formatNumber(days)} days`),
  durationHours: (hours: number) => (hours === 1 ? "1 hr" : `${formatNumber(hours)} hrs`),
  durationMinutes: (minutes: number) => (minutes <= 1 ? "under 1 min" : `${formatNumber(minutes)} min`),

  // Revoke + confirmation
  revokeOpen: "Withdraw",
  revokeGuest: "End guest access",
  confirmRevokeOpenTitle: "Withdraw unused invitation?",
  confirmRevokeOpenBody: "The link and code will stop working immediately and can no longer be redeemed.",
  confirmRevokeOpenAction: "Withdraw now",
  confirmRevokeGuestTitle: "End guest access early?",
  confirmRevokeGuestBody:
    "The invitation will stop being valid at the next online check. While the harbour is open, the guest can carry on playing. Offline play is possible for up to seven days.",
  confirmRevokeGuestAction: "End guest access",
  revokedOpenStatus: "Invitation withdrawn.",
  revokedGuestStatus: "Guest access ended.",

  more: (n: number) => `Show ${n === 1 ? "1 more invitation" : `${formatNumber(n)} more invitations`}`,

  // Errors
  errorLoad: "The invitations couldn’t be loaded. Check your connection and try again.",
  errorRefresh: "Refresh failed. You’re still seeing the last version loaded.",
  errorAction: "That didn’t work. The current status is still shown. Please try again.",
};
