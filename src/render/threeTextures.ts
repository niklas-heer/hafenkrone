import * as THREE from "three";

export interface PaintedMaterialBank {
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
}

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeat = 1,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    draw(ctx, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeat !== 1) {
    tex.repeat.set(repeat, repeat);
  }
  tex.anisotropy = 4;
  return tex;
}

function makeRoofTexture(base: string, light: string, dark: string): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 8;
    const rh = s / rows;
    const cw = s / cols;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cw / 2);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + offset;
        const y = r * rh;
        const shade = ((r * 7 + c * 13) & 3) === 0 ? light : ((r * 5 + c * 3) & 3) === 1 ? dark : base;
        ctx.fillStyle = shade;
        ctx.beginPath();
        ctx.roundRect(x + 0.5, y + 0.5, cw - 1, rh - 1, [0, 0, 5, 5]);
        ctx.fill();
        ctx.strokeStyle = "rgba(48, 22, 12, 0.35)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  });
}

function makeFachwerkTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    // Warm sunlit cream plaster
    ctx.fillStyle = "#f2e7cc";
    ctx.fillRect(0, 0, s, s);
    // Subtle plaster grain
    for (let i = 0; i < 180; i++) {
      ctx.fillStyle = i % 2 === 0 ? "rgba(180,155,115,0.12)" : "rgba(255,250,235,0.18)";
      ctx.fillRect((i * 37) % s, (i * 53) % s, 6, 4);
    }

    // Dark walnut oak Fachwerk beams
    ctx.fillStyle = "#5c3d22";
    const b = 10;
    ctx.fillRect(0, 0, s, b);
    ctx.fillRect(0, s - b, s, b);
    ctx.fillRect(0, s / 2 - b / 2, s, b);
    ctx.fillRect(0, 0, b, s);
    ctx.fillRect(s - b, 0, b, s);
    ctx.fillRect(s / 2 - b / 2, 0, b, s);

    // Diagonal European braces in upper bays
    ctx.strokeStyle = "#5c3d22";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(b, s / 2);
    ctx.lineTo(s / 2, b);
    ctx.moveTo(s - b, s / 2);
    ctx.lineTo(s / 2, b);
    ctx.stroke();

    // Cozy warm-lit shuttered windows
    const drawWin = (wx: number, wy: number): void => {
      ctx.fillStyle = "#f8d474";
      ctx.fillRect(wx, wy, 20, 22);
      ctx.strokeStyle = "#4d311a";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(wx, wy, 20, 22);
      ctx.beginPath();
      ctx.moveTo(wx + 10, wy);
      ctx.lineTo(wx + 10, wy + 22);
      ctx.moveTo(wx, wy + 11);
      ctx.lineTo(wx + 20, wy + 11);
      ctx.stroke();
    };
    drawWin(22, 22);
    drawWin(86, 22);
  });
}

function makeStoneTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = "#aba18d";
    ctx.fillRect(0, 0, s, s);
    const rows = 6;
    const rh = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * -14;
      while (x < s) {
        const w = 24 + ((r * 17 + Math.abs(x)) % 14);
        const palette = ["#cfc6b2", "#c3b9a4", "#d8d0be", "#b8ae99"];
        ctx.fillStyle = palette[(r + Math.floor(x / 10)) & 3] ?? "#c8bfa9";
        ctx.fillRect(x + 1.5, r * rh + 1.5, w - 3, rh - 3);
        x += w;
      }
    }
  });
}

function makeCobbleTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = "#9b8f77";
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      const off = ((y / 16) & 1) * 8;
      for (let x = -8; x < s; x += 16) {
        const colors = ["#d5c8ad", "#c9ba9d", "#ded2b9", "#bfb093"];
        ctx.fillStyle = colors[(x + y) & 3] ?? "#cfc1a4";
        ctx.beginPath();
        ctx.roundRect(x + off + 1.5, y + 1.5, 13, 13, 4);
        ctx.fill();
      }
    }
  });
}

function makeLogTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    for (let y = 0; y < s; y += 16) {
      const g = ctx.createLinearGradient(0, y, 0, y + 16);
      g.addColorStop(0, "#ba8854");
      g.addColorStop(0.5, "#9c6b3b");
      g.addColorStop(1, "#664120");
      ctx.fillStyle = g;
      ctx.fillRect(0, y, s, 16);
    }
  });
}

function makeStripeTexture(stripeColor: string): THREE.CanvasTexture | null {
  return makeCanvasTexture(64, (ctx, s) => {
    ctx.fillStyle = "#faf3e0";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = stripeColor;
    for (let x = 0; x < s; x += 16) {
      ctx.fillRect(x, 0, 8, s);
    }
  });
}

function makeSailTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = "#faf2de";
    ctx.fillRect(0, 0, s, s);
    // Warm heraldic golden band & diamond crest
    ctx.fillStyle = "#dfa338";
    ctx.fillRect(0, s * 0.42, s, s * 0.16);
    ctx.fillStyle = "#c48422";
    ctx.beginPath();
    ctx.moveTo(s / 2, s * 0.28);
    ctx.lineTo(s * 0.62, s * 0.5);
    ctx.lineTo(s / 2, s * 0.72);
    ctx.lineTo(s * 0.38, s * 0.5);
    ctx.closePath();
    ctx.fill();
    // Subtle cloth stitching
    ctx.strokeStyle = "rgba(140, 115, 78, 0.28)";
    ctx.lineWidth = 1.5;
    for (let x = 16; x < s; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, s);
      ctx.stroke();
    }
  });
}

function makeLighthouseBandTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, (ctx, s) => {
    // Warm sunlit coastal limewash plaster
    ctx.fillStyle = "#f7f0df";
    ctx.fillRect(0, 0, s, s);

    // Subtle hand-troweled limewash texture, drawn wrapped so no speck breaks at the seam
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = i % 2 === 0 ? "rgba(186, 168, 134, 0.14)" : "rgba(255, 253, 246, 0.22)";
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
          // Canvas y grows downward, so the band rises (toward v = 1) as u increases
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
      // Painterly darker lower edge
      drawBand(y0 + bandWidth - edge, edge, "rgba(110, 26, 18, 0.28)");
    }

    // Fine stone course lines
    ctx.strokeStyle = "rgba(128, 114, 92, 0.16)";
    ctx.lineWidth = 1.5;
    for (let y = 24; y < s; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y);
      ctx.stroke();
    }
  });
}

function makeCopperPatinaTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, "#4c9a87");
    grad.addColorStop(0.55, "#3f8474");
    grad.addColorStop(1, "#5c7a62");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Standing copper seam ribs
    ctx.strokeStyle = "rgba(28, 62, 54, 0.38)";
    ctx.lineWidth = 2;
    for (let x = 0; x < s; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, s);
      ctx.stroke();
    }

    // Soft sunlit verdigris highlights
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 3 === 0 ? "rgba(148, 212, 192, 0.18)" : "rgba(196, 134, 86, 0.1)";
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

      // Soft undulating painterly wave bands (tileable in both axes)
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

      // Soft sunlit caustic ovals
      for (let i = 0; i < 64; i++) {
        const cx = ((i * 53 + 17) % s);
        const cy = ((i * 89 + 31) % s);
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
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);

    // Two soft undulating foam crests fading smoothly toward shore and deep water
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

/** Soft warm sunlight glint texture for twinkling harbor water sparkles. */
export function createSparkleTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    const rad = ctx.createRadialGradient(32, 32, 1, 32, 32, 28);
    rad.addColorStop(0, "rgba(255, 252, 232, 1.0)");
    rad.addColorStop(0.3, "rgba(255, 246, 205, 0.65)");
    rad.addColorStop(0.7, "rgba(225, 246, 255, 0.16)");
    rad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 64, 64);

    // Subtle 4-point sun-star glint
    ctx.fillStyle = "rgba(255, 253, 242, 0.85)";
    ctx.beginPath();
    ctx.ellipse(32, 32, 22, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(32, 32, 3.2, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPaintedMaterialBank(): PaintedMaterialBank {
  return {
    plasterFachwerk: new THREE.MeshStandardMaterial({
      map: makeFachwerkTexture(),
      roughness: 0.88,
    }),
    plasterPlain: new THREE.MeshStandardMaterial({ color: 0xf4ebd6, roughness: 0.9 }),
    stoneMasonry: new THREE.MeshStandardMaterial({
      map: makeStoneTexture(),
      roughness: 0.92,
    }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x8e8472, roughness: 0.94 }),
    timberLog: new THREE.MeshStandardMaterial({
      map: makeLogTexture(),
      roughness: 0.9,
    }),
    woodPlank: new THREE.MeshStandardMaterial({ color: 0xb88652, roughness: 0.88 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.92 }),
    roofTerracotta: new THREE.MeshStandardMaterial({
      map: makeRoofTexture("#c95a36", "#dc714a", "#9f3f21"),
      roughness: 0.82,
    }),
    roofCrimson: new THREE.MeshStandardMaterial({
      map: makeRoofTexture("#b53d2b", "#ca513d", "#88281a"),
      roughness: 0.8,
    }),
    roofShingle: new THREE.MeshStandardMaterial({
      map: makeRoofTexture("#b67c42", "#cc9255", "#8a5929"),
      roughness: 0.88,
    }),
    roofSlate: new THREE.MeshStandardMaterial({
      map: makeRoofTexture("#5b7188", "#7088a1", "#445669"),
      roughness: 0.82,
    }),
    roofGreen: new THREE.MeshStandardMaterial({
      map: makeRoofTexture("#488a5d", "#5ea373", "#326643"),
      roughness: 0.84,
    }),
    cobble: new THREE.MeshStandardMaterial({
      map: makeCobbleTexture(),
      roughness: 0.94,
    }),
    roadDirt: new THREE.MeshStandardMaterial({
      map: makeCobbleTexture(),
      color: 0xe6d7ba,
      roughness: 0.96,
    }),
    sailCloth: new THREE.MeshStandardMaterial({
      map: makeSailTexture(),
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xeab948,
      metalness: 0.45,
      roughness: 0.35,
    }),
    windowGlow: new THREE.MeshStandardMaterial({
      color: 0xf9d87c,
      emissive: 0xd99b2e,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    }),
    stripeRed: new THREE.MeshStandardMaterial({
      map: makeStripeTexture("#c94734"),
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
    stripeOchre: new THREE.MeshStandardMaterial({
      map: makeStripeTexture("#dfa038"),
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
    stripeBlue: new THREE.MeshStandardMaterial({
      map: makeStripeTexture("#3c6f9e"),
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
    foliagePineDark: new THREE.MeshStandardMaterial({ color: 0x2e6432, roughness: 0.9 }),
    foliagePineLight: new THREE.MeshStandardMaterial({ color: 0x4b8a42, roughness: 0.88 }),
    foliageOak: new THREE.MeshStandardMaterial({ color: 0x5d9640, roughness: 0.88 }),
    foliageOakSun: new THREE.MeshStandardMaterial({ color: 0x90ba52, roughness: 0.86 }),
    bark: new THREE.MeshStandardMaterial({ color: 0x694528, roughness: 0.95 }),
    woolWhite: new THREE.MeshStandardMaterial({ color: 0xfaf5e8, roughness: 0.95 }),
    skinTone: new THREE.MeshStandardMaterial({ color: 0xf2cca4, roughness: 0.85 }),
    copperPatina: (() => {
      const map = makeCopperPatinaTexture();
      return new THREE.MeshStandardMaterial({
        map,
        color: map ? 0xffffff : 0x4c9a87,
        metalness: 0.32,
        roughness: 0.46,
      });
    })(),
    lighthouseBand: (() => {
      const map = makeLighthouseBandTexture();
      return new THREE.MeshStandardMaterial({
        map,
        color: map ? 0xffffff : 0xf4ecdc,
        roughness: 0.86,
      });
    })(),
    ropeHemp: new THREE.MeshStandardMaterial({ color: 0xc2a26b, roughness: 0.96 }),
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
  };
}

export function collectBankMaterials(bank: PaintedMaterialBank): Set<THREE.Material> {
  return new Set(Object.values(bank) as THREE.Material[]);
}

export function disposePaintedMaterialBank(bank: PaintedMaterialBank): void {
  const seenTextures = new Set<THREE.Texture>();
  for (const mat of Object.values(bank) as THREE.MeshStandardMaterial[]) {
    if (mat.map && !seenTextures.has(mat.map)) {
      seenTextures.add(mat.map);
      mat.map.dispose();
    }
    mat.dispose();
  }
}
