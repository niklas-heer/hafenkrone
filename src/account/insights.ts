export interface ProgressSample {
  seed: number;
  mode: "cozy" | "classic" | "challenge" | "legacy";
  tick: number;
  islands: number;
  population: number;
  peak: number;
  homes: number;
  buildings: number;
  gold: number;
  stage: number;
  festivals: number;
  honors: number;
  works: number;
  voyages: number;
  discoveries: number;
  seals: number;
  letters: number;
  shortages: ("fish" | "wood" | "tools" | "cloth")[];
}
export interface PlayDay {
  day: string; // UTC YYYY-MM-DD
  saves: number;
  sample: ProgressSample;
}
export interface CaptainReport {
  owner: boolean;
  name: string;
  createdAt: number;
  savedAt: number | null;
  recording: "off" | "joined" | "received";
  sharing: boolean;
  history: PlayDay[]; // newest first, last 28 calendar days
  feedback: { text: string; at: number } | null;
}
export interface AdminReport {
  accounts: CaptainReport[];
  total: number;
  offset: number;
}
export const examples = ["settlement", "town", "market", "port", "crisis", "campaign", "honors", "community"] as const;
export type Example = (typeof examples)[number];
export interface SharingSettings {
  sharing: boolean;
  feedback: string;
}
