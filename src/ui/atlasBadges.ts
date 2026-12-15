/**
 * Original cloisonné-style SVG illustrations for all maritime medals
 * and the Captain's Rank Compass Crest. No external assets or shared SVG IDs.
 */

interface MedalArt {
  readonly bg: string;
  readonly bgSoft: string;
  readonly accent: string;
  readonly fg: string;
  readonly draw: string;
  readonly grand?: boolean;
}

const MEDAL_ART: Readonly<Record<string, MedalArt>> = {
  timber: {
    bg: "#264d36",
    bgSoft: "#3a6b4b",
    accent: "#d9a86a",
    fg: "#fdf6e4",
    draw: `
      <path d="M18 39l6-14 6 14zM34 38l5-11 5 11z" fill="#4f825e" opacity="0.85"/>
      <rect x="17" y="39" width="30" height="7" rx="3.5" fill="#c78d4e" stroke="#4f2f12" stroke-width="1.3"/>
      <rect x="21" y="33.5" width="22" height="6.2" rx="3.1" fill="#dba568" stroke="#4f2f12" stroke-width="1.3"/>
      <circle cx="43.5" cy="42.5" r="2.2" fill="#edd1a2" stroke="#4f2f12" stroke-width="1"/>
      <circle cx="39.5" cy="36.6" r="2" fill="#edd1a2" stroke="#4f2f12" stroke-width="1"/>
      <path d="M23 44L39 20" stroke="#7d4c20" stroke-width="3" stroke-linecap="round"/>
      <path d="M35 18c5.5 0 9.5 3.6 9.5 8.5l-9.5-1.5z" fill="#e2e8ea" stroke="#36464c" stroke-width="1.3" stroke-linejoin="round"/>`,
  },
  fish: {
    bg: "#174b58",
    bgSoft: "#266c7c",
    accent: "#9fd0d6",
    fg: "#f4fbfb",
    draw: `
      <path d="M14 42c4-3.2 8-3.2 12 0s8 3.2 12 0 8-3.2 12 0" fill="none" stroke="#8fd0d9" stroke-width="2" stroke-linecap="round"/>
      <path d="M17 47c3.5-2.4 7-2.4 10.5 0s7 2.4 10.5 0 7-2.4 10.5 0" fill="none" stroke="#8fd0d9" stroke-width="1.5" stroke-linecap="round" opacity="0.65"/>
      <path d="M18 30c4.8-7.5 14-9.2 21.5-1.4-7.2 7.8-16.2 7.2-21.5 1.4z" fill="#dceff2" stroke="#103640" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M39.5 28.6l8-5.6v11.2z" fill="#a8d5dc" stroke="#103640" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M27.5 24.5c2.2 2.2 2.2 6.2 0 8.5" fill="none" stroke="#2c6f7e" stroke-width="1.3" stroke-linecap="round"/>
      <circle cx="24" cy="27.8" r="1.4" fill="#103640"/>
      <circle cx="20" cy="21" r="1.4" fill="#d4eff3"/>
      <circle cx="25" cy="18" r="1" fill="#d4eff3"/>`,
  },
  village: {
    bg: "#5f4120",
    bgSoft: "#805a2d",
    accent: "#e8c77d",
    fg: "#fdf6e4",
    draw: `
      <path d="M14 45h36" stroke="#d8b980" stroke-width="2" stroke-linecap="round"/>
      <path d="M18 45V31l9-7 9 7v14z" fill="#f5e6c8" stroke="#422c14" stroke-width="1.3"/>
      <path d="M16 32l11-9 11 9" fill="none" stroke="#b64835" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="24.5" y="37" width="5" height="8" rx="1" fill="#7c4e24"/>
      <rect x="20.5" y="34" width="3" height="3" fill="#e7b654"/>
      <path d="M35 45V34l7-5.5 7 5.5v11z" fill="#ecd9b4" stroke="#422c14" stroke-width="1.3"/>
      <path d="M33.5 34.5L42 27.5l8.5 7" fill="none" stroke="#9e3b2b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="40.2" y="38.5" width="3.8" height="6.5" rx="0.8" fill="#7c4e24"/>
      <path d="M32 21c0-2.2 2.5-2.2 2.5-4.4" fill="none" stroke="#f7edd6" stroke-width="1.5" stroke-linecap="round" opacity="0.8"/>`,
  },
  cloth: {
    bg: "#6d2924",
    bgSoft: "#8f3c35",
    accent: "#f0c878",
    fg: "#fdf4e3",
    draw: `
      <path d="M18 22h21a5.5 5.5 0 0 1 0 11H24a5.5 5.5 0 0 0 0 11h22" fill="none" stroke="#f4d8c8" stroke-width="6" stroke-linecap="round"/>
      <path d="M18 22h21a5.5 5.5 0 0 1 0 11H24a5.5 5.5 0 0 0 0 11h22" fill="none" stroke="#c95446" stroke-width="3.6" stroke-linecap="round"/>
      <circle cx="18" cy="22" r="4.2" fill="#e8c77d" stroke="#5a211b" stroke-width="1.2"/>
      <circle cx="18" cy="22" r="1.5" fill="#5a211b"/>
      <path d="M32 39l14-14" stroke="#f2cf84" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M34 37l10-10" stroke="#7d4f18" stroke-width="1" stroke-linecap="round"/>`,
  },
  citizens: {
    bg: "#173c4d",
    bgSoft: "#25586e",
    accent: "#e8c77d",
    fg: "#fdf6e4",
    draw: `
      <path d="M21 47V26h4v-4h4v-4h6v4h4v4h4v21z" fill="#f6ead0" stroke="#182f3a" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M21 26h22M25 22h14M29 18h6" stroke="#b34533" stroke-width="2" stroke-linecap="round"/>
      <line x1="32" y1="13" x2="32" y2="18" stroke="#e8c77d" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="32" cy="13" r="1.6" fill="#e8c77d"/>
      <rect x="25" y="30" width="4.5" height="5" rx="0.8" fill="#e8b84f" stroke="#533a18" stroke-width="0.9"/>
      <rect x="34.5" y="30" width="4.5" height="5" rx="0.8" fill="#e8b84f" stroke="#533a18" stroke-width="0.9"/>
      <path d="M29 47v-7a3 3 0 0 1 6 0v7z" fill="#6f4720"/>
      <path d="M16 47h32" stroke="#d8b980" stroke-width="2" stroke-linecap="round"/>`,
  },
  order: {
    bg: "#584422",
    bgSoft: "#765c2f",
    accent: "#f0c878",
    fg: "#fdf6e4",
    draw: `
      <rect x="19" y="18" width="24" height="28" rx="3" fill="#faf0d7" stroke="#51391c" stroke-width="1.4"/>
      <path d="M24 25h14M24 30h14M24 35h9" stroke="#7c5f3b" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="39" cy="40" r="6.5" fill="#b4392b" stroke="#631b13" stroke-width="1.2"/>
      <circle cx="39" cy="40" r="3.6" fill="none" stroke="#f0c878" stroke-width="1"/>
      <path d="M36.5 45.5L35 50l4-1.8 4 1.8-1.5-4.5" fill="#c94b3b" stroke="#631b13" stroke-width="0.9" stroke-linejoin="round"/>`,
  },
  light: {
    bg: "#0e2d38",
    bgSoft: "#194857",
    accent: "#f6d887",
    fg: "#fff8e4",
    grand: true,
    draw: `
      <polygon points="32,23 11,16 11,27" fill="#f6d887" opacity="0.48"/>
      <polygon points="32,23 53,16 53,27" fill="#f6d887" opacity="0.48"/>
      <path d="M26 47l2.5-20h7L38 47z" fill="#faf0d7" stroke="#182e36" stroke-width="1.3"/>
      <path d="M27.3 37h9.4M26.7 42.5h10.6" stroke="#b74031" stroke-width="3"/>
      <rect x="26.5" y="25.5" width="11" height="2.4" rx="1" fill="#3a4c52"/>
      <rect x="28.5" y="20" width="7" height="5.5" rx="1" fill="#fff2b5" stroke="#8f5d12" stroke-width="1.1"/>
      <path d="M27.5 20l4.5-4.2 4.5 4.2z" fill="#b74031" stroke="#4f1b14" stroke-width="1"/>
      <path d="M18 47h28" stroke="#c7a974" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="19" cy="34" r="1.2" fill="#f6e4b8"/>
      <circle cx="46" cy="33" r="1.2" fill="#f6e4b8"/>`,
  },
  city: {
    bg: "#1b494a",
    bgSoft: "#286566",
    accent: "#e8c77d",
    fg: "#fdf6e4",
    grand: true,
    draw: `
      <path d="M16 44V32l5-4 5 4v12z" fill="#ecd9b4" stroke="#183536" stroke-width="1.2"/>
      <path d="M25 44V25l7-8 7 8v19z" fill="#fbf1d9" stroke="#183536" stroke-width="1.3"/>
      <path d="M38 44V31l5-4 5 4v13z" fill="#e5cfa2" stroke="#183536" stroke-width="1.2"/>
      <line x1="32" y1="13" x2="32" y2="17.5" stroke="#e8c77d" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="29.5" y1="15.2" x2="34.5" y2="15.2" stroke="#e8c77d" stroke-width="1.6" stroke-linecap="round"/>
      <rect x="29.5" y="28" width="5" height="6" rx="1" fill="#e8b84f"/>
      <rect x="19" y="34" width="3.5" height="4" fill="#d99f3c"/>
      <rect x="41.5" y="34" width="3.5" height="4" fill="#d99f3c"/>
      <path d="M14 44.5h36" stroke="#e8c77d" stroke-width="2" stroke-linecap="round"/>`,
  },
  trade: {
    bg: "#4a381b",
    bgSoft: "#6b5228",
    accent: "#f0c878",
    fg: "#fdf6e4",
    draw: `
      <line x1="32" y1="18" x2="32" y2="45" stroke="#e8c77d" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M24 45h16" stroke="#e8c77d" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M18 23h28" stroke="#f2d590" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="32" cy="18" r="2.3" fill="#f6e4b8"/>
      <path d="M20 23l-4.5 11h9zM44 23l-4.5 11h9z" fill="none" stroke="#e8c77d" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M14.5 34a5.5 5.5 0 0 0 11 0zM38.5 34a5.5 5.5 0 0 0 11 0z" fill="#e8c77d" stroke="#5a3f15" stroke-width="1"/>
      <circle cx="32" cy="39" r="3.4" fill="#f2c85b" stroke="#6c4912" stroke-width="1.1"/>`,
  },
  carriers: {
    bg: "#4d3522",
    bgSoft: "#6e4d32",
    accent: "#e3b66f",
    fg: "#fdf6e4",
    draw: `
      <rect x="18" y="23" width="12" height="10" rx="1.5" fill="#d79c56" stroke="#422914" stroke-width="1.2"/>
      <rect x="30" y="25" width="10" height="8" rx="1.5" fill="#e8be7d" stroke="#422914" stroke-width="1.2"/>
      <path d="M16 33h26l4-7h4" fill="none" stroke="#f5e6c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="17" y="33" width="24" height="4" rx="1" fill="#b87c3e" stroke="#422914" stroke-width="1.1"/>
      <circle cx="24" cy="41.5" r="5.5" fill="#e8c77d" stroke="#422914" stroke-width="1.5"/>
      <circle cx="24" cy="41.5" r="1.8" fill="#422914"/>
      <circle cx="38" cy="41.5" r="4.2" fill="#e8c77d" stroke="#422914" stroke-width="1.4"/>
      <circle cx="38" cy="41.5" r="1.4" fill="#422914"/>`,
  },
  fleet: {
    bg: "#123447",
    bgSoft: "#1d4f69",
    accent: "#f0c878",
    fg: "#fdf8ec",
    grand: true,
    draw: `
      <circle cx="23" cy="18" r="2" fill="#f6d887"/>
      <circle cx="42" cy="17" r="2" fill="#f6d887"/>
      <path d="M14 39h17l-2.5 5h-12z" fill="#b47b40" stroke="#2c1c0d" stroke-width="1.1"/>
      <path d="M22.5 24v15" stroke="#fdf6e4" stroke-width="1.5"/>
      <path d="M22.5 25l8 12h-8z" fill="#faf0d7"/>
      <path d="M21.2 27.5l-5.5 9.5h5.5z" fill="#e8d6b0"/>
      <path d="M33 38h17l-2.5 5h-12z" fill="#c78b4b" stroke="#2c1c0d" stroke-width="1.1"/>
      <path d="M41.5 23v15" stroke="#fdf6e4" stroke-width="1.5"/>
      <path d="M41.5 24l8 12h-8z" fill="#faf0d7"/>
      <path d="M40.2 26.5l-5.5 9.5h5.5z" fill="#e8d6b0"/>
      <path d="M13 46c5-2.5 10-2.5 15 0s10 2.5 15 0 6-1.8 8 0" fill="none" stroke="#8fd0d9" stroke-width="1.8" stroke-linecap="round"/>`,
  },
  baker: {
    bg:"#21452f",bgSoft:"#508359",accent:"#f6d887",fg:"#fff8e4",
    draw:`<g transform="rotate(-23 32 32)"><ellipse cx="32" cy="33" rx="18" ry="11" fill="#c37e39" stroke="#572e13" stroke-width="1.5"/><ellipse cx="32" cy="31" rx="17" ry="9" fill="#f3bb62"/><path d="M22 25l4 9m3-12 5 11m3-10 5 9" stroke="#fff1b5" stroke-width="3" stroke-linecap="round"/></g>`,
  },
  forge: {
    bg:"#662e29",bgSoft:"#b45939",accent:"#f6d887",fg:"#fff8e4",
    draw:`<path d="M14 30h36l-7 7h-5l-1 5 6 4H23l6-4-1-5h-7z" fill="#b8d3d5" stroke="#173540" stroke-width="1.6"/><path d="M15 30h34" stroke="white" stroke-width="2"/><path d="M23 18l19 9" stroke="#e9b367" stroke-width="4"/><path d="M20 14l10 4-5 10-10-4z" fill="#f7ead1" stroke="#252735" stroke-width="1.5"/>`,
  },
  vintage: {
    bg:"#264135",bgSoft:"#579070",accent:"#f6d887",fg:"#fff8e4",
    draw:`<path d="M32 27C18 18 12 33 23 46Q27 50 32 47Q38 50 41 46C52 33 46 18 32 27" fill="#cb4a2d" stroke="#56251c" stroke-width="1.6"/><path d="M32 28l-3-11" stroke="#eac37e" stroke-width="3"/><path d="M32 25Q33 15 45 16Q44 25 32 25" fill="#bad955"/><path d="M22 35q0-6 5-6" fill="none" stroke="#ffd28d" stroke-width="3"/>`,
  },
  gardener: {
    bg: "#174637", bgSoft: "#39836a", accent: "#ffd282", fg: "#fff7e2",
    draw: `<path d="M32 50V26M32 46Q17 46 15 34Q30 34 32 46M32 43Q47 43 49 31Q37 30 32 43" fill="#9bc865" stroke="#f8d48a" stroke-width="1.6"/>
      <g fill="#e76753" stroke="#ffe0a6" stroke-width="1.4">
        ${Array.from({ length: 5 }, (_, i) => `<ellipse cx="32" cy="19" rx="6.3" ry="7.5" transform="rotate(${i * 72} 32 26)"/>`).join("")}
      </g><circle cx="32" cy="26" r="5.8" fill="#ffcf52" stroke="#963925" stroke-width="1.5"/><circle cx="30" cy="24" r="1.7" fill="#fff3c2"/>`,
  },
  guild: {
    bg:"#133e56",bgSoft:"#306987",accent:"#f6d887",fg:"#fff8e4",grand:true,
    draw:`<path d="M18 45V28l14-10 14 10v17z" fill="#ffe2a2" stroke="#673918" stroke-width="1.3"/><path d="M14 29l18-14 18 14H14" fill="#d87944" stroke="#63321c" stroke-width="1.5"/><path d="M23 32v10m9-10v10m9-10v10" stroke="#53391a" stroke-width="4"/><path d="M15 46h34" stroke="#f6c361" stroke-width="3"/><circle cx="32" cy="23" r="3" fill="#fff3ba"/>`,
  },
  crown: {
    bg: "#1a3c44",
    bgSoft: "#285a64",
    accent: "#f6d887",
    fg: "#fff8e4",
    grand: true,
    draw: `
      <g stroke="#f0c878" stroke-width="1.2" opacity="0.55">
        <line x1="32" y1="12" x2="32" y2="17"/>
        <line x1="18" y1="16" x2="21.5" y2="20"/>
        <line x1="46" y1="16" x2="42.5" y2="20"/>
      </g>
      <path d="M17 39l-2.5-15 9.5 6.5L32 19l8 11.5 9.5-6.5L47 39z" fill="#f0c663" stroke="#6c4912" stroke-width="1.4" stroke-linejoin="round"/>
      <rect x="17" y="39" width="30" height="5.2" rx="2.2" fill="#d9a541" stroke="#6c4912" stroke-width="1.3"/>
      <circle cx="14.5" cy="23.5" r="1.9" fill="#fff5d0" stroke="#6c4912" stroke-width="0.9"/>
      <circle cx="32" cy="18.5" r="2.4" fill="#fff5d0" stroke="#6c4912" stroke-width="0.9"/>
      <circle cx="49.5" cy="23.5" r="1.9" fill="#fff5d0" stroke="#6c4912" stroke-width="0.9"/>
      <circle cx="24" cy="35" r="1.7" fill="#b4392b"/>
      <circle cx="32" cy="34.5" r="2.1" fill="#2b8494"/>
      <circle cx="40" cy="35" r="1.7" fill="#b4392b"/>`,
  },
};

const FALLBACK_ART: MedalArt = {
  bg: "#1b4b54",
  bgSoft: "#2b6772",
  accent: "#e8c77d",
  fg: "#fdf6e4",
  draw: `<path d="M32 16l4.2 10.6L47 31l-10.8 4.4L32 46l-4.2-10.6L17 31l10.8-4.4z" fill="#f0c878" stroke="#5b3f15" stroke-width="1.3"/>`,
};

/** Renders a 64×64 cloisonné SVG medallion for any of the achievements. */
export function renderMedalBadge(id: string, earned: boolean): string {
  const art = MEDAL_ART[id] ?? FALLBACK_ART;
  const outerRim = earned ? "#c99843" : "#9c8d77";
  const rimStroke = earned ? "#6e4b16" : "#675a48";
  const innerRim = earned ? "#f2d68f" : "#cfc3ae";
  const fieldBg = earned ? art.bg : "#5e564b";
  const fieldSoft = earned ? art.bgSoft : "#756c5f";
  const grandWreath =
    art.grand && earned
      ? `<path d="M12 45a24 24 0 0 0 40 0" fill="none" stroke="#f0c878" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 2.5"/>`
      : "";

  return `<svg class="atlas-medal-svg ${earned ? "is-earned" : "is-locked"}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="30" fill="${outerRim}" stroke="${rimStroke}" stroke-width="1.5"/>
    <circle cx="32" cy="32" r="27" fill="none" stroke="${innerRim}" stroke-width="1.2" stroke-dasharray="2.4 2.4" opacity="0.85"/>
    <circle cx="32" cy="32" r="24" fill="${fieldBg}" stroke="${rimStroke}" stroke-width="1.2"/>
    <path d="M13 24a22 22 0 0 1 38 0A28 28 0 0 0 13 24z" fill="${fieldSoft}" opacity="0.55"/>
    <g class="atlas-medal-art">${art.draw}</g>
    ${grandWreath}
    <path d="M16 19a21 21 0 0 1 24-7" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="${earned ? "0.28" : "0.14"}"/>
  </svg>`;
}

/** Renders the Captain's Rank Compass Crest (56×56) with 1..5 stars for rank 0..4. */
export function renderRankCrest(rankIndex: number): string {
  const level = Math.max(1, Math.min(5, Math.floor(rankIndex) + 1));
  const stars: string[] = [];
  const spread = 24;
  for (let i = 0; i < level; i++) {
    const angle = ((90 + (i - (level - 1) / 2) * spread) * Math.PI) / 180;
    const sx = (28 + Math.cos(angle) * 21.5).toFixed(1);
    const sy = (28 + Math.sin(angle) * 21.5).toFixed(1);
    stars.push(`<circle cx="${sx}" cy="${sy}" r="2.2" fill="#f7de95" stroke="#6c4912" stroke-width="0.7"/>`);
  }

  return `<svg class="atlas-rank-crest" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
    <circle cx="28" cy="28" r="26.5" fill="#c0913f" stroke="#654616" stroke-width="1.4"/>
    <circle cx="28" cy="28" r="23.5" fill="#10323a" stroke="#e8c77d" stroke-width="1.1"/>
    <circle cx="28" cy="28" r="17.5" fill="none" stroke="#e8c77d" stroke-width="0.7" stroke-dasharray="2 2.2" opacity="0.75"/>
    <polygon points="28,9 31.2,24.8 47,28 31.2,31.2 28,47 24.8,31.2 9,28 24.8,24.8" fill="#f2d38a" stroke="#5d3f12" stroke-width="0.9" stroke-linejoin="round"/>
    <polygon points="28,9 31.2,24.8 28,28" fill="#ffffff" opacity="0.5"/>
    <polygon points="47,28 31.2,31.2 28,28" fill="#a87b32"/>
    <polygon points="28,47 24.8,31.2 28,28" fill="#8b6120"/>
    <polygon points="18,18 26.2,26.2 28,28 24.5,24.5" fill="#e8c77d"/>
    <polygon points="38,18 29.8,26.2 28,28 31.5,24.5" fill="#e8c77d"/>
    <circle cx="28" cy="28" r="4.2" fill="${level >= 5 ? "#f6d887" : "#1b4b54"}" stroke="#f2d38a" stroke-width="1.4"/>
    <circle cx="28" cy="28" r="1.5" fill="${level >= 5 ? "#8b3f2b" : "#f6e4b8"}"/>
    ${stars.join("")}
  </svg>`;
}

/** Small crisp padlock icon for locked islands (24×24). */
export function lockIcon(className = ""): string {
  const cls = className ? `icon ${className}` : "icon";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="9.5" rx="2.2"/><path d="M8 11V7.8a4 4 0 0 1 8 0V11"/><circle cx="12" cy="15.7" r="1.1" fill="currentColor" stroke="none"/></svg>`;
}
