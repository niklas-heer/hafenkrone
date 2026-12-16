/**
 * Original line-art icon set for the HUD. All icons share a 24×24 grid,
 * round strokes and `currentColor`, so they inherit the surrounding text colour.
 */
const PATHS = {
  handcart: '<path d="M2 5h3l3 11h11l3-9H6m1 4h13M10 7l1 7m6-7-1 7"/><circle cx="10" cy="19" r="2"/><circle cx="18" cy="19" r="2"/>',
  chart: '<path d="M2.5 5.5 9 3l6 2.5L21.5 3v15.5L15 21l-6-2.5L2.5 21zM9 3v15.5M15 5.5V21"/><path d="m5 10 1.5 2m0-2L5 12m12.5 2 2-1"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.2"/><path d="M10.4 9.8h3.2M12 9.8v4.6"/>',
  people:
    '<circle cx="9" cy="8.2" r="3"/><path d="M3.5 19.5c.5-3.3 2.7-5.3 5.5-5.3s5 2 5.5 5.3"/><circle cx="16.8" cy="9" r="2.4"/><path d="M15.8 14.3c2.5-.2 4.3 1.6 4.8 4.5"/>',
  wood: '<rect x="3" y="13.2" width="18" height="5.6" rx="2.8"/><rect x="5.5" y="6.6" width="13" height="5.6" rx="2.8"/><circle cx="18.2" cy="16" r="1.1"/><circle cx="15.7" cy="9.4" r="1.1"/>',
  tools:
    '<path d="M13.4 4.6l2.8-1.8 5 5-1.8 2.8z"/><path d="M15.3 9.2L4.6 19.9a1.5 1.5 0 0 0 2.1 2.1L17.4 11.3"/>',
  fish: '<path d="M2.8 12c3.1-4.6 8.7-5.6 13.2 0-4.5 5.6-10.1 4.6-13.2 0z"/><path d="M16 12l5.2-3.6v7.2z"/><circle cx="7.6" cy="11.2" r=".9" fill="currentColor" stroke="none"/>',
  wool: '<circle cx="12" cy="12" r="8"/><path d="M5.2 9.2c4.4-.3 8.6 2 11.6 6.4M4.4 13.6c4-.9 8 .9 10.2 5.2M8.6 4.8c3.4 2.1 6.3 6 7.6 10.6"/>',
  cloth:
    '<path d="M4.5 6.5h11.5a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11.5"/><path d="M4.5 6.5v6"/><path d="M19.5 12.5v6"/>',
  ship: '<path d="M3 15.5h18l-2.6 4.5H5.6z"/><path d="M12 3v12.5"/><path d="M12 4.2l6.5 9.3H12z"/><path d="M10.8 6.4l-5 7.1h5"/>',
  book: '<path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12.5v14.5H7a2.5 2.5 0 0 0-2.5 2.5z"/><path d="M4.5 20A2.5 2.5 0 0 0 7 22.5h12.5V17.5"/><path d="M9 7.5h6.5M9 10.5h4.5"/>',
  soundOn:
    '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  rotateLeft: '<path d="M4.5 8.5A8 8 0 1 1 4 13"/><path d="M4 4v4.8h4.8"/>',
  rotateRight: '<path d="M19.5 8.5A8 8 0 1 0 20 13"/><path d="M20 4v4.8h-4.8"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  anchor:
    '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 10.5h8"/><path d="M4.5 13.5a7.5 7.5 0 0 0 15 0"/><path d="M4.5 13.5l-1.5 1.5M19.5 13.5l1.5 1.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4.5 12.5l4.8 4.8L19.5 7"/>',
  trash:
    '<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/><path d="M10.2 10.5v6M13.8 10.5v6"/>',
  fire: '<path d="M12 21.5c-4 0-6.8-2.7-6.8-6.4 0-3.9 3.3-6 3.6-10.6 2.6 1.7 4 3.9 4.2 6.4.9-.8 1.5-2.1 1.6-3.4 2.3 2 4.2 4.7 4.2 7.6 0 3.7-2.8 6.4-6.8 6.4z"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
  chapel:
    '<path d="M12 2.5v4M10.2 4.3h3.6"/><path d="M7 11l5-4.5 5 4.5"/><path d="M7.5 10.5V21h9V10.5"/><path d="M10.5 21v-4a1.5 1.5 0 0 1 3 0v4"/><path d="M3.5 21h17"/>',
  market:
    '<path d="M3.5 9.5L5.5 4h13l2 5.5"/><path d="M3.5 9.5a2.8 2.8 0 0 0 5.6 0 2.8 2.8 0 0 0 5.8 0 2.8 2.8 0 0 0 5.6 0"/><path d="M5 12v8.5h14V12"/><path d="M10 20.5v-5h4v5"/>',
  house: '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.8 9.5v11h12.4v-11"/><path d="M10 20.5v-5.5h4v5.5"/>',
  road: '<path d="M8 3l-4 18M16 3l4 18"/><path d="M12 4v3M12 10.5v3M12 17v3"/>',
  flag: '<path d="M5 21.5V3.5"/><path d="M5 4h11.5l-2.5 4 2.5 4H5"/>',
  star: '<path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
  lighthouse:
    '<path d="M9.5 21.5l1-12h3l1 12"/><path d="M8.5 9.5h7"/><path d="M10 9.5V6.5a2 2 0 0 1 4 0v3"/><path d="M12 3v1.5"/><path d="M3 6l4 1.5M21 6l-4 1.5M3 11l4-1M21 11l-4-1"/><path d="M6 21.5h12"/><path d="M10.2 13.5h3.6M9.9 17.5h4.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  warning: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r=".9" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".9" fill="currentColor" stroke="none"/>',
  compass:
    '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  chevronDown: '<path d="M6 9.5l6 6 6-6"/>',
  chevronUp: '<path d="M6 14.5l6-6 6 6"/>',
  chevronLeft: '<path d="M14.5 6l-6 6 6 6"/>',
  chevronRight: '<path d="M9.5 6l6 6-6 6"/>',
  save: '<path d="M5 3.5h11.5L20.5 7.5v13H3.5v-17z"/><path d="M7.5 3.5v5h8v-5"/><rect x="7.5" y="13" width="9" height="7.5"/>',
  download: '<path d="M12 3.5v12M7 11l5 5 5-5"/><path d="M4 19.5h16"/>',
  upload: '<path d="M12 16V4M7 8.5l5-5 5 5"/><path d="M4 19.5h16"/>',
  island:
    '<path d="M2.5 19c2.2 0 2.2-1.2 4.4-1.2S9.1 19 11.3 19s2.2-1.2 4.4-1.2 2.2 1.2 4.4 1.2"/><path d="M5 15.5c1.8-2.6 4.3-3.6 7-3.6s5.2 1 7 3.6"/><path d="M12 12V6"/><path d="M12 6c-1.6-1.8-4-2-5.5-1 1.8.1 3.6.8 5.5 1zM12 6c1.6-1.8 4-2 5.5-1-1.8.1-3.6.8-5.5 1z"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  skip: '<path d="M5 5l11 7-11 7zM19 5v14"/>',
  play: '<path d="M7.5 5l11 7-11 7z"/>',
  sheep:
    '<path d="M6 13.5a3.2 3.2 0 0 1 1.6-5.8 3.6 3.6 0 0 1 6.6-.8 3.3 3.3 0 0 1 3.6 4.8 3 3 0 0 1-2 4.8H8.4A3 3 0 0 1 6 13.5z"/><path d="M8.5 16.5v3.5M15 16.5v3.5"/><circle cx="18.8" cy="10.5" r="1.8"/>',
  weave: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M4 15h16M9 4v16M15 4v16"/>',
  axe: '<path d="M13 4.5c3.5 0 6.5 2.5 6.5 6l-6.5-1z"/><path d="M14.5 6.5L4 20"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/>',
  garden: '<path d="M12 22V11m0 9c-1-5-4-7-10-7 1 5 4 7 10 7zm0-2c2-4 5-6 10-6-1 4-4 6-10 6z"/><path d="M12 11C5 11 6 6 6 2l4 3 2-4 2 4 4-3c0 4 1 9-6 9z"/>',
  sparkle: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11"/><path d="M7.5 3.5c0 5 4.5 5.5 4.5 8.5s-4.5 3.5-4.5 8.5M16.5 3.5c0 5-4.5 5.5-4.5 8.5s4.5 3.5 4.5 8.5"/>',
  // Goods of the bread, tools and cider chains.
  grain:
    '<path d="M12 21.5V7"/><path d="M12 7c-1.9-.5-3-2.1-3-4.3 1.9.5 3 2.1 3 4.3zM12 7c1.9-.5 3-2.1 3-4.3-1.9.5-3 2.1-3 4.3z"/><path d="M12 11.8c-2.2-.5-3.5-2.1-3.6-4.4 2.2.5 3.5 2.1 3.6 4.4zM12 11.8c2.2-.5 3.5-2.1 3.6-4.4-2.2.5-3.5 2.1-3.6 4.4z"/><path d="M12 16.6c-2.2-.5-3.5-2.1-3.6-4.4 2.2.5 3.5 2.1 3.6 4.4zM12 16.6c2.2-.5 3.5-2.1 3.6-4.4-2.2.5-3.5 2.1-3.6 4.4z"/>',
  flour:
    '<path d="M8.2 7.5C6 10.2 4.8 13.4 4.8 16a4.5 4.5 0 0 0 4.5 4.5h5.4a4.5 4.5 0 0 0 4.5-4.5c0-2.6-1.2-5.8-3.4-8.5"/><path d="M8.2 7.5h7.6"/><path d="M9.2 7.5L8 3.5h8l-1.2 4"/><circle cx="12" cy="14.5" r="2.4"/>',
  bread:
    '<path d="M3.5 14.5C3.5 10 7.3 7 12 7s8.5 3 8.5 7.5V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M8.3 9.6l-1.4 3M12.6 8.7l-1.4 3.4M16.8 9.8l-1.4 3"/>',
  ore: '<path d="M3.5 17.5l3.2-7 5-3.2 5.6 2.6 3.2 7.6-4 2.5H7.2z"/><path d="M6.7 10.5l3.6 3.2 1.4-6.4M10.3 13.7l6.2.2.8-4M16.5 13.9l1.6 6.1"/>',
  apples:
    '<path d="M12 8.2c-1.5-1.3-4.4-1.6-6.1.2-2 2.2-1.7 6.2.2 9.1 1.4 2.1 3.3 3.3 5.9 2.3 2.6 1 4.5-.2 5.9-2.3 1.9-2.9 2.2-6.9.2-9.1-1.7-1.8-4.6-1.5-6.1-.2z"/><path d="M12 8.2c0-2 .6-3.6 1.8-4.7"/><path d="M13.1 5.8c1.4-1.4 3.4-1.7 4.9-1.1-.7 1.6-2.7 2.6-4.9 1.1z"/>',
  cider:
    '<path d="M5.5 7.5h10v11.5a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z"/><path d="M15.5 10h1.6a2.6 2.6 0 0 1 0 5.2h-1.6"/><path d="M5.5 7.5C5.6 5.4 7 4 8.8 4c1 0 1.5.6 2.4.6S12.8 3.6 14 3.6c1.3 0 1.6 1.6 1.5 3.9"/><path d="M8.7 11.5v6M12.3 11.5v6"/>',
  // Warehouse, prosperity and music controls.
  warehouse:
    '<path d="M2.8 10.2L12 4l9.2 6.2"/><path d="M5 9v11.5h14V9"/><rect x="8.2" y="13" width="7.6" height="7.5"/><path d="M8.2 13l7.6 7.5M15.8 13l-7.6 7.5"/>',
  crown: '<path d="M3.5 8.2l4.2 4.4L12 5l4.3 7.6 4.2-4.4-1.9 10.3H5.4z"/><path d="M5.4 21h13.2"/><circle cx="12" cy="15" r="1.1" fill="currentColor" stroke="none"/>',
  arrowRight: '<path d="M4.5 12h14M13.5 7l5 5-5 5"/>',
  music: '<path d="M9 17.8V5.6l10.5-2.1v11.9"/><path d="M9 9.4l10.5-2.1"/><circle cx="6.5" cy="17.8" r="2.5"/><circle cx="17" cy="15.4" r="2.5"/>',
  gauge: '<path d="M4.5 16.5a8 8 0 1 1 15 0"/><path d="M12 14l4.2-4.2"/><circle cx="12" cy="14.5" r="1.4" fill="currentColor" stroke="none"/>',
  musicOff:
    '<path d="M9 17.8V5.6l10.5-2.1v11.9"/><path d="M9 9.4l10.5-2.1"/><circle cx="6.5" cy="17.8" r="2.5"/><circle cx="17" cy="15.4" r="2.5"/><path d="M3.5 3.5l17 17"/>',
  voice:
    '<path d="M3 14.8Q8.3 12.5 11.7 6.9l4.1 10.1Q10.3 15.5 4.2 17.8z"/><path d="M5.6 13.5l1.6 3.4"/><path d="M16.4 8.4a4 4 0 0 1 1.6 4.7M18.2 6.1a7 7 0 0 1 2.7 8.4"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** Inline SVG markup for an icon. Decorative by default (aria-hidden). */
export function icon(name: IconName, className = ""): string {
  const cls = className ? `icon ${className}` : "icon";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}
