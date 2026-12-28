// Run only against an isolated localhost Worker. Never grant roles in the live database.
import { launch } from "./browser-kit.mjs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";

const origin = "http://localhost:8791";
const db = ".lab/account-check";
const out = ".lab/playtest-" + Date.now();
mkdirSync(out, { recursive: true });
console.log(out);
const browser = await launch();
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  context.setDefaultTimeout(15000);
  context.on("page", (page) => page.on("pageerror", (e) => errors.push(String(e))));
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  guest.setDefaultTimeout(16000);
  const uploads = [];
  guest.on("response", (response) => {
    if (response.url().includes("/api/recording")) uploads.push(response.status());
  });
  await guest.goto(origin, { waitUntil: "domcontentloaded" });
  await guest.locator('.title-screen [data-command="recording"]').waitFor();
  await guest.screenshot({ path: out + "/guest.png", animations: "disabled" });
  await guest.click('.title-screen [data-command="recording"]');
  assert.equal(await guest.isChecked("[data-worlds]"), false);
  assert.deepEqual(uploads, []);
  await guest.screenshot({ path: out + "/invite.png" });
  await guest.check("[data-worlds]");
  await guest.click("[data-join]");
  await guest.waitForSelector("[data-stop]");
  assert.match(await guest.innerText("[data-session-status]"), /sobald du auf deiner Insel spielst/);
  assert.equal(await guest.locator("[data-daily]").count(), 0);
  await guest.keyboard.press("Escape");
  const shared = guest.waitForResponse((r) => r.url().endsWith("/api/recording/world"));
  await guest.tap('[data-id="tutorial"]');
  await guest.click('[data-speed="2"]');
  await guest.click('[data-speed="0"]');
  assert.equal((await shared).status(), 200);
  await guest.tap('[data-action="title"][data-id="lesson"]');
  await guest.tap('[data-action="confirm-placement"]');
  await guest.tap('.ctl[data-modal="menu"]');
  await guest.tap('.menu-list [data-command="recording"]');
  const manual = guest.waitForResponse((r) => r.url().endsWith("/api/recording/world"));
  await guest.tap("[data-checkpoint]");
  assert.equal((await manual).status(), 200);
  await guest.keyboard.press("Escape");
  await guest.keyboard.press("Escape");
  assert.ok(uploads.every((status) => status === 200));
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send("WebAuthn.enable");
  await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.goto(origin + "/?spielprobe=town", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.locator(".trial-unavailable a").click();
  assert.equal(new URL(page.url()).search, "");
  const title = page.locator('[data-action="title"][data-id="account"]');
  await title.waitFor();
  await page.screenshot({ path: out + "/opening.png", animations: "disabled" });
  await title.click();
  const name = "Probe" + Date.now();
  await page.fill("#captain-name", name);
  const registered = page.waitForResponse((res) => res.url().endsWith("/register/verify"));
  await page.click('[data-command="register"]');
  assert.equal((await registered).status(), 200);
  await page.locator(".voyage-user").click();
  assert.equal(await page.locator('[data-command="admin"]').count(), 0);
  await page.click('.account-modal [data-command="recording"]');
  await page.click("[data-join]");
  await page.waitForSelector("[data-stop]");
  const firstPacket = page.waitForResponse((res) => res.url().endsWith("/api/recording"));
  await page.keyboard.press("Escape");
  await page.locator(".account-modal .modal-head button").click();
  assert.equal((await firstPacket).status(), 200);
  // Past the warm-up, so the report below carries a real frame rate from this session.
  await page.waitForTimeout(5000);
  await page.locator(".voyage-user").click();
  await page.click('.account-modal [data-command="recording"]');
  await page.locator("[data-session-status]").filter({ hasText: "angekommen" }).waitFor();
  await page.click("[data-daily]");
  assert.match(await page.innerText("[data-share]"), /Tagesberichte mit Niklas teilen/);
  await page.fill("dialog textarea", "Mehr Möwen bitte. <b>Eine Idee</b>");
  await page.click("[data-send]");
  await page.locator("[data-clear]").waitFor();
  await page.click("[data-share]");
  await page.locator("[data-share]").filter({ hasText: "löschen" }).waitFor();
  await page.screenshot({ path: out + "/sharing.png" });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "hafenkrone",
      "--local",
      "--persist-to",
      db,
      "--command",
      `INSERT OR REPLACE INTO harbor_admin(slot,user_id) SELECT 1,id FROM users WHERE name='${name}'`,
    ],
    { stdio: "pipe" },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await title.click();
  execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "hafenkrone",
      "--local",
      "--persist-to",
      db,
      "--command",
      `INSERT OR REPLACE INTO play_counts VALUES (date('now'),'start','guest',4),(date('now'),'minutes5','guest',3),(date('now'),'start','captain',2),(date('now'),'start','owner',1),
        (date('now'),'resume','captain',5),(date('now'),'return-day','captain',3),(date('now'),'return-week','captain',1),(date('now'),'festival','guest',1),
        (date('now'),'pace-smooth','guest',2),(date('now'),'pace-slow','guest',1),(date('now'),'pace-clock','guest',1),(date('now'),'pace-choppy','captain',2),
        (date('now'),'asked','captain',4),(date('now'),'stop-goal','captain',2),(date('now'),'stop-slow','captain',1);
        UPDATE play_sessions SET stats=json_set(stats,'$.pace',json('{"time":600000,"frames":4200,"slow":600000,"clock":390000,"dpr":200,"graphics":"webgl"}'))
        WHERE owner IN (SELECT digest FROM recorders WHERE user_id IS NULL)`,
    ],
    { stdio: "pipe" },
  );
  await page.click('[data-command="admin"]');
  const overview = page.locator("#play-overview");
  // The guest volunteer's play style opens on its own. The owner's card comes last.
  await overview.locator("[data-style][open] .admin-patterns, [data-style][open] p:not([role=status])").first().waitFor();
  assert.match(await overview.innerText(), /3 von 4/);
  assert.match(await overview.locator(".overview-player").last().innerText(), /Das bist du/);
  await overview.locator("[data-overview-chart]").press("Home");
  assert.doesNotMatch(await overview.locator("[data-overview-day]").innerText(), /: 4/);
  await overview.locator("[data-overview-chart]").press("End");
  assert.match(await overview.locator("[data-overview-day]").innerText(), /Gäste: 4 · Mit Konto: 7/);
  await page.click('[data-span="7"]');
  await page.waitForSelector('[data-span="7"][aria-pressed="true"]');
  await page.screenshot({ path: out + "/overview.png" });
  const text = (await overview.innerText()).replace(/\s+/g, " ");
  assert.match(text, /zu langsam für das Spiel \(Smartphone\)/);
  assert.match(text, /langsam 7 Bilder\/s · Uhr 65 %/);
  assert.match(text, /Nach mindestens einem Tag (Gäste: )?– (Mit Konto: )?3 von 5/);
  assert.match(text, /Neues Ziel fehlte (Gäste: )?– (Mit Konto: )?2 von 4/);
  assert.match(text, /Stadtfest, beginnt von selbst/);
  for (const [name, width, height] of [["desktop", 1440, 900], ["phone", 390, 844]]) {
    await page.setViewportSize({ width, height });
    const parts = { pace: overview.locator(".overview-pace").first(), measures: overview.locator(".admin-charts").last() };
    for (const [part, box] of Object.entries(parts)) await box.screenshot({ path: `${out}/overview-${part}-${name}.png` });
    assert.ok(await overview.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "The overview scrolls sideways at " + name);
  }
  await page.setViewportSize({ width: 1180, height: 820 });
  await overview.locator("[data-overview-session]").first().click();
  await page.waitForSelector("#session-report [data-session-export]");
  await page.click('label[for="admin-view-report"]');
  await page.locator(".admin-captain").filter({ hasText: name }).waitFor();
  const captain = page.locator(".admin-captain").filter({ hasText: name });
  assert.match(await captain.innerText(), /Spieltest an, Sitzung erhalten/);
  assert.equal(await captain.locator("blockquote").innerText(), "Mehr Möwen bitte. <b>Eine Idee</b>");
  await captain.locator(".admin-more > summary").click();
  await page.screenshot({ path: out + "/admin.png" });
  await page.click('label[for="admin-view-sessions"]');
  await page.waitForSelector("[data-report-export]");
  await page.screenshot({ path: out + "/sessions.png" });
  await page.click('[data-trend-range="7"]');
  await page.waitForSelector('[data-trend-range="7"][aria-pressed="true"]');
  assert.equal(await page.locator("[data-trend-plot]").count(), 2);
  await page.locator('[data-trend-plot="players"]').press("ArrowLeft");
  await page.screenshot({ path: out + "/trends.png" });
  await page.click('[data-trend-by="build"]');
  await page.waitForSelector('[data-trend-by="build"][aria-pressed="true"]');
  const download = async (selector, file) => {
    const event = page.waitForEvent("download");
    await page.click(selector);
    await (await event).saveAs(out + "/" + file + ".json");
    return JSON.parse(readFileSync(out + "/" + file + ".json", "utf8"));
  };
  const report = await download("[data-report-export]", "report");
  assert.ok(report.sessions.some((s) => s.name === name && !s.snapshot));
  const { pace } = report.sessions.find((s) => s.name === name);
  assert.ok(pace?.frames > 0 && pace.time > 1000 && pace.dpr > 0, "The session has no frame rate");
  assert.ok(pace.clock > 0 && pace.clock < pace.time * 1.2, "The island clock is off: " + JSON.stringify(pace));
  console.log("Measured " + JSON.stringify(pace));
  const sample = report.sessions.find((s) => s.name === null && s.snapshot);
  assert.ok(sample);
  const row = page.locator('.session-people [data-session="' + sample.id + '"]');
  await row.locator("xpath=ancestor::details[1]/summary").click();
  await row.click();
  const detail = await download("[data-session-export]", "detail");
  assert.ok(detail.events.find((e) => e.action === "start"));
  const place = detail.events.find((e) => e.action === "place" && e.target === "woodcutter");
  assert.equal(place?.input, "touch");
  assert.equal(detail.session.id, sample.id);
  const world = await download("[data-world-export]", "world");
  assert.equal(world.towns.length, 1);
  assert.equal(world.towns[0].notices.length, 0);
  assert.ok(world.towns[0].buildings.some((b) => b.type === "woodcutter" && b.x === place.x && b.y === place.y));
  await page.screenshot({ path: out + "/session.png" });
  execFileSync(process.execPath, [
    "tools/recordings.mjs",
    out + "/report.json",
    out + "/detail.json",
    out + "/world.json",
    "--out=" + out + "/analysis",
  ]);
  const copy = context.waitForEvent("page");
  await page.click("[data-world-open]");
  const replica = await copy;
  await replica.waitForSelector(".trial-button");
  assert.equal(await replica.locator("body.recording").count(), 0);
  await replica.close();
  await guest.bringToFront();
  await guest.click('.ctl[data-modal="menu"]');
  await guest.click('.menu-list [data-command="recording"]');
  await guest.context().setOffline(true);
  await guest.click("[data-stop]");
  await guest.getByRole("button", { name: "Daten jetzt löschen" }).waitFor();
  assert.equal(await guest.locator("body.recording").count(), 0);
  const revoked = guest.waitForResponse((r) => r.url().endsWith("/api/recording"));
  await guest.context().setOffline(false);
  assert.equal((await revoked).status(), 200);
  await guest.waitForSelector("[data-join]");
  assert.match(await guest.locator("dialog [role=status]").innerText(), /gelöscht/);
  await guest.close();
  await page.bringToFront();
  await page.keyboard.press("Escape");
  if (!(await page.locator('[data-command="admin"]').isVisible())) await title.click();
  await page.click('[data-command="admin"]');
  await page.click('label[for="admin-view-sessions"]');
  await page.waitForSelector("#session-report .sessions");
  assert.equal(await page.locator('[data-session="' + sample.id + '"]').count(), 0);
  await page.click('label[for="admin-view-islands"]');
  const pictures = page.locator("[data-example] img");
  assert.equal(await pictures.count(), 8);
  await pictures.evaluateAll((images) => Promise.all(images.map((image) => image.decode())));
  await page.screenshot({ path: out + "/examples.png" });
  const saves = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  const before = await saves();
  assert.ok(Object.keys(before).length);
  const example = context.waitForEvent("page");
  await page.click('[data-example="crisis"]');
  const trial = await example;
  const writes = [];
  trial.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await trial.click(".trial-button");
  await trial.fill('input[name="gold"]', "87654");
  await trial.screenshot({ path: out + "/trial.png" });
  await trial.click("dialog form button");
  await trial.locator(".bar-resources").filter({ hasText: "87.654" }).waitFor();
  await trial.click('[data-action="speed"][data-speed="3"]');
  await trial.waitForFunction(() => document.querySelector('[data-speed="3"][aria-pressed="true"]'));
  await trial.reload({ waitUntil: "domcontentloaded" });
  await trial.locator(".trial-button").waitFor();
  assert.doesNotMatch(await trial.locator(".bar-resources").innerText(), /87.654/);
  await trial.goto(origin + "/?spielprobe=community", { waitUntil: "domcontentloaded" });
  await trial.click('.ctl[data-modal="harbor"]');
  await trial.click('[data-tab="goals"][data-action="book-tab"]');
  await trial.click("section.public-works summary");
  await trial.screenshot({ path: out + "/gift.png" });
  await trial.click('button[data-action="commission"][data-id^="community-"]');
  await trial.locator(".bar-resources").filter({ hasText: "38.000" }).waitFor();
  await trial.close();
  assert.deepEqual(writes, []);
  assert.deepEqual(await saves(), before);
  await page.bringToFront();
  await page.keyboard.press("Escape");
  await page.click('[data-command="playtest"]');
  await page.click("[data-share]");
  await page.locator("[data-share]").filter({ hasText: "mit Niklas" }).waitFor();
  await page.click("[data-clear]");
  await page.locator("[data-send]").waitFor();
  await page.keyboard.press("Escape");
  execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "hafenkrone",
      "--local",
      "--persist-to",
      db,
      "--command",
      "UPDATE sessions SET created_at=0 WHERE user_id = (SELECT user_id FROM harbor_admin)",
    ],
    { stdio: "pipe" },
  );
  await page.click('[data-command="admin"]');
  const login = page.waitForResponse((res) => res.url().endsWith("/login/verify"));
  await page.locator(".playtest-scroll button").click();
  assert.equal((await login).status(), 200);
  await page.locator(".voyage-user").click();
  await page.click('[data-command="admin"]');
  await page.click('label[for="admin-view-report"]');
  await page.locator(".admin-captain").filter({ hasText: name }).waitFor();
  // Only the isolated local Worker is switched to invite-only.
  const invitesTab = 'label[for="admin-view-invites"]';
  const openInvites = async () => {
    await page.click(invitesTab);
    await page.waitForSelector("[data-invite-mode]");
  };
  const toggle = async (closed) => {
    await page.click("[data-invite-mode]");
    const res = page.waitForResponse(
      (r) => r.url().endsWith("/api/admin/invitations") && r.request().method() === "POST",
    );
    await page.click('[data-invite-confirm="mode"]');
    assert.equal((await (await res).json()).closed, closed);
    await page.waitForSelector(".invites[aria-busy=false]");
  };
  await openInvites();
  await page.fill("[data-invite-label]", name);
  await page.click("[data-invite-create]");
  const link = await page.inputValue("[data-invite-link]");
  assert.ok(link.startsWith(origin + "/#invite="));
  await page.click('label[for="admin-view-sessions"]');
  assert.equal(await page.locator("[data-invite-link]").count(), 0);
  await openInvites();
  assert.equal(await page.locator("[data-invite-link]").count(), 0);
  await page.screenshot({ path: out + "/invitations.png" });
  await toggle(true);
  try {
    const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    visitor.setDefaultTimeout(18000);
    visitor.on("pageerror", (e) => errors.push(String(e)));
    const mainPath = "/play/" + readdirSync("dist/play").find((f) => f.endsWith(".js"));
    await visitor.goto(origin);
    await visitor.locator("[data-entry-login]").waitFor();
    assert.equal((await visitor.request.get(origin + mainPath)).status(), 403);
    assert.equal(await visitor.locator(".title-screen").count(), 0);
    await visitor.screenshot({ path: out + "/closed.png" });
    await visitor.goto(link);
    await visitor.waitForFunction(
      () => location.hash === "" && document.querySelector("[data-invite-code]")?.value.length === 24,
    );
    await visitor.waitForSelector("[data-invite-redeem]");
    assert.equal(new URL(visitor.url()).hash, "");
    assert.equal((await visitor.inputValue("[data-invite-code]")).length, 24);
    await visitor.tap("[data-invite-redeem]");
    await visitor.locator('[data-id="continue"]').waitFor();
    assert.equal((await visitor.request.get(origin + mainPath)).status(), 200);
    await visitor.waitForFunction(() => navigator.serviceWorker.controller);
    await visitor.click('.title-screen [data-command="recording"]');
    await visitor.click("[data-join]");
    await visitor.waitForSelector("[data-stop]");
    await visitor.context().setOffline(true);
    await visitor.reload({ waitUntil: "domcontentloaded" });
    await visitor.locator('[data-id="continue"]').waitFor();
    await visitor.context().setOffline(false);
    await page.bringToFront();
    await context.clearCookies();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.click("[data-entry-login]");
    await title.click();
    await page.click('[data-command="admin"]');
    await openInvites();
    const row = page
      .locator("li")
      .filter({ has: page.locator("[data-invite-revoke]") })
      .filter({ hasText: name })
      .last();
    await row.locator("[data-invite-revoke]").click();
    await page.click('[data-invite-confirm="revoke"]');
    await page.waitForSelector(".invites[aria-busy=false]");
    await visitor.reload({ waitUntil: "domcontentloaded" });
    await visitor.locator("[data-entry-login]").waitFor();
    await visitor.click("[data-entry-stop]");
    await visitor.waitForSelector("[data-entry-stop]", { state: "detached" });
    await visitor.close();
    await toggle(false);
  } finally {
    execFileSync(
      "pnpm",
      [
        "exec",
        "wrangler",
        "d1",
        "execute",
        "hafenkrone",
        "--local",
        "--persist-to",
        db,
        "--command",
        "UPDATE admission SET closed=0",
      ],
      { stdio: "pipe" },
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Local passkeys, feedback, trends, exports, trials, offline play, invitation controls and guest withdrawal passed",
  );
} finally {
  await browser.close();
}
