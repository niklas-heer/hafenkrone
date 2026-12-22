import { ENTRANCE } from "../i18n/entrance.ts";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let sea: Worker | undefined;
let lastText = -Infinity;

/** Sets the painted sea in motion. Without support the still painting remains. */
export async function wakeHarbour(painting: HTMLImageElement): Promise<void> {
  const scene = painting.closest<HTMLElement>(".launch-scene")!;
  if (sea || calm() || typeof OffscreenCanvas === "undefined" || !HTMLCanvasElement.prototype.transferControlToOffscreen) return;
  sea = new Worker(new URL("./harbour.worker.ts", import.meta.url), { type: "module" });
  const begin = async () => {
    const tall = painting.naturalHeight > painting.naturalWidth;
    const copy = await createImageBitmap(painting);
    const canvas = document.createElement("canvas");
    // The painting carries no more detail than this, even on a dense display.
    const scale = Math.min(devicePixelRatio, painting.naturalWidth / scene.clientWidth, 1.5);
    canvas.width = Math.round(scene.clientWidth * scale);
    canvas.height = Math.round(scene.clientHeight * scale);
    const surface = canvas.transferControlToOffscreen();
    sea?.postMessage({ canvas: surface, painting: copy, tall }, [surface, copy]);
    return canvas;
  };
  let shown = await begin();
  sea.onmessage = () => painting.parentElement!.after(shown);
  // Turning the tablet swaps the painting.
  painting.addEventListener("load", async () => {
    shown.remove();
    if (sea) shown = await begin();
  });
}

/** Stops the sea, for instance behind the invitation page. */
export function restHarbour(): void {
  sea?.terminate();
  sea = undefined;
}

/** Lets the browser paint before the next step, if it is ready to. Waiting for
 * a frame would cost up to half a second, as the GPU still compiles shaders. */
export const breathe = () => new Promise<void>((resolve) => { setTimeout(resolve); });

/** Moves the bar to the share that is really done and names the current step. */
export function launchProgress(share: number): void {
  const launch = document.getElementById("launch");
  if (!launch) return;
  launch.querySelector<HTMLElement>(".launch-course i")!.style.transform = `translateX(${(share - 1) * 100}%)`;
  const text = share < 0.3 ? ENTRANCE.island : share < 0.5 ? ENTRANCE.landing : share < 0.78 ? ENTRANCE.building : ENTRANCE.lighting;
  const label = launch.querySelector(".launch-name span")!;
  // On a fast device the steps pass quicker than anyone can read.
  if (text === label.textContent || performance.now() - lastText < 650) return;
  lastText = performance.now();
  label.textContent = text;
}

/** Keep the harbour above the HUD until the renderer submits the first island frame. */
export function revealIsland() {
  const launch = document.getElementById("launch");
  const finish = () => {
    restHarbour();
    launch?.remove();
  };
  if (!launch || calm()) return finish();
  launchProgress(1);
  launch.style.pointerEvents = "none";
  // Sail into the island: the painting comes closer while it clears.
  launch.animate({ transform: ["none", "scale(1.07)"] }, { duration: 620, easing: "ease-in" });
  const fade = launch.animate({ opacity: [1, 0] }, { duration: 560, easing: "ease-in-out" });
  fade.onfinish = fade.oncancel = finish;
}
