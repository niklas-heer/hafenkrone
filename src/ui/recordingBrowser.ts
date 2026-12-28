import { request, type User } from "../account/profile.ts";
import type { SessionDetail, SessionReport } from "../recording/types.ts";
import { R } from "../i18n/recording.ts";
import { PLAY } from "../i18n/playtest.ts";

function save(name: string, raw: string) {
  const link = document.createElement("a");
  link.download = "hafenkrone-" + name + ".json";
  link.href = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function browseRecordings(body: HTMLElement, user: User, denied: (error: unknown) => boolean) {
  let pending = 0;
  const get = <T>(path: string) => request<T>("admin/" + path, "GET", undefined, user);
  async function show(id?: string) {
    const panel = body.querySelector<HTMLElement>("#session-report");
    if (!panel) return;
    const turn = ++pending;
    panel.innerHTML = `<p role="status">${PLAY.load}</p>`;
    body.scrollTop = 0;
    try {
      const ui = await import("./sessionReport.ts");
      const data = id
        ? await get<SessionDetail>("sessions?id=" + encodeURIComponent(id))
        : await get<SessionReport>("sessions");
      if (!panel.isConnected || pending !== turn) return;
      if ("session" in data) ui.mountSession(panel, data);
      else {
        panel.innerHTML = ui.renderSessions(data);
        ui.bindTrends(panel, data);
      }
      panel.onclick = async (e) => {
        const btn = (e.target as Element).closest("button");
        if (!btn || btn.disabled) return;
        const d = btn.dataset;
        if (d.session || "sessions" in d) return show(d.session);
        if (d.worldOpen) {
          window.open("/?spielprobe=world-" + encodeURIComponent(d.worldOpen), "_blank", "noopener");
          return;
        }
        if (!d.worldExport && !d.sessionExport && !("reportExport" in d)) return;
        btn.disabled = true;
        try {
          // Verify the grant again before exporting, including after a withdrawal.
          if (d.worldExport) {
            const world = await get<{ archive: string }>("world?id=" + encodeURIComponent(d.worldExport));
            if (panel.isConnected) save(R.files.island + "-" + d.worldExport, world.archive);
          } else if (d.sessionExport || "reportExport" in d) {
            const path = d.sessionExport ? "sessions?id=" + encodeURIComponent(d.sessionExport) : "sessions";
            const result = await get<SessionDetail | SessionReport>(path);
            if (panel.isConnected)
              save(
                d.sessionExport ? R.files.session + "-" + d.sessionExport : R.files.playtests + "-" + Date.now(),
                JSON.stringify(result, null, 2),
              );
          }
        } catch (error) {
          if (!denied(error) && panel.isConnected) btn.textContent = R.unavailable;
        } finally {
          btn.disabled = false;
        }
      };
    } catch (error) {
      if (denied(error) || !panel.isConnected || pending !== turn) return;
      panel.innerHTML = `<p role="alert">${R.unavailable}</p><button class="btn">${PLAY.again}</button>`;
      panel.onclick = () => void show();
    }
  }
  body.addEventListener("change", (e) => {
    if ((e.target as Element).id === "admin-view-sessions") void show();
  });
  /** Switches to the playtests and opens one session there. */
  return (id: string) => {
    body.querySelector<HTMLInputElement>("#admin-view-sessions")!.checked = true;
    void show(id);
  };
}
