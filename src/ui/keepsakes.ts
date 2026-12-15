import type { Project } from "../engine/neighbors.ts";

// Miniature mementos tucked into the fold of each letter.
const shapes: Record<Project, string> = {
  rose_garden:
    '<path fill="#cb554b" d="M37 52C11 43 2 17 20 12Q31 9 31 19Q42 3 52 16Q63 30 37 52Z"/><path d="M37 52Q34 33 31 25M36 45L21 28M37 42L47 20" fill="none" stroke="#923537"/><path d="M16 19Q19 13 24 16" stroke="#ffd798" stroke-width="3" fill="none"/>',
  linden:
    '<path fill="#6c963d" d="M33 21C48 2 67 22 47 39L22 53L16 38Q7 17 20 14Q27 12 33 21Z"/><path fill="none" stroke="#fbd580" d="M22 51L33 21L39 7M28 34L22 25M28 35L46 24M24 43L41 34"/>',
  weaver:
    '<path fill="#397f9a" d="M10 15L56 21L21 52Z"/><path fill="none" stroke="#f7e3b2" stroke-dasharray="3 4" d="M15 19L48 23L23 45Z"/><path fill="none" d="M21 52q-9-5-8 3m5-7l-6-4m44-23l3 5"/>',
  sheep_farm:
    '<path d="M8 42Q3 12 27 16C47 21 29 38 29 26C30 19 49 23 48 36Q43 48 28 40Q19 33 28 28Q34 26 36 32Q39 46 55 49" stroke="#b48b55" fill="none" stroke-width="6"/><path d="M8 42Q3 12 27 16C47 21 29 38 29 26C30 19 49 23 48 36Q43 48 28 40Q19 33 28 28Q34 26 36 32Q39 46 55 49" stroke="#fff9d6" fill="none" stroke-width="3"/>',
  bakery:
    '<path fill="#f3cf86" d="M15 9L54 13L48 54L9 50Z"/><path stroke="#97603d" d="M20 19L43 22M19 26L37 29M17 33L43 36M17 41L30 43"/><g fill="#fff5ce" stroke="none"><circle cx="39" cy="33" r="8"/><circle cx="45" cy="41" r="3"/><circle cx="29" cy="39" r="2"/></g>',
  cider_press:
    '<path fill="#b67236" d="M13 18L41 10L50 40L28 50Z"/><path fill="#efb15d" d="M15 23L43 15L49 35L26 44Z"/><ellipse cx="27" cy="15" rx="14" ry="7" fill="#ffda88" transform="rotate(-16 27 15)"/><path d="M33 30q-9-5-6 3q7 8 11-2q0-5-5-1m0-1l-2-4" fill="#aa482e"/>',
  kontor:
    '<path fill="#319792" d="M26 10Q32 6 39 15L54 38Q53 45 45 48L19 51Q8 49 12 36Z"/><path fill="#92d7bb" stroke="none" d="M29 12L17 37L43 45L50 38Z"/><path stroke="#e0fff1" d="M16 34L26 16M32 17L45 37"/>',
  market:
    '<path fill="#ef9565" d="M24 44Q-2 30 12 17Q19 8 32 17Q43 23 29 44Z"/><path d="M24 41L12 20M26 39L22 16M28 40L32 19" fill="none"/><path fill="#fcde94" d="M30 50Q17 28 37 22Q58 20 56 41L37 53Z"/><path fill="none" d="M35 48L32 29M36 49L45 26M38 50L54 35"/>',
  school:
    '<path fill="#efe0aa" d="M10 14L51 10L55 50L14 54Z"/><path d="M20 46Q23 19 46 16M16 25L50 42" stroke="#a9773f" fill="none" stroke-dasharray="3 4"/><g fill="#22546e" stroke="none"><circle cx="27" cy="32" r="9"/><circle cx="38" cy="23" r="3"/><circle cx="19" cy="42" r="3"/></g>',
  library:
    '<path fill="#ffefc0" d="M10 17L26 11L38 19L54 14V47L38 53L26 45L10 50Z"/><path fill="#edc379" d="M26 11L38 19V53L26 45Z"/><path fill="none" stroke="#3b8492" stroke-width="3" d="M14 37L21 30L36 42L50 25"/><path d="M41 23L47 30M47 23L41 30" stroke="#b8422f"/>',
  smithy:
    '<path fill="#b07c46" d="M40 11L47 15L23 55L16 51Z"/><path fill="#55858b" d="M16 14L23 5L57 25L50 36Z"/><path stroke="#b7e5df" d="M25 10L52 26"/><path fill="#fcce65" d="M37 14L44 18L38 28L31 23Z"/>',
  fountain:
    '<path fill="#ffedba" d="M11 12L55 15L52 52L9 49Z"/><path d="M14 26L49 28M14 32L49 34M14 38L49 40" stroke="#b9896a" stroke-width="1"/><path d="M26 38V21L39 23V37L36 36V26L28 24V38Z" fill="#473425"/><ellipse cx="23" cy="39" rx="5" ry="3"/><ellipse cx="35" cy="37" rx="5" ry="3"/><path fill="#358e8f" d="M43 32Q45 21 51 24L55 25Q49 25 50 30L43 36L40 40Z"/>',
};
export function keepsake(key: Project) {
  return `<svg class="folk-keepsake" viewBox="0 0 64 64" aria-hidden="true" stroke="#6e4527" fill="#513624" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.7">${shapes[key]}</svg>`;
}
