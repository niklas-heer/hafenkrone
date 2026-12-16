// Safari may keep an island without a graphics context while it is in
// the background. Give the browser time to restore it after returning.
export function waitForWebGL(canvas, install, failed, restored, page = document) {
  let timer, pending;
  function cancelTimer() {
    clearTimeout(timer);
    timer = undefined;
  }
  function visible() {
    cancelTimer();
    if (!page.hidden) timer = setTimeout(() => {
      page.removeEventListener("visibilitychange", visible);
      // A late browser restore and a manual retry share the same attempt.
      failed(Error("WebGL context unavailable"), retry);
    }, 10000);
  }
  async function retry() {
    if (pending) return pending;
    if (canvas.getContext("webgl2")?.isContextLost()) throw Error("WebGL is still unavailable");
    cancelTimer();
    page.removeEventListener("visibilitychange", visible);
    canvas.removeEventListener("webglcontextrestored", resume);
    pending = install().finally(() => { pending = undefined; });
    return pending;
  }
  function resume() {
    retry().then(restored).catch(error => failed(error, retry));
  }
  canvas.addEventListener("webglcontextrestored", resume);
  page.addEventListener("visibilitychange", visible);
  visible();
}
