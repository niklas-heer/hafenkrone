import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { frames, start, watch, withLab } from "./browser-kit.mjs";

// GitHub shows this picture when someone shares the repository link. It asks
// for 1280×640 pixels and less than 1 MB.
const out = process.argv[2] ?? "docs/images/social-preview.jpg";
const style = `
  #hud-root { display: none !important; }
  #share { position: fixed; inset: 0; z-index: 99; color: #fff6e0; text-shadow: 0 2px 10px #021836, 0 1px 3px #021836;
    background: linear-gradient(90deg, #031a38d9 0, #031a38a6 34%, transparent 58%); }
  #share div { position: absolute; left: 64px; top: 148px; width: 500px; }
  #share svg { display: block; overflow: visible; }
  #share .launch-crown { width: 300px; margin: 0 auto; }
  #share .launch-title { width: 500px; margin: 18px 0 0; }
  #share p { margin: 0; font: 600 34px/1.32 system-ui, sans-serif; }
  #share p:first-of-type { margin-top: 40px; }
  #share p + p { margin-top: 18px; font-size: 25px; white-space: nowrap; font-weight: 500; color: #ffd98a; }
`;

mkdirSync(dirname(out), { recursive: true });
await withLab(async (browser, url) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, reducedMotion: "reduce" });
  const check = watch(page);
  // The lab draws with Three.js unless it is asked for the renderer players see.
  await start(page, url, "research", false, "en", "wgpu-streets");
  await page.addStyleTag({ content: style });
  await page.evaluate(async () => {
    __hk.event("merchant");
    __hk.speed(0);
    __hk.lightHour = 16.2;
    __hk.camera({ targetX: 53.7, targetZ: 118.2, distance: 19.5, yaw: 0.6, pitchOffset: -0.1 });
    // The launch screen is gone by now, so take its lettering from the page source.
    const source = new DOMParser().parseFromString(await (await fetch(location.pathname)).text(), "text/html");
    const share = document.createElement("div"), text = document.createElement("div");
    share.id = "share";
    text.append(...source.querySelectorAll(".launch-name svg"));
    for (const line of ["A peaceful island city-builder", "Free in your browser, on desktop and iPad"])
      text.append(Object.assign(document.createElement("p"), { textContent: line }));
    share.append(text);
    document.body.append(share);
  });
  await frames(page, 40);
  check();
  await page.screenshot({ path: out, quality: 90 });
});
console.log(out);
