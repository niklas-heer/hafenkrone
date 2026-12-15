import { formatNumber } from "./de.ts";

const invites = (n: number) => (n === 1 ? "1 Einladung" : `${formatNumber(n)} Einladungen`);

export const INVITATIONS = {
  title: "Einladungen",
  refresh: "Aktualisieren",
  refreshing: "Aktualisiere …",
  loading: "Einladungen werden geladen …",
  retry: "Erneut versuchen",
  cancel: "Abbrechen",
  nothing: "–",

  // Access mode
  modeTitle: "Zugang zu Hafenkrone",
  modeClosed: "Nur mit Einladung",
  modeOpen: "Offen für alle",
  modeClosedDesc:
    "Neue Besucher brauchen einen gültigen Einladungslink oder Code. Bestehende Kapitänskonten können sich weiter anmelden.",
  modeOpenDesc: "Jeder kann Hafenkrone ohne Einladung ausprobieren und ein eigenes Konto anlegen.",
  switchToOpen: "Zugang öffnen",
  switchToClosed: "Auf Einladungen umstellen",
  confirmOpenTitle: "Zugang für alle öffnen?",
  confirmOpenBody:
    "Danach kann jeder ohne Einladung spielen und ein Konto anlegen. Bestehende Einladungen und Konten bleiben erhalten.",
  confirmOpenAction: "Ja, Zugang öffnen",
  confirmClosedTitle: "Auf geschlossenen Zugang umstellen?",
  confirmClosedBody:
    "Gäste ohne Einladung brauchen beim nächsten Online-Check einen Code. Bestehende Konten und eingeladene Gäste behalten ihren Zugang. Offline sind bis zu sieben Tage möglich.",
  confirmClosedAction: "Ja, nur mit Einladung",
  modeSavedClosed: "Zugang steht jetzt auf „Nur mit Einladung“.",
  modeSavedOpen: "Zugang ist jetzt für alle offen.",

  // Create form
  createTitle: "Neue Einladung ausstellen",
  createNote:
    "Jeder Code gilt einmal. Damit kann ein Gast im selben Browser bis zu 30 Tage spielen und ein Konto anlegen.",
  labelField: "Notiz (optional)",
  labelPlaceholder: "z. B. Name oder Spielrunde",
  labelCount: (n: number, max: number) => `${formatNumber(n)} / ${formatNumber(max)} Zeichen`,
  daysField: "Gültig bis zur Einlösung",
  days: {
    1: "1 Tag",
    7: "7 Tage",
    30: "30 Tage",
  },
  createAction: "Einladung erstellen",
  creating: "Erstelle …",
  createdStatus: "Einladung erstellt. Kopiere Link oder Code jetzt.",

  // One-time secret display
  secretTitle: "Einladung bereit – nur jetzt sichtbar",
  secretWarning:
    "Aus Sicherheitsgründen werden Link und Code nur dieses eine Mal angezeigt. Nach dem Ausblenden, Aktualisieren oder Tab-Wechsel sind sie nicht mehr abrufbar.",
  secretFor: (label: string) => `Notiz: ${label}`,
  linkLabel: "Einladungslink",
  codeLabel: "Einladungscode",
  copyLink: "Link kopieren",
  copyCode: "Code kopieren",
  copiedLink: "Einladungslink kopiert.",
  copiedCode: "Einladungscode kopiert.",
  copyFallback:
    "Automatisches Kopieren nicht möglich. Der Text ist markiert – kopiere ihn manuell (⌘C / Strg+C).",
  dismissSecret: "Ausblenden",

  // Overview, conversion stats and graphs
  overview: "Einladungen im Überblick",
  scope: (total: number) =>
    total === 0
      ? "Noch keine Einladungen ausgestellt."
      : `${invites(total)} im Bericht. Die Tage zählen nach UTC.`,
  few: "Für einen verlässlichen Trend reichen weniger als fünf Einladungen kaum aus.",
  of: (n: number, total: number) => `${formatNumber(n)} von ${formatNumber(total)}`,
  tiles: {
    issued: "Ausgestellt",
    issuedNote: (open: number, closedUnused: number) =>
      `${formatNumber(open)} offen, ${formatNumber(closedUnused)} ungenutzt beendet`,
    redeemed: "Eingelöst",
    redeemedNote: (pct: string) => `${pct} aller Einladungen genutzt`,
    redeemedEmpty: "noch keine Einladung ausgestellt",
    guests: "Gültige Gastzugänge",
    guestsNote: "im 30-Tage-Zeitraum",
    registered: "Konto angelegt",
    registeredNote: (ofRedeemed: string, ofIssued: string) =>
      `${ofRedeemed} der Eingelösten (${ofIssued} gesamt)`,
    registeredEmpty: "noch keine Einlösung",
  },

  funnelTitle: "Von der Einladung zum Konto",
  funnelNote: "Vom Ausstellen über die Einlösung bis zum dauerhaften Kapitänskonto.",
  funnelSteps: {
    issued: "Ausgestellt",
    redeemed: "Eingelöst",
    registered: "Konto angelegt",
  },
  funnelReading: {
    none: "Hier siehst du, wie viele Gäste ein Konto anlegen.",
    waiting: (open: number) =>
      open === 1
        ? "1 Einladung wartet noch auf ihre Einlösung."
        : `${formatNumber(open)} Einladungen warten noch auf ihre Einlösung.`,
    noRedeemed: "Bisher wurde keine Einladung eingelöst.",
    activeGuests: (guests: number, registered: number) =>
      `${guests === 1 ? "1 Gast hat" : `${formatNumber(guests)} Gäste haben`} noch Gastzugang. ${
        registered === 1 ? "1 Person hat" : `${formatNumber(registered)} Personen haben`
      } bereits ein Konto angelegt.`,
    settled: (registered: number, redeemed: number) =>
      `${formatNumber(registered)} von ${formatNumber(redeemed)} eingelösten Einladungen führten zu einem Konto.`,
  },
  timingRedeem: (duration: string) => `Typisch bis zur Einlösung: ${duration}`,
  timingRegister: (duration: string) => `Typisch vom Gast zum Konto: ${duration}`,

  breakdownTitle: "Verteilung nach Status",
  breakdownNote: "Aktueller Stand aller ausgestellten Einladungen.",
  breakdownAlt: (summary: string) => `Verteilung der Einladungen nach Status: ${summary}`,
  breakdownLabels: {
    registered: "Konto angelegt",
    guest_active: "Gültige Gastzugänge",
    open: "Offen",
    guest_ended: "Gastzeit beendet",
    unused_ended: "Ungenutzt beendet",
  },

  chartTitle: "Verlauf der letzten 28 Tage",
  chartNote: "Ereignisse pro UTC-Tag: neu erstellt, eingelöst und als Konto registriert.",
  chartEmpty: "In den letzten 28 Tagen gab es noch keine Einladungs-Ereignisse.",
  chartAlt: (max: number, created: number, redeemed: number, registered: number) =>
    `Verlauf über 28 Tage: ${formatNumber(created)} erstellt, ${formatNumber(redeemed)} eingelöst, ${formatNumber(registered)} registriert. Höchstwert an einem Tag: ${formatNumber(max)}.`,
  chartDay: (day: string, created: number, redeemed: number, registered: number) =>
    `${day}: ${formatNumber(created)} erstellt, ${formatNumber(redeemed)} eingelöst, ${formatNumber(registered)} registriert`,
  series: {
    created: "Erstellt",
    redeemed: "Eingelöst",
    registered: "Registriert",
  },
  today: "Heute",

  // List
  listTitle: "Einladungsliste",
  listNote:
    "Die neuesten Einladungen stehen oben. 90 Tage nach Ablauf, Widerruf oder Registrierung verschwindet der Eintrag.",
  filters: {
    all: "Alle",
    open: "Offen",
    guest: "Gültige Gastzugänge",
    registered: "Registriert",
    ended: "Beendet",
  },
  emptyAll: "Noch keine Einladungen vorhanden. Erstelle oben deine erste Einladung.",
  emptyFilter: "In dieser Ansicht gibt es keine Einladungen.",
  untitled: "Ohne Notiz",
  states: {
    open: "Offen",
    guest_active: "Gastzugang gültig",
    registered: "Konto angelegt",
    expired: "Abgelaufen",
    revoked: "Zurückgezogen",
    guest_expired: "Gastzeit abgelaufen",
    guest_revoked: "Gastzugang beendet",
  },
  meta: {
    created: (date: string) => `Erstellt ${date}`,
    expiresAt: (date: string, remaining: string) => `Gültig bis ${date} (${remaining})`,
    expiredAt: (date: string) => `Abgelaufen am ${date}`,
    redeemedAt: (date: string) => `Eingelöst ${date}`,
    guestUntil: (date: string, remaining: string) => `Gastzugang bis ${date} (${remaining})`,
    guestExpiredAt: (date: string) => `Gastzeit endete ${date}`,
    revokedAt: (date: string) => `Beendet ${date}`,
    registeredAt: (date: string) => `Konto seit ${date}`,
    accountName: (name: string) => `Konto: ${name}`,
    accountFallback: "Kapitänskonto aktiv",
    registeredProtected: "Dauerhaftes Konto – kein Widerruf",
  },
  remainingDays: (days: number) => (days === 1 ? "noch 1 Tag" : `noch ${formatNumber(days)} Tage`),
  remainingHours: (hours: number) => (hours <= 1 ? "unter 1 Std." : `noch ${formatNumber(hours)} Std.`),
  durationDays: (days: number) => (days === 1 ? "1 Tag" : `${formatNumber(days)} Tage`),
  durationHours: (hours: number) => (hours === 1 ? "1 Std." : `${formatNumber(hours)} Std.`),
  durationMinutes: (minutes: number) => (minutes <= 1 ? "unter 1 Min." : `${formatNumber(minutes)} Min.`),

  // Revoke + confirmation
  revokeOpen: "Zurückziehen",
  revokeGuest: "Gastzugang beenden",
  confirmRevokeOpenTitle: "Unbenutzte Einladung zurückziehen?",
  confirmRevokeOpenBody: "Link und Code werden sofort ungültig und können nicht mehr eingelöst werden.",
  confirmRevokeOpenAction: "Jetzt zurückziehen",
  confirmRevokeGuestTitle: "Gastzugang vorzeitig beenden?",
  confirmRevokeGuestBody:
    "Die Einladung gilt ab der nächsten Online-Prüfung nicht mehr. Solange der Hafen offen ist, kann der Gast weiterspielen. Offline sind bis zu sieben Tage möglich.",
  confirmRevokeGuestAction: "Gastzugang beenden",
  revokedOpenStatus: "Einladung zurückgezogen.",
  revokedGuestStatus: "Gastzugang beendet.",

  more: (n: number) => `Weitere ${invites(n)} anzeigen`,

  // Errors
  errorLoad: "Die Einladungen konnten nicht geladen werden. Prüfe deine Verbindung und versuche es erneut.",
  errorRefresh: "Aktualisieren fehlgeschlagen. Du siehst weiter den letzten geladenen Stand.",
  errorAction: "Die Aktion hat nicht geklappt. Der aktuelle Stand bleibt sichtbar – bitte versuche es erneut.",
};
