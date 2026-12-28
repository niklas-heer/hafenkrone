import type { GoodType } from "../../engine/types.ts";

export const TRADE = {
  amount: "Menge je Geschäft",
  amountHint: "Auf den Knöpfen steht, wie viel du gerade wirklich kaufen oder verkaufen kannst.",
  max: "Max.",
  maxLabel: "So viel wie möglich",
  more: (keep: number) => (keep ? `Mehr auf einmal? Mindestens ${keep} bleiben im Lager.` : "Mehr auf einmal?"),
  auto: "Automatisch",
  autoBuy: "Automatisch kaufen",
  autoSell: "Automatisch verkaufen",
  needed: (order: number, project: number) =>
    `Gebraucht: ${[order ? `${order} für den Auftrag` : "", project ? `${project} für ein Projekt` : ""].filter(Boolean).join(", ")}`,
  rules: "Automatisch handeln",
  rulesCount: (n: number) => (n === 0 ? "Aus" : n === 1 ? "1 Ware" : `${n} Waren`),
  rulesIntro: (reserve: string) =>
    `Deine Regeln gelten, sobald der Händler das nächste Mal anlegt. Erst verkaufst du, was über deiner Grenze liegt. Dann kaufst du bis zu deinem Ziel ein. Dabei bleiben ${reserve} Taler in der Kasse und die Waren für den Lieferauftrag im Lager.`,
  buyUpTo: "Einkaufen bis",
  sellAbove: "Verkaufen über",
  off: "Aus",
  ruleLabel: (good: string, side: string) => `${good}: ${side}`,
};

/** "Automatisch gehandelt: 12 Holz verkauft, 5 Werkzeug gekauft (−98 Taler)." */
export function tradeNotice(
  names: Record<GoodType, string>,
  params: Record<string, string | number> | undefined,
  gold: string,
  formatNumber: (value: number) => string,
): string {
  const parts: string[] = [];
  for (const good of Object.keys(names) as GoodType[]) {
    const qty = Number(params?.[good] ?? 0);
    if (qty) parts.push(`${formatNumber(Math.abs(qty))} ${names[good]} ${qty > 0 ? "gekauft" : "verkauft"}`);
  }
  return `Automatisch gehandelt: ${parts.join(", ")} (${gold} Taler).`;
}
