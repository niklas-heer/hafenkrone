export const gameOrigin = "https://hafenkrone.heer.family";
export const siteEvents = ["view", "start", "resume", "build", "guide"] as const;
export type SiteEvent = (typeof siteEvents)[number];
