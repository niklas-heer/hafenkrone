import * as THREE from "#island-scene";

export interface PaintedMaterialBank {
  quay: THREE.MeshStandardMaterial;
  plasterFachwerk: THREE.MeshStandardMaterial;
  plasterPlain: THREE.MeshStandardMaterial;
  stoneMasonry: THREE.MeshStandardMaterial;
  stoneDark: THREE.MeshStandardMaterial;
  timberLog: THREE.MeshStandardMaterial;
  woodPlank: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  roofTerracotta: THREE.MeshStandardMaterial;
  roofCrimson: THREE.MeshStandardMaterial;
  roofShingle: THREE.MeshStandardMaterial;
  roofSlate: THREE.MeshStandardMaterial;
  roofGreen: THREE.MeshStandardMaterial;
  cobble: THREE.MeshStandardMaterial;
  roadDirt: THREE.MeshStandardMaterial;
  sailCloth: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  windowGlow: THREE.MeshStandardMaterial;
  stripeRed: THREE.MeshStandardMaterial;
  stripeOchre: THREE.MeshStandardMaterial;
  stripeBlue: THREE.MeshStandardMaterial;
  foliagePineDark: THREE.MeshStandardMaterial;
  foliagePineLight: THREE.MeshStandardMaterial;
  foliageOak: THREE.MeshStandardMaterial;
  foliageOakSun: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  woolWhite: THREE.MeshStandardMaterial;
  skinTone: THREE.MeshStandardMaterial;
  copperPatina: THREE.MeshStandardMaterial;
  lighthouseBand: THREE.MeshStandardMaterial;
  ropeHemp: THREE.MeshStandardMaterial;
  pennantRed: THREE.MeshStandardMaterial;
  pennantOchre: THREE.MeshStandardMaterial;
  pennantBlue: THREE.MeshStandardMaterial;
  pennantCream: THREE.MeshStandardMaterial;
  ironDark: THREE.MeshStandardMaterial;
  /** Crops leave the fields and trees in winter. */
  fieldStone: THREE.MeshStandardMaterial;
  fieldStoneRust: THREE.MeshStandardMaterial;
  wheatPale: THREE.MeshStandardMaterial;
  wheatRipe: THREE.MeshStandardMaterial;
  hangingFruit: THREE.MeshStandardMaterial;
  /** Clear panes to look through, and the water of the fountains. */
  glass: THREE.MeshStandardMaterial;
  fountain: THREE.MeshStandardMaterial;
}

/** Deterministic integer hash in [0, 1) for painterly procedural textures. */
function texHash(x: number, y: number, seed = 1): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** The renderer reads every painted texture back once. On a canvas that lives on
 * the GPU each of these reads would stall the launch for several milliseconds. */
export const READ_BACK: CanvasRenderingContext2DSettings = { willReadFrequently: true };

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeat = 1,
  linear = false,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", READ_BACK);
  if (ctx) {
    draw(ctx, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeat !== 1) {
    tex.repeat.set(repeat, repeat);
  }
  tex.anisotropy = 4;
  return tex;
}

type RoofTileStyle = "terracotta" | "shingle" | "slate";

// Broad patina survives a few levels of mipmapping. Wrap at both edges so
// the same brush marks can cross a ridge or run along a long foundation.
function weatherPaint(ctx: CanvasRenderingContext2D, size: number, colour: string, seed: number) {
  for (let i = 0; i < 21; i++) {
    const x = texHash(i, 1, seed) * size, y = texHash(i, 2, seed) * size;
    const r = (0.055 + .18 * texHash(i, 3, seed)) * size;
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      const cx = x + dx, cy = y + dy;
      if (cx < -r || cy < -r || cx > size + r || cy > size + r) continue;
      const shade = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      shade.addColorStop(0, colour);
      shade.addColorStop(1, "transparent");
      ctx.fillStyle = shade;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
}

/**
 * Painterly historic roof tile texture with overlapping courses, sunlit top ridges,
 * soft cast bottom shadows, subtle weathering, and optional lichen flecks.
 */
function makeRoofTexture(
  base: string,
  light: string,
  dark: string,
  accent: string,
  style: RoofTileStyle,
): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, s) => {
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, s, s);

    const rows = style === "shingle" ? 10 : 12;
    const cols = style === "shingle" ? 12 : 10;
    const rh = s / rows;
    const cw = s / cols;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const h = texHash((c + cols) % cols + 17, r + 31, style === "shingle" ? 9 : 3);
        const x = c * cw + offset;
        const y = r * rh;
        const w = cw - (style === "shingle" ? 1.5 : 1.2);
        const tileH = rh * (style === "shingle" ? 1.06 : 1.12);

        // Soft cast shadow beneath each overlapping tile course
        ctx.fillStyle = "rgba(28, 14, 8, 0.34)";
        ctx.beginPath();
        if (style === "slate") {
          ctx.moveTo(x + 1, y + 3);
          ctx.lineTo(x + w, y + 3);
          ctx.lineTo(x + w, y + tileH * 0.65 + 2.5);
          ctx.quadraticCurveTo(x + w * 0.5, y + tileH + 3.5, x + 1, y + tileH * 0.65 + 2.5);
          ctx.closePath();
        } else {
          const rad = style === "shingle" ? 2 : 7;
          ctx.roundRect(x + 0.8, y + 2.5, w, tileH, [0, 0, rad, rad]);
        }
        ctx.fill();

        // Tile body with vertical sunlight gradient
        const grad = ctx.createLinearGradient(x, y, x, y + tileH);
        const topCol = h < 0.25 ? light : h > 0.78 ? accent : base;
        const botCol = h > 0.65 ? dark : base;
        grad.addColorStop(0, topCol);
        grad.addColorStop(0.55, h < 0.3 ? light : base);
        grad.addColorStop(1, botCol);
        ctx.fillStyle = grad;

        ctx.beginPath();
        if (style === "slate") {
          ctx.moveTo(x + 0.6, y);
          ctx.lineTo(x + w, y);
          ctx.lineTo(x + w, y + tileH * 0.62);
          ctx.quadraticCurveTo(x + w * 0.5, y + tileH, x + 0.6, y + tileH * 0.62);
          ctx.closePath();
        } else {
          const rad = style === "shingle" ? 2 : 7;
          ctx.roundRect(x + 0.6, y, w, tileH, [0, 0, rad, rad]);
        }
        ctx.fill();

        // Subtle sunlit ridge catchlight & wood/clay texture strokes
        if (style === "terracotta") {
          ctx.fillStyle = "rgba(255, 240, 210, 0.16)";
          ctx.fillRect(x + w * 0.22, y + 1.5, w * 0.24, tileH * 0.65);
          ctx.strokeStyle = "rgba(44, 18, 10, 0.28)";
          ctx.lineWidth = 1.1;
          ctx.stroke();
        } else if (style === "shingle") {
          ctx.strokeStyle = "rgba(62, 34, 14, 0.24)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x + w * 0.35, y + 1);
          ctx.lineTo(x + w * 0.35, y + tileH - 1);
          ctx.moveTo(x + w * 0.7, y + 1);
          ctx.lineTo(x + w * 0.7, y + tileH - 1);
          ctx.stroke();
        } else {
          ctx.strokeStyle = "rgba(210, 228, 242, 0.2)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Water and lichen gather at the lower lip of a tile. Keep the
        // upper ridges clean and vary the exposed courses in short runs.
        const age = texHash(Math.floor((c + cols) % cols / 3), r, 72);
        if (age > .55) {
          ctx.fillStyle = style === "slate" ? "#bed9d43d" : "#643a214a";
          ctx.fillRect(x + 2, y + rh * .79, w - 4, rh * (.08 + h * .11));
        }
        if (h > 0.89 && style !== "slate") {
          ctx.fillStyle = "rgba(92, 126, 68, 0.22)";
          ctx.beginPath();
          ctx.ellipse(x + w * 0.5, y + tileH * 0.72, w * 0.24, rh * 0.16, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  });
}

function makeRoofBumpTexture(style: RoofTileStyle): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#303030";
      ctx.fillRect(0, 0, s, s);
      const rows = style === "shingle" ? 10 : 12;
      const cols = style === "shingle" ? 12 : 10;
      const rh = s / rows;
      const cw = s / cols;

      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + offset;
          const y = r * rh;
          const grad = ctx.createLinearGradient(x, y, x, y + rh);
          grad.addColorStop(0, "#707070");
          grad.addColorStop(0.75, "#e2e2e2");
          grad.addColorStop(1, "#262626");
          ctx.fillStyle = grad;
          ctx.fillRect(x + 0.8, y + 0.5, cw - 1.6, rh - 0.8);
        }
      }
    },
    1,
    true,
  );
}

/**
 * Rich Hanseatic half-timbered plaster texture (Fachwerk):
 * sunlit troweled limewash bays, weathered oak rails/posts, diagonal braces,
 * wood grain, peg accents, and soft ambient occlusion under horizontal timbers.
 * (Real 3D recessed windows are modeled on every facade instead of flat painted squares.)
 */
function makeFachwerkTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, s) => {
    // Warm sunlit coastal limewash plaster base
    const baseGrad = ctx.createLinearGradient(0, 0, 0, s);
    baseGrad.addColorStop(0, "#f6edd8");
    baseGrad.addColorStop(0.65, "#efe2c6");
    baseGrad.addColorStop(1, "#e2d2b0");
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, s, s);

    // Painterly plaster trowel grain
    for (let i = 0; i < 320; i++) {
      const rx = texHash(i, 1, 7) * s;
      const ry = texHash(i, 2, 7) * s;
      const rw = 8 + texHash(i, 3, 7) * 16;
      const rh = 3 + texHash(i, 4, 7) * 6;
      ctx.fillStyle =
        i % 3 === 0
          ? "rgba(255, 252, 240, 0.2)"
          : i % 3 === 1
            ? "rgba(182, 158, 120, 0.13)"
            : "rgba(198, 168, 126, 0.09)";
      ctx.fillRect(rx, ry, rw, rh);
    }

    const b = 16;
    const midY = s * 0.5;
    const midX = s * 0.5;

    // Soft ambient-occlusion shadow painted onto plaster alongside timber beams
    ctx.fillStyle = "rgba(68, 44, 24, 0.16)";
    ctx.fillRect(0, b, s, 6);
    ctx.fillRect(0, midY + b / 2, s, 6);
    ctx.fillRect(b, 0, 4, s);
    ctx.fillRect(midX + b / 2, 0, 4, s);

    // Draw weathered walnut-oak timber helper
    const drawBeam = (x: number, y: number, w: number, h: number, horiz: boolean): void => {
      const grad = horiz
        ? ctx.createLinearGradient(x, y, x, y + h)
        : ctx.createLinearGradient(x, y, x + w, y);
      grad.addColorStop(0, "#6e4b2c");
      grad.addColorStop(0.45, "#593b21");
      grad.addColorStop(1, "#422915");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      // Subtle timber grain streaks
      ctx.strokeStyle = "rgba(32, 18, 8, 0.28)";
      ctx.lineWidth = 1;
      const lines = 3;
      for (let k = 1; k <= lines; k++) {
        ctx.beginPath();
        if (horiz) {
          const ly = y + (h / (lines + 1)) * k;
          ctx.moveTo(x, ly);
          ctx.lineTo(x + w, ly);
        } else {
          const lx = x + (w / (lines + 1)) * k;
          ctx.moveTo(lx, y);
          ctx.lineTo(lx, y + h);
        }
        ctx.stroke();
      }
    };

    // Diagonal European knee-braces (Streben) in both upper and lower bays
    const drawBrace = (x1: number, y1: number, x2: number, y2: number): void => {
      ctx.strokeStyle = "rgba(52, 32, 16, 0.22)";
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(x1 + 2, y1 + 3);
      ctx.lineTo(x2 + 2, y2 + 3);
      ctx.stroke();

      ctx.strokeStyle = "#5c3d22";
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = "rgba(136, 98, 60, 0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1 - 2, y1 - 2);
      ctx.lineTo(x2 - 2, y2 - 2);
      ctx.stroke();
    };

    // Upper corner braces
    drawBrace(b * 0.7, midY - b * 0.3, midX - b * 0.4, b * 0.7);
    drawBrace(s - b * 0.7, midY - b * 0.3, midX + b * 0.4, b * 0.7);
    // Lower subtle K-braces
    drawBrace(b * 0.7, s - b * 0.7, midX * 0.55, midY + b * 0.3);
    drawBrace(s - b * 0.7, s - b * 0.7, s - midX * 0.55, midY + b * 0.3);

    // Main horizontal & vertical oak beams
    drawBeam(0, 0, s, b, true);
    drawBeam(0, s - b, s, b, true);
    drawBeam(0, midY - b / 2, s, b, true);
    drawBeam(0, 0, b, s, false);
    drawBeam(s - b, 0, b, s, false);
    drawBeam(midX - b / 2, 0, b, s, false);

    // Subtle oak peg dots at timber intersections
    ctx.fillStyle = "#3a2210";
    for (const px of [b * 0.5, midX, s - b * 0.5]) {
      for (const py of [b * 0.5, midY, s - b * 0.5]) {
        ctx.beginPath();
        ctx.arc(px, py, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

function makeFachwerkBumpTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#7a7a7a";
      ctx.fillRect(0, 0, s, s);
      const b = 8;
      ctx.fillStyle = "#e0e0e0";
      ctx.fillRect(0, 0, s, b);
      ctx.fillRect(0, s - b, s, b);
      ctx.fillRect(0, s / 2 - b / 2, s, b);
      ctx.fillRect(0, 0, b, s);
      ctx.fillRect(s - b, 0, b, s);
      ctx.fillRect(s / 2 - b / 2, 0, b, s);
      ctx.strokeStyle = "#d4d4d4";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(b, s / 2);
      ctx.lineTo(s / 2, b);
      ctx.moveTo(s - b, s / 2);
      ctx.lineTo(s / 2, b);
      ctx.stroke();
    },
    1,
    true,
  );
}

function makePlasterPlainTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, "#f7efdc");
    g.addColorStop(0.7, "#efe4ca");
    g.addColorStop(1, "#dfd0b0");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 200; i++) {
      const x = texHash(i, 1, 13) * s;
      const y = texHash(i, 2, 13) * s;
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,252,242,0.22)" : "rgba(176,154,118,0.12)";
      ctx.fillRect(x, y, 10, 4);
    }
  });
}

function makeStoneTexture(dark = false): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, s) => {
    // Clean sunlit recessed mortar bed (warm limestone vs silver-slate ashlar)
    ctx.fillStyle = dark ? "#868074" : "#b2a996";
    ctx.fillRect(0, 0, s, s);

    const rows = 8;
    const rh = s / rows;
    const lightPalette = ["#e8e2d3", "#dfd8c7", "#d8cfbd", "#efeae0", "#d4cab6"];
    const darkPalette = ["#b8b2a6", "#aca69a", "#c2bcb0", "#a19b90", "#b2aca0"];
    const palette = dark ? darkPalette : lightPalette;

    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * -44;
      let col = 0;
      while (x < s) {
        const h = texHash(col, r, dark ? 23 : 19);
        const w = 64 + Math.floor(h * 52);
        const bx = x + 3;
        const by = r * rh + 3;
        const bw = w - 6;
        const bh = rh - 6;
        const base = palette[Math.floor(h * palette.length)] ?? palette[0]!;

        ctx.fillStyle = base;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 5);
        ctx.fill();

        // Crisp sunlit top bevel & gentle lower bevel for dressed ashlar depth
        ctx.fillStyle = dark ? "rgba(240, 236, 224, 0.22)" : "rgba(255, 252, 244, 0.32)";
        ctx.fillRect(bx + 2, by + 2, bw - 4, 4);
        ctx.fillStyle = "rgba(62, 56, 48, 0.14)";
        ctx.fillRect(bx + 2, by + bh - 4, bw - 4, 4);

        // Subtle warm mineral variation (no dark mud spots)
        if (h > 0.55) {
          ctx.fillStyle = dark ? "rgba(255, 250, 238, 0.06)" : "rgba(140, 130, 114, 0.07)";
          ctx.fillRect(bx + bw * 0.18, by + bh * 0.32, bw * 0.38, bh * 0.24);
        }
        x += w;
        col++;
      }
    }
  });
}

function makeStoneBumpTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#343434";
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        let x = (r % 2) * -22;
        let col = 0;
        while (x < s) {
          const h = texHash(col, r, 19);
          const w = 32 + Math.floor(h * 26);
          const shade = 185 + Math.floor(h * 45);
          ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
          ctx.beginPath();
          ctx.roundRect(x + 1.5, r * rh + 1.5, w - 3, rh - 3, 2.5);
          ctx.fill();
          x += w;
          col++;
        }
      }
    },
    1,
    true,
  );
}

function paintQuay(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#584e42";
  ctx.fillRect(0, 0, 512, 512);
  function block(x: number, y: number, w: number, h: number, colour: string) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 1.9);
    ctx.fill();
    ctx.fillStyle = "rgba(255,244,208,.42)";
    ctx.fillRect(x+1, y, w-2, 1.1);
    ctx.fillStyle = "rgba(48,27,19,.32)";
    ctx.fillRect(x+1, y+h-1.6, w-2, 1.6);
  }
  const granite = ["#9a8b76","#afa18f","#998f86","#c0ab8e","#928579","#b6ac98"];
  const brick = ["#96715d","#9b7863","#83635b","#ae8267","#897569","#976e59"];
  // Small staggered setts with irregular granite headers at the edges.
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 30; x++) {
      const n = texHash(x,y,27);
      block(x*14-(y%2)*7, y*11, 12.8, 9.5+n, granite[Math.floor(n*6)]!);
    }
  }
  for (let side = 0; side < 4; side++) {
    ctx.save();
    ctx.translate(200, 200);
    ctx.rotate(side * Math.PI / 2);
    ctx.fillStyle = "#514639";
    ctx.fillRect(-196,-196,371,22);
    for (let i=0; i<10; i++) block(-192 + i*36.6, -192, 35.5, 16, granite[Math.floor(texHash(side,i,5)*6)]!);
    ctx.restore();
  }
  // Diffuse contact underneath the warehouse, pilings and bollards.
  function shade(x: number, y: number, r: number, strength: number) {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(34,22,17,${strength})`);
    grad.addColorStop(1,"rgba(34,22,17,0)");
    ctx.fillStyle=grad;
    ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  shade(182,170,215,.74);
  shade(80,305,56,.82);
  shade(325,292,62,.93);
  shade(145,325,42,.75);
  for (const x of [42,190,360]) shade(x,362,21,.85);
  for (let i=0; i<13; i++) block(8 + i*38.15,400,37,13,granite[i%6]!);
  for (let y=0; y<9; y++) {
    for (let x=0; x<23; x++) {
      const n = texHash(x,y,95);
      block(x*24-(y%2)*12,418+y*10,22.8,8.9,brick[Math.floor(n*6)]!);
    }
  }
  const damp = ctx.createLinearGradient(0,413,0,505);
  damp.addColorStop(0,"#301c13d8");
  damp.addColorStop(.24,"#48271915");
  damp.addColorStop(.6,"#2b363647");
  damp.addColorStop(1,"#122e30e6");
  ctx.fillStyle = damp;
  ctx.fillRect(0,413,512,99);
  // Irregular high-water marks on the seaward courses.
  for (let x = 0; x < 512; x++) {
    const edge = 471 + Math.sin(x * .13) * 2 + Math.cos(x * .06) * 4 + texHash(x, 0, 7) * 5;
    ctx.fillStyle = "#132b28a8";
    ctx.fillRect(x, edge, 1, 512 - edge);
    ctx.fillStyle = "#d4c5974c";
    ctx.fillRect(x, edge - 1, 1, 2);
  }
  for(let i=0;i<1150;i++){
    const x=texHash(i,1,7)*512, y=505-43*texHash(i,2,7)**2;
    ctx.fillStyle=i%3 ? "#304c396b" : "#7e88384d";
    ctx.fillRect(x,y,1+texHash(i,3,7)*5,1+texHash(i,4,7)*3);
  }
  // Mineral flecks and mortar wear. Seeded once, never sampled per frame.
  for(let i=0;i<12500;i++){
    ctx.fillStyle=i%2 ? "#fff6cd24" : "#351f1424";
    ctx.fillRect(texHash(i,1,17)*512,texHash(i,2,17)*512,1+texHash(i,3,17)*2,1);
  }
}

/**
 * Hand-laid setts for a seamless square: rows of uneven height filled with
 * stones of uneven width. The colour and the relief draw the same stones.
 */
function forEachSett(s: number, draw: (outline: Array<[number, number]>, hash: number, hash2: number) => void): void {
  const rows = 12;
  const heights = Array.from({ length: rows }, (_, r) => 0.82 + texHash(r, 3, 41) * 0.36);
  const total = heights.reduce((sum, h) => sum + h, 0);
  let top = 0;
  for (let row = 0; row < rows; row++) {
    const height = (heights[row]! / total) * s;
    const count = 10 + Math.floor(texHash(row, 5, 43) * 4);
    const widths = Array.from({ length: count }, (_, c) => 0.72 + texHash(c, row, 47) * 0.62);
    const sum = widths.reduce((all, w) => all + w, 0);
    let left = texHash(row, 9, 53) * s;
    for (let c = 0; c < count; c++) {
      const width = (widths[c]! / sum) * s;
      const gap = s * 0.0052;
      const jitter = (k: number) => (texHash(c * 8 + k, row, 59) - 0.5) * s * 0.011;
      const x0 = left + gap, x1 = left + width - gap, y0 = top + gap, y1 = top + height - gap;
      const cut = Math.min(width, height) * 0.2;
      const outline: Array<[number, number]> = [
        [x0 + cut + jitter(0), y0], [x1 - cut + jitter(1), y0 + Math.abs(jitter(2)) * 0.7],
        [x1, y0 + cut + jitter(3)], [x1 - Math.abs(jitter(4)) * 0.7, y1 - cut],
        [x1 - cut + jitter(5), y1], [x0 + cut + jitter(6), y1 - Math.abs(jitter(7)) * 0.7],
        [x0, y1 - cut + jitter(2)], [x0 + Math.abs(jitter(5)) * 0.7, y0 + cut],
      ];
      for (const shift of [0, -s]) {
        if (left + width + shift < 0 || left + shift > s) continue;
        draw(outline.map(([x, y]) => [x + shift, y]), texHash(c, row, 61), texHash(c, row, 67));
      }
      left += width;
    }
    top += height;
  }
}

function pathSett(ctx: CanvasRenderingContext2D, outline: Array<[number, number]>, shrink = 0): void {
  const mx = outline.reduce((sum, p) => sum + p[0], 0) / outline.length;
  const my = outline.reduce((sum, p) => sum + p[1], 0) / outline.length;
  const at = outline.map(([x, y]) => [x + (mx - x) * shrink, y + (my - y) * shrink] as const);
  ctx.beginPath();
  // Curves through the middles of the edges round every corner.
  for (let k = 0; k <= at.length; k++) {
    const p = at[k % at.length]!;
    const n = at[(k + 1) % at.length]!;
    const x = (p[0] + n[0]) / 2, y = (p[1] + n[1]) / 2;
    if (k === 0) ctx.moveTo(x, y);
    else ctx.quadraticCurveTo(p[0], p[1], x, y);
  }
  ctx.fill();
}

function makeCobbleTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, s) => {
    ctx.fillStyle = "#8f8676";
    ctx.fillRect(0, 0, s, s);
    // Mostly pale granite, with some warm, some blue and a few dark stones.
    const colors = ["#ddd5c4", "#d2cabb", "#e4dccb", "#cbc6bb", "#d8cbb2", "#c3c4c0", "#dfd8ca", "#b9b2a5"];
    forEachSett(s, (outline, hash, hash2) => {
      ctx.fillStyle = "rgba(70, 62, 50, 0.45)";
      pathSett(ctx, outline.map(([x, y]) => [x + s * 0.0014, y + s * 0.0024]));
      ctx.fillStyle = colors[Math.floor(hash * colors.length)] ?? colors[0]!;
      pathSett(ctx, outline);
      ctx.fillStyle = `rgba(255, 251, 240, ${0.1 + hash2 * 0.16})`;
      pathSett(ctx, outline.map(([x, y]) => [x - s * 0.0012, y - s * 0.0016]), 0.24);
    });
    for (let k = 0; k < 900; k++) {
      ctx.fillStyle = k % 2 ? "rgba(66, 58, 48, 0.13)" : "rgba(255, 252, 244, 0.14)";
      const size = 1 + texHash(k, 5, 73) * 1.8;
      ctx.fillRect(texHash(k, 1, 71) * s, texHash(k, 2, 71) * s, size, size);
    }
  });
}

function makeCobbleBumpTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#222222";
      ctx.fillRect(0, 0, s, s);
      forEachSett(s, (outline, hash) => {
        for (const [shrink, base] of [[0, 120], [0.16, 172], [0.34, 200]] as const) {
          const v = Math.round(base + hash * 42);
          ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
          pathSett(ctx, outline, shrink);
        }
      });
    },
    1,
    true,
  );
}

function makeLogTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, s) => {
    const count = 8;
    const lh = s / count;
    for (let i = 0; i < count; i++) {
      const y = i * lh;
      const g = ctx.createLinearGradient(0, y, 0, y + lh);
      g.addColorStop(0, "#4a2c14");
      g.addColorStop(0.14, "#c28f58");
      g.addColorStop(0.45, "#a6733f");
      g.addColorStop(0.84, "#7a4e26");
      g.addColorStop(1, "#3d220e");
      ctx.fillStyle = g;
      ctx.fillRect(0, y, s, lh);

      // Horizontal wood fiber grain & knots
      ctx.strokeStyle = "rgba(56, 32, 14, 0.25)";
      ctx.lineWidth = 1.2;
      for (let k = 0; k < 4; k++) {
        const gy = y + lh * (0.22 + k * 0.18);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(s * 0.33, gy + 1.5, s * 0.66, gy - 1.5, s, gy);
        ctx.stroke();
      }
      const knotX = texHash(i, 5, 51) * (s - 30) + 15;
      ctx.fillStyle = "rgba(56, 32, 14, 0.32)";
      ctx.beginPath();
      ctx.ellipse(knotX, y + lh * 0.52, 8, 3.5, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makeWoodPlankTexture(dark: boolean): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, s) => {
    const planks = 8;
    const ph = s / planks;
    const lightPalette = ["#c2905a", "#b6834e", "#ca9862", "#ad7b47"];
    const darkPalette = ["#644226", "#583920", "#6d4a2c", "#4f321b"];
    const pal = dark ? darkPalette : lightPalette;

    for (let i = 0; i < planks; i++) {
      const y = i * ph;
      const h = texHash(i, 3, dark ? 71 : 67);
      ctx.fillStyle = pal[Math.floor(h * pal.length)] ?? pal[0]!;
      ctx.fillRect(0, y, s, ph);

      // Subtle sunlit upper edge & plank gap seam
      ctx.fillStyle = dark ? "rgba(180, 134, 86, 0.1)" : "rgba(255, 232, 192, 0.16)";
      ctx.fillRect(0, y + 1, s, 2);
      ctx.fillStyle = "rgba(28, 16, 8, 0.42)";
      ctx.fillRect(0, y + ph - 2, s, 2);

      // Fine woodgrain streaks
      ctx.strokeStyle = dark ? "rgba(24, 13, 6, 0.24)" : "rgba(86, 52, 24, 0.18)";
      ctx.lineWidth = 1;
      for (let g = 0; g < 3; g++) {
        const gy = y + ph * (0.25 + g * 0.24);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(s, gy + (texHash(i, g, 73) - 0.5) * 3);
        ctx.stroke();
      }

      // Vertical butt-joint + iron peg dots
      const jointX = Math.floor(texHash(i, 9, 77) * (s - 40) + 20);
      ctx.fillStyle = "rgba(28, 16, 8, 0.36)";
      ctx.fillRect(jointX, y, 2, ph);
      ctx.fillStyle = "rgba(24, 14, 8, 0.45)";
      ctx.beginPath();
      ctx.arc(jointX - 5, y + ph * 0.32, 1.8, 0, Math.PI * 2);
      ctx.arc(jointX - 5, y + ph * 0.68, 1.8, 0, Math.PI * 2);
      ctx.arc(jointX + 7, y + ph * 0.32, 1.8, 0, Math.PI * 2);
      ctx.arc(jointX + 7, y + ph * 0.68, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makeWoodBumpTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#b8b8b8";
      ctx.fillRect(0, 0, s, s);
      const planks = 8;
      const ph = s / planks;
      for (let i = 0; i < planks; i++) {
        const y = i * ph;
        ctx.fillStyle = "#2c2c2c";
        ctx.fillRect(0, y + ph - 1.5, s, 1.5);
        ctx.fillStyle = "#d8d8d8";
        ctx.fillRect(0, y + 1, s, 1.5);
      }
    },
    1,
    true,
  );
}

/** Cozy candlelit & sunlit leaded-glass mullion window texture. */
function makeWindowGlowTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    // Sky in the upper panes, warm lamplight on the sill.
    const rad = ctx.createLinearGradient(0, 0, s * .18, s);
    rad.addColorStop(0, "#345065");
    rad.addColorStop(.28, "#97c9d4");
    rad.addColorStop(.52, "#536469");
    rad.addColorStop(.76, "#e5aa5e");
    rad.addColorStop(1, "#ffda85");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, s, s);

    // Subtle sunlit upper sky reflection corner
    ctx.fillStyle = "rgba(255, 252, 236, 0.32)";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(s * 0.65, 0);
    ctx.lineTo(0, s * 0.55);
    ctx.closePath();
    ctx.fill();

    // Fine leaded-glass diamond cames
    ctx.strokeStyle = "rgba(62, 42, 24, 0.45)";
    ctx.lineWidth = 2;
    const step = s / 4;
    for (let k = -s; k <= s * 2; k += step) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + s, s);
      ctx.moveTo(k + s, 0);
      ctx.lineTo(k, s);
      ctx.stroke();
    }

    // Main cross mullions & sash border
    ctx.strokeStyle = "#48301a";
    ctx.lineWidth = 7;
    ctx.strokeRect(3, 3, s - 6, s - 6);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, 0);
    ctx.lineTo(s * 0.5, s);
    ctx.moveTo(0, s * 0.33);
    ctx.lineTo(s, s * 0.33);
    ctx.stroke();
  });
}

function makeStripeTexture(stripeColor: string): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = "#faf2de";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = stripeColor;
    for (let x = 0; x < s; x += 32) {
      ctx.fillRect(x, 0, 16, s);
    }
    // Woven canvas cross-threads & soft drape shading
    ctx.fillStyle = "rgba(50, 32, 16, 0.08)";
    for (let y = 0; y < s; y += 6) {
      ctx.fillRect(0, y, s, 1.5);
    }
    const drape = ctx.createLinearGradient(0, 0, 0, s);
    drape.addColorStop(0, "rgba(255, 250, 236, 0.14)");
    drape.addColorStop(0.75, "rgba(0, 0, 0, 0)");
    drape.addColorStop(1, "rgba(42, 24, 12, 0.22)");
    ctx.fillStyle = drape;
    ctx.fillRect(0, 0, s, s);
  });
}

function makeSailTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, (ctx, s) => {
    // Sunlit woven linen canvas
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, "#fcf5e4");
    grad.addColorStop(0.55, "#f7ecd2");
    grad.addColorStop(1, "#e7d7b4");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Woven cloth panel seams & reefing stitch rows
    ctx.strokeStyle = "rgba(138, 112, 74, 0.46)";
    ctx.lineWidth = 2;
    for (let x = 32; x < s; x += 32) {
      const fold = ctx.createLinearGradient(x - 32, 0, x, 0);
      fold.addColorStop(0, "#5936123d");
      fold.addColorStop(.4, "#fffdeb38");
      fold.addColorStop(1, "#7b501826");
      ctx.fillStyle = fold;
      ctx.fillRect(x - 32, 0, 32, s);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, s);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(128, 102, 66, 0.22)";
    ctx.lineWidth = 1.5;
    for (const ry of [s * 0.22, s * 0.78]) {
      ctx.beginPath();
      ctx.moveTo(0, ry);
      ctx.lineTo(s, ry);
      ctx.stroke();
    }

    // Crisp Hanseatic crimson-and-gold horizontal heraldic bands
    ctx.fillStyle = "#c43f2d";
    ctx.fillRect(0, s * 0.39, s, s * 0.22);
    ctx.fillStyle = "#e3a634";
    ctx.fillRect(0, s * 0.42, s, s * 0.16);

    // Original Hafenkrone maritime compass-diamond crest in center
    ctx.fillStyle = "#b93927";
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.24);
    ctx.lineTo(s * 0.66, s * 0.5);
    ctx.lineTo(s * 0.5, s * 0.76);
    ctx.lineTo(s * 0.34, s * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#f4c450";
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.31);
    ctx.lineTo(s * 0.6, s * 0.5);
    ctx.lineTo(s * 0.5, s * 0.69);
    ctx.lineTo(s * 0.4, s * 0.5);
    ctx.closePath();
    ctx.fill();

    // Subtle hem border
    ctx.strokeStyle = "rgba(116, 90, 56, 0.4)";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, s - 6, s - 6);
  });
}

function makeWoolTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = "#f7f1e3";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 120; i++) {
      const x = texHash(i, 1, 89) * s;
      const y = texHash(i, 2, 89) * s;
      const r = 6 + texHash(i, 3, 89) * 7;
      ctx.fillStyle = i % 2 === 0 ? "rgba(255, 253, 246, 0.55)" : "rgba(210, 198, 174, 0.24)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makeBarkTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, (ctx, s) => {
    ctx.fillStyle = "#694528";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 180; i++) {
      const x = texHash(i, 1, 97) * s;
      const y = texHash(i, 2, 97) * s;
      const w = 2.5 + texHash(i, 3, 97) * 5.5;
      const h = 18 + texHash(i, 4, 97) * 42;
      ctx.fillStyle = i % 2 === 0 ? "rgba(38, 21, 10, 0.36)" : "rgba(142, 98, 60, 0.24)";
      ctx.fillRect(x, y, w, h);
    }
  });
}

/** Seamless painterly leaf-cluster or conifer-needle canvas texture. */
function makeFoliageTexture(
  base: string,
  light: string,
  dark: string,
  needles: boolean,
  seed: number,
): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, (ctx, s) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    const count = needles ? 340 : 240;
    for (let i = 0; i < count; i++) {
      const cx = texHash(i, 1, seed) * s;
      const cy = texHash(i, 2, seed) * s;
      const angle = texHash(i, 3, seed) * Math.PI * 2;
      const rx = needles ? (3 + texHash(i, 4, seed) * 5) : (8 + texHash(i, 4, seed) * 11);
      const ry = needles ? (11 + texHash(i, 5, seed) * 14) : (5 + texHash(i, 5, seed) * 7);
      const tone = texHash(i, 6, seed);
      ctx.fillStyle = tone < 0.34 ? dark : tone > 0.68 ? light : base;
      ctx.globalAlpha = 0.62 + tone * 0.28;
      for (const ox of [-s, 0, s]) {
        for (const oy of [-s, 0, s]) {
          const x = cx + ox;
          const y = cy + oy;
          if (x < -24 || y < -24 || x > s + 24 || y > s + 24) continue;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
    ctx.globalAlpha = 1;
  });
}

function makeFoliageBumpTexture(needles: boolean): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#525252";
      ctx.fillRect(0, 0, s, s);
      const count = needles ? 320 : 220;
      for (let i = 0; i < count; i++) {
        const cx = texHash(i, 1, needles ? 131 : 137) * s;
        const cy = texHash(i, 2, needles ? 131 : 137) * s;
        const angle = texHash(i, 3, needles ? 131 : 137) * Math.PI * 2;
        const rx = needles ? (3 + texHash(i, 4, 131) * 4) : (7 + texHash(i, 4, 137) * 10);
        const ry = needles ? (10 + texHash(i, 5, 131) * 12) : (5 + texHash(i, 5, 137) * 6);
        const v = Math.round(135 + texHash(i, 6, needles ? 131 : 137) * 105);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        for (const ox of [-s, 0, s]) {
          for (const oy of [-s, 0, s]) {
            const x = cx + ox;
            const y = cy + oy;
            if (x < -20 || y < -20 || x > s + 20 || y > s + 20) continue;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(angle);
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
    },
    1,
    true,
  );
}

function makeLighthouseBandTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, (ctx, s) => {
    // Warm sunlit coastal limewash plaster
    ctx.fillStyle = "#f7f0df";
    ctx.fillRect(0, 0, s, s);

    // Subtle hand-troweled limewash texture, drawn wrapped so no speck breaks at the seam
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = i % 2 === 0 ? "rgba(186, 168, 134, 0.14)" : "rgba(255, 253, 246, 0.24)";
      const x = (i * 41) % s;
      const y = (i * 67) % s;
      ctx.fillRect(x, y, 10, 5);
      if (x + 10 > s) ctx.fillRect(x - s, y, 10, 5);
    }

    // Twin maritime crimson helix bands. Each band climbs exactly one texture height per
    // turn, so with wrapping in both directions its ends meet with no seam on the tower.
    const bandWidth = s * 0.17;
    const edge = 3;
    const drawBand = (y0: number, height: number, color: string): void => {
      ctx.fillStyle = color;
      for (let tx = -1; tx <= 1; tx++) {
        for (let ty = -2; ty <= 1; ty++) {
          const ox = tx * s;
          const oy = y0 + ty * s;
          ctx.beginPath();
          ctx.moveTo(ox, oy + s);
          ctx.lineTo(ox + s, oy);
          ctx.lineTo(ox + s, oy + height);
          ctx.lineTo(ox, oy + s + height);
          ctx.closePath();
          ctx.fill();
        }
      }
    };
    for (const y0 of [s * 0.08, s * 0.58]) {
      drawBand(y0, bandWidth, "#c43f2d");
      drawBand(y0, edge, "rgba(242, 136, 108, 0.22)");
      drawBand(y0 + bandWidth - edge, edge, "rgba(110, 26, 18, 0.3)");
    }

    // Stagger the joints beneath both the whitewash and painted stripes.
    for (let row = 0; row < 24; row++) {
      const y = row * s / 24;
      ctx.fillStyle = "rgba(64, 43, 36, .34)";
      ctx.fillRect(0, y, s, 1.5);
      ctx.fillStyle = "rgba(255, 242, 191, .45)";
      ctx.fillRect(0, y + 1.5, s, 1.25);
      for (let col = -1; col < 12; col++) {
        const x = (col + (row % 2) * .5) * s / 12;
        ctx.fillStyle = "rgba(60, 33, 25, .26)";
        ctx.fillRect(x, y, 1.25, s / 24);
        ctx.fillStyle = `rgba(99, 64, 40, ${((col + 9) * 7 + row * 11) % 13 / 100})`;
        ctx.fillRect(x, y + 1, s / 12, s / 24 - 1);
      }
    }
    weatherPaint(ctx, s, "#6742264c", 93);
  });
}

function makeCopperPatinaTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, "#55a894");
    grad.addColorStop(0.5, "#3f8474");
    grad.addColorStop(1, "#4e6d5b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Standing copper seam ribs with sunlit highlight
    for (let x = 0; x < s; x += 16) {
      ctx.fillStyle = "rgba(24, 56, 48, 0.42)";
      ctx.fillRect(x, 0, 2, s);
      ctx.fillStyle = "rgba(166, 228, 210, 0.26)";
      ctx.fillRect(x + 2, 0, 1.5, s);
    }

    // Soft sunlit verdigris patina mottling
    for (let i = 0; i < 100; i++) {
      ctx.fillStyle = i % 3 === 0 ? "rgba(156, 220, 200, 0.2)" : "rgba(196, 134, 86, 0.11)";
      ctx.fillRect((i * 29) % s, (i * 47) % s, 8, 6);
    }
  });
}

/** Seamless sunlit ocean surface texture with painterly ripples and dappled variation. */
export function createWaterDetailTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#e6f5fa";
      ctx.fillRect(0, 0, s, s);

      for (let i = 0; i < 48; i++) {
        const y = (i / 48) * s;
        const amp = 4 + (i % 4) * 1.8;
        ctx.strokeStyle =
          i % 3 === 0
            ? "rgba(255, 255, 255, 0.22)"
            : i % 3 === 1
              ? "rgba(165, 222, 238, 0.24)"
              : "rgba(92, 162, 194, 0.16)";
        ctx.lineWidth = 2 + (i % 3);
        ctx.beginPath();
        for (let x = 0; x <= s; x += 8) {
          const wy = y + Math.sin((x / s) * Math.PI * 4 + i * 1.1) * amp;
          if (x === 0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }

      for (let i = 0; i < 64; i++) {
        const cx = (i * 53 + 17) % s;
        const cy = (i * 89 + 31) % s;
        const rx = 10 + (i % 5) * 4;
        const ry = 4 + (i % 3) * 2;
        ctx.fillStyle = i % 2 === 0 ? "rgba(255, 252, 236, 0.14)" : "rgba(110, 190, 215, 0.12)";
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    18,
  );
}

/** Feathered lacy shoreline seafoam texture for coastal lapping waves. */
export function createSeafoamTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", READ_BACK);
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);

    for (let x = 0; x < 256; x += 2) {
      const t = (x / 256) * Math.PI * 2;
      const wave1 = Math.sin(t * 3) * 5 + Math.cos(t * 7) * 2.5;
      const wave2 = Math.sin(t * 5 + 1.4) * 4 + Math.cos(t * 9) * 2;

      const grad1 = ctx.createRadialGradient(x, 22 + wave1, 1, x, 22 + wave1, 13);
      grad1.addColorStop(0, "rgba(252, 254, 255, 0.65)");
      grad1.addColorStop(0.55, "rgba(232, 248, 252, 0.28)");
      grad1.addColorStop(1, "rgba(232, 248, 252, 0)");
      ctx.fillStyle = grad1;
      ctx.fillRect(x - 6, 4, 12, 36);

      const grad2 = ctx.createRadialGradient(x, 42 + wave2, 1, x, 42 + wave2, 10);
      grad2.addColorStop(0, "rgba(245, 252, 255, 0.38)");
      grad2.addColorStop(0.6, "rgba(220, 244, 250, 0.15)");
      grad2.addColorStop(1, "rgba(220, 244, 250, 0)");
      ctx.fillStyle = grad2;
      ctx.fillRect(x - 5, 26, 10, 32);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

let sparkleCanvas: HTMLCanvasElement | undefined;

/**
 * Soft warm sunlight glint texture for twinkling harbor water sparkles.
 * Each island disposes its own texture, but all of them share one painted
 * canvas. The Rust renderer keys its texture atlas on that canvas.
 */
export function createSparkleTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const tex = new THREE.CanvasTexture(sparkleCanvas ??= paintSparkle());
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function paintSparkle(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", READ_BACK);
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    const rad = ctx.createRadialGradient(32, 32, 1, 32, 32, 28);
    rad.addColorStop(0, "rgba(255, 252, 232, 1.0)");
    rad.addColorStop(0.3, "rgba(255, 246, 205, 0.65)");
    rad.addColorStop(0.7, "rgba(225, 246, 255, 0.16)");
    rad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 64, 64);

    ctx.fillStyle = "rgba(255, 253, 242, 0.85)";
    ctx.beginPath();
    ctx.ellipse(32, 32, 22, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(32, 32, 3.2, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

function matWithOptionalMap(
  map: THREE.CanvasTexture | null,
  fallbackHex: number,
  params: THREE.MeshStandardMaterialParameters,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...params,
    map,
    color: map ? (params.color ?? 0xffffff) : fallbackHex,
  });
}

export function createPaintedMaterialBank(): PaintedMaterialBank {
  // Share lightweight linear bump maps across matching material families to save VRAM on iPad
  const terracottaBump = makeRoofBumpTexture("terracotta");
  const shingleBump = makeRoofBumpTexture("shingle");
  const slateBump = makeRoofBumpTexture("slate");
  const stoneBump = makeStoneBumpTexture();
  const cobbleBump = makeCobbleBumpTexture();
  const woodBump = makeWoodBumpTexture();
  const fachwerkBump = makeFachwerkBumpTexture();
  const leafBump = makeFoliageBumpTexture(false);
  const needleBump = makeFoliageBumpTexture(true);

  const cobbleMap = makeCobbleTexture();
  const windowMap = makeWindowGlowTexture();

  return {
    quay: matWithOptionalMap(makeCanvasTexture(512, paintQuay), 0x9d8a75, { roughness: .86 }),
    plasterFachwerk: matWithOptionalMap(makeFachwerkTexture(), 0xf0e4c8, {
      bumpMap: fachwerkBump,
      bumpScale: 0.025,
      roughness: 0.87,
    }),
    plasterPlain: matWithOptionalMap(makePlasterPlainTexture(), 0xf4ebd6, {
      roughness: 0.9,
    }),
    stoneMasonry: matWithOptionalMap(makeStoneTexture(false), 0xc8bfa9, {
      bumpMap: stoneBump,
      bumpScale: 0.032,
      roughness: 0.91,
    }),
    stoneDark: matWithOptionalMap(makeStoneTexture(true), 0x857c6c, {
      bumpMap: stoneBump,
      bumpScale: 0.028,
      roughness: 0.93,
    }),
    timberLog: matWithOptionalMap(makeLogTexture(), 0x9c6b3b, {
      bumpMap: woodBump,
      bumpScale: 0.03,
      roughness: 0.89,
    }),
    woodPlank: matWithOptionalMap(makeWoodPlankTexture(false), 0xb88652, {
      bumpMap: woodBump,
      bumpScale: 0.022,
      roughness: 0.86,
    }),
    woodDark: matWithOptionalMap(makeWoodPlankTexture(true), 0x5c3c22, {
      bumpMap: woodBump,
      bumpScale: 0.02,
      roughness: 0.9,
    }),
    roofTerracotta: matWithOptionalMap(
      makeRoofTexture("#c95a36", "#df744c", "#983b1e", "#b84e2d", "terracotta"),
      0xc95a36,
      {
        bumpMap: terracottaBump,
        bumpScale: 0.036,
        roughness: 0.8,
      },
    ),
    roofCrimson: matWithOptionalMap(
      makeRoofTexture("#a63d2d", "#c25641", "#78261a", "#923325", "terracotta"),
      0xa63d2d,
      {
        bumpMap: terracottaBump,
        bumpScale: 0.038,
        roughness: 0.78,
      },
    ),
    roofShingle: matWithOptionalMap(
      makeRoofTexture("#b27940", "#ca9258", "#845426", "#9d6834", "shingle"),
      0xb67c42,
      {
        bumpMap: shingleBump,
        bumpScale: 0.032,
        roughness: 0.87,
      },
    ),
    roofSlate: matWithOptionalMap(
      makeRoofTexture("#566c84", "#7088a2", "#3e5064", "#4d6178", "slate"),
      0x5b7188,
      {
        bumpMap: slateBump,
        bumpScale: 0.028,
        roughness: 0.78,
      },
    ),
    roofGreen: matWithOptionalMap(
      makeRoofTexture("#46885b", "#60a674", "#2f6440", "#3d7a50", "terracotta"),
      0x488a5d,
      {
        bumpMap: terracottaBump,
        bumpScale: 0.034,
        roughness: 0.81,
      },
    ),
    cobble: matWithOptionalMap(cobbleMap, 0xcfc1a4, {
      bumpMap: cobbleBump,
      bumpScale: 0.026,
      roughness: 0.93,
    }),
    roadDirt: matWithOptionalMap(cobbleMap, 0xd8c6a2, {
      color: 0xe6d7ba,
      bumpMap: cobbleBump,
      bumpScale: 0.018,
      roughness: 0.96,
    }),
    sailCloth: matWithOptionalMap(makeSailTexture(), 0xfaf2de, {
      side: THREE.DoubleSide,
      roughness: 0.84,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xeab948,
      metalness: 0.5,
      roughness: 0.32,
    }),
    windowGlow: matWithOptionalMap(windowMap, 0xf9d87c, {
      emissive: 0xd99b2e,
      emissiveMap: windowMap,
      emissiveIntensity: 0.42,
      roughness: 0.35,
      metalness: 0.08,
    }),
    stripeRed: matWithOptionalMap(makeStripeTexture("#c94734"), 0xc94734, {
      side: THREE.DoubleSide,
      roughness: 0.84,
    }),
    stripeOchre: matWithOptionalMap(makeStripeTexture("#dfa038"), 0xdfa038, {
      side: THREE.DoubleSide,
      roughness: 0.84,
    }),
    stripeBlue: matWithOptionalMap(makeStripeTexture("#3c6f9e"), 0x3c6f9e, {
      side: THREE.DoubleSide,
      roughness: 0.84,
    }),
    foliagePineDark: new THREE.MeshStandardMaterial({
      userData: { leaves: "needle" },
      color: 0x2e6432,
      roughness: 0.9,
      ...(() => {
        const m = makeFoliageTexture("#dce0da", "#ffffff", "#b0b9ac", true, 141);
        return { ...(m ? { map: m } : {}), ...(needleBump ? { bumpMap: needleBump, bumpScale: 0.024 } : {}) };
      })(),
    }),
    foliagePineLight: new THREE.MeshStandardMaterial({
      userData: { leaves: "needle" },
      color: 0x4b8a42,
      roughness: 0.88,
      ...(() => {
        const m = makeFoliageTexture("#dde2da", "#ffffff", "#b5beb1", true, 149);
        return { ...(m ? { map: m } : {}), ...(needleBump ? { bumpMap: needleBump, bumpScale: 0.022 } : {}) };
      })(),
    }),
    foliageOak: new THREE.MeshStandardMaterial({
      userData: { leaves: "broad" },
      color: 0x5d9640,
      roughness: 0.88,
      ...(() => {
        const m = makeFoliageTexture("#e0e4dc", "#ffffff", "#b6bfb2", false, 157);
        return { ...(m ? { map: m } : {}), ...(leafBump ? { bumpMap: leafBump, bumpScale: 0.024 } : {}) };
      })(),
    }),
    foliageOakSun: new THREE.MeshStandardMaterial({
      userData: { leaves: "broad" },
      color: 0x90ba52,
      roughness: 0.86,
      ...(() => {
        const m = makeFoliageTexture("#e2e6de", "#ffffff", "#bbc4b6", false, 163);
        return { ...(m ? { map: m } : {}), ...(leafBump ? { bumpMap: leafBump, bumpScale: 0.022 } : {}) };
      })(),
    }),
    bark: matWithOptionalMap(makeBarkTexture(), 0x694528, {
      roughness: 0.94,
    }),
    woolWhite: matWithOptionalMap(makeWoolTexture(), 0xfaf5e8, {
      roughness: 0.94,
    }),
    skinTone: new THREE.MeshStandardMaterial({ color: 0xf2cca4, roughness: 0.84 }),
    copperPatina: matWithOptionalMap(makeCopperPatinaTexture(), 0x4c9a87, {
      metalness: 0.34,
      roughness: 0.44,
    }),
    lighthouseBand: matWithOptionalMap(makeLighthouseBandTexture(), 0xf4ecdc, {
      roughness: 0.85,
    }),
    ropeHemp: new THREE.MeshStandardMaterial({ color: 0xc2a26b, roughness: 0.95 }),
    fieldStone: new THREE.MeshStandardMaterial({ color: 0xa39b8c, roughness: 0.94, vertexColors: true, userData: { rock: "cliff" } }),
    fieldStoneRust: new THREE.MeshStandardMaterial({ color: 0x9a6246, roughness: 0.94, vertexColors: true, userData: { rock: "cliff" } }),
    wheatPale: new THREE.MeshStandardMaterial({ color: 0xc2a26b, roughness: 0.95, userData: { harvest: true } }),
    wheatRipe: new THREE.MeshStandardMaterial({
      color: 0xdba83e,
      side: THREE.DoubleSide,
      roughness: 0.78,
      userData: { harvest: true },
    }),
    hangingFruit: new THREE.MeshStandardMaterial({ color: 0xc93f2e, roughness: 0.6, userData: { harvest: true } }),
    glass: new THREE.MeshStandardMaterial({ color: 0xd4eef0, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
    fountain: new THREE.MeshStandardMaterial({ color: 0xd9f3f7, roughness: 0.2, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }),
    pennantRed: new THREE.MeshStandardMaterial({
      color: 0xc93f2e,
      side: THREE.DoubleSide,
      roughness: 0.78,
    }),
    pennantOchre: new THREE.MeshStandardMaterial({
      color: 0xe8ad38,
      side: THREE.DoubleSide,
      roughness: 0.78,
    }),
    pennantBlue: new THREE.MeshStandardMaterial({
      color: 0x386e9e,
      side: THREE.DoubleSide,
      roughness: 0.78,
    }),
    pennantCream: new THREE.MeshStandardMaterial({
      color: 0xf7eed8,
      side: THREE.DoubleSide,
      roughness: 0.82,
    }),
    ironDark: new THREE.MeshStandardMaterial({
      color: 0x353b42,
      roughness: 0.44,
      metalness: 0.62,
    }),
  };
}

export function collectBankMaterials(bank: PaintedMaterialBank): Set<THREE.Material> {
  return new Set(Object.values(bank) as THREE.Material[]);
}

export function disposePaintedMaterialBank(bank: PaintedMaterialBank): void {
  const seenTextures = new Set<THREE.Texture>();
  const disposeTex = (tex: THREE.Texture | null | undefined): void => {
    if (tex && !seenTextures.has(tex)) {
      seenTextures.add(tex);
      tex.dispose();
    }
  };
  for (const mat of Object.values(bank) as THREE.MeshStandardMaterial[]) {
    disposeTex(mat.map);
    disposeTex(mat.bumpMap);
    disposeTex(mat.roughnessMap);
    mat.dispose();
  }
}
