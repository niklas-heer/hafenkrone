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
}

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeat = 1,
): THREE.CanvasTexture {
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

function makeRoofTexture(base: string, light: string, dark: string): THREE.CanvasTexture {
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

function makeFachwerkTexture(): THREE.CanvasTexture {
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

function makeStoneTexture(): THREE.CanvasTexture {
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

function makeCobbleTexture(): THREE.CanvasTexture {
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

function makeLogTexture(): THREE.CanvasTexture {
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

function makeStripeTexture(stripeColor: string): THREE.CanvasTexture {
  return makeCanvasTexture(64, (ctx, s) => {
    ctx.fillStyle = "#faf3e0";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = stripeColor;
    for (let x = 0; x < s; x += 16) {
      ctx.fillRect(x, 0, 8, s);
    }
  });
}

function makeSailTexture(): THREE.CanvasTexture {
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
  };
}
