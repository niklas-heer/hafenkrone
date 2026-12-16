/** Keep the harbor above the HUD until the renderer submits the first island frame. */
export function revealIsland() {
  const launch = document.getElementById("launch");
  if (!launch) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    launch.remove();
    return;
  }
  launch.style.pointerEvents = "none";
  const fade = launch.animate({ opacity: [1, 0] }, { duration: 360, easing: "ease-out" });
  fade.onfinish = fade.oncancel = () => launch.remove();
}
