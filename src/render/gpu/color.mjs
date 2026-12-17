const srgbToLinear = c => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));

/** Linear `[r, g, b]` for an sRGB hex colour, matching the game's materials bit for bit. */
export function linearRgbFromHex(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(c => srgbToLinear(c / 255));
}
