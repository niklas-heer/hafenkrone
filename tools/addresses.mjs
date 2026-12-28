// Check `/` and `/en/` in a browser: no JavaScript, first visit, invitation, language
// switch, installed game, offline start and an update from the previous release.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { launch } from "./browser-kit.mjs";
import { serveReleases } from "./release-server.mjs";

const { values: { previous } } = parseArgs({ options: { previous: { type: "string" } } });
const shots = ".lab/releases/";
mkdirSync(shots, { recursive: true });
const began = performance.now();
const site = await serveReleases(previous);
const browser = await launch();
const errors = [];
const at = (path) => new URL(path, site.url).href;

async function visitor(options = {}, saved) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: "de-DE", ...options });
  if (saved) await context.addInitScript(([entries]) => {
    if (!localStorage.getItem("hafenkrone.sound.enabled.v1"))
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, [{ "hafenkrone.sound.enabled.v1": "false", ...saved }]);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.status() + " " + response.url());
  });
  return { context, page };
}
const ready = (page, lang) => page.locator(`html[lang="${lang}"] .title-screen`).waitFor();
const stored = (page) => page.evaluate(() => localStorage.getItem("hafenkrone.language"));
const links = (page) => page.evaluate(() => ["canonical", "manifest"].map(
  (rel) => new URL(document.querySelector(`link[rel="${rel}"]`).href).pathname));
const caches = (page) => page.evaluate(async () => {
  const names = (await caches.keys()).filter((key) => key.startsWith("hafenkrone-precache-"));
  const keys = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
  return { names, paths: keys.flat() };
});

async function withoutScripts() {
  const { context, page } = await visitor({ javaScriptEnabled: false });
  for (const [path, lang, words] of [["/", "de", /ruhiges Aufbauspiel/], ["/en/", "en", /peaceful city builder/]]) {
    for (const [width, height] of [[1180, 820], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.goto(at(path));
      assert.equal(await page.locator("html").getAttribute("lang"), lang);
      assert.match(await page.locator("noscript").innerText(), words);
      assert.ok(await page.locator("noscript a").isVisible());
      await page.screenshot({ path: `${shots}noscript-${lang}-${width}.png` });
    }
  }
  await page.locator("noscript a").click();
  assert.equal(new URL(page.url()).pathname, "/");
  await context.close();
}

async function newcomer() {
  const { context, page } = await visitor();
  await page.goto(at("/en/"));
  await ready(page, "en");
  assert.match(await page.locator(".title-tagline").innerText(), /no account/);
  assert.deepEqual(await links(page), ["/en/", "/manifest.en.webmanifest"]);
  assert.equal(await stored(page), "en");
  const offer = page.locator(".title-offer");
  assert.equal(await offer.innerText(), "Auf Deutsch spielen");
  assert.ok((await offer.boundingBox()).height >= 44);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const { paths } = await caches(page);
  assert.ok(paths.includes("/") && !paths.some((path) => /^\/(share|en)\/|sitemap|robots/.test(path)));

  // The offline copy is the German page. The address and the device still decide.
  await context.setOffline(true);
  for (const path of ["/en/", "/en", "/"]) {
    await page.goto(at(path));
    await ready(page, "en");
    assert.deepEqual(await links(page), ["/en/", "/manifest.en.webmanifest"]);
  }
  await page.goto(at("/en/"));
  await offer.click();
  await ready(page, "de");
  assert.equal(new URL(page.url()).pathname, "/");
  assert.equal(await offer.count(), 0);
  assert.equal(await stored(page), "de");
  assert.deepEqual(await links(page), ["/", "/manifest.webmanifest"]);
  await context.setOffline(false);

  // An English link opens in English once and leaves the saved language alone.
  await page.goto(at("/en/"));
  await ready(page, "en");
  assert.equal(await stored(page), "de");
  await page.goto(at("/"));
  await ready(page, "de");

  // An installed English game starts at /en/ and follows a later switch to German.
  // Chrome cannot emulate this mode, so answer the page's question for it.
  await page.addInitScript(() => {
    const ask = window.matchMedia.bind(window);
    window.matchMedia = (query) => query === "(display-mode: standalone)" ? { ...ask("all"), matches: true } : ask(query);
  });
  await page.goto(at("/en/"));
  await ready(page, "de");
  await context.close();
}

async function invitation() {
  const { context, page } = await visitor();
  const code = "123456789012345678901234";
  await page.goto(at("/en/?engine=webgl#invite=" + code));
  await page.locator('html[lang="en"] [data-invite-code]').waitFor();
  assert.equal(await page.locator("[data-invite-code]").inputValue(), code);
  assert.equal(page.url(), at("/en/?engine=webgl"));
  await page.locator("[data-language]").selectOption("de");
  await page.locator('html[lang="de"] [data-invite-code]').waitFor();
  assert.equal(await page.locator("[data-invite-code]").inputValue(), code);
  assert.equal(page.url(), at("/?engine=webgl&lang=de"));
  await context.close();
}

/** Someone who already plays at `/`, on the previous release, with or without a saved language. */
async function update(saved) {
  const lang = saved ?? "de";
  const { context, page } = await visitor({}, saved ? { "hafenkrone.language": saved } : {});
  await page.addInitScript(() => sessionStorage.setItem("loads", Number(sessionStorage.getItem("loads")) + 1));
  await page.goto(at("/"));
  await ready(page, lang);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const before = (await caches(page)).names;
  return async () => {
    // The start menu installs the new release on its own.
    await page.reload();
    await page.waitForFunction(() => Number(sessionStorage.getItem("loads")) === 3);
    await ready(page, lang);
    assert.ok(!(await caches(page)).names.some((name) => before.includes(name)), "Previous release retired");
    assert.equal(page.url(), at("/"));
    assert.equal(await stored(page), saved ?? null);
    await context.setOffline(true);
    await page.goto(at("/en/"));
    await ready(page, "en");
    assert.equal(await stored(page), saved ?? null, "Visiting /en/ must not change a player's language");
    await page.goto(at("/"));
    await ready(page, lang);
    await context.close();
  };
}

try {
  site.release("previous-");
  const updates = await Promise.all([update(), update("en")]);
  site.release("");
  await Promise.all([withoutScripts(), newcomer(), invitation(), ...updates.map((finish) => finish())]);
  assert.deepEqual(errors, []);
  console.log("Both addresses passed: text without scripts, first visit, invitation, installed game, offline and update",
    Math.round(performance.now() - began), "ms");
} catch (error) {
  const open = browser.contexts().flatMap((context) => context.pages());
  await Promise.allSettled(open.map((page, i) => page.screenshot({ path: `${shots}address-failure-${i}.png` })));
  console.log("Open pages:", open.map((page) => page.url()), errors);
  throw error;
} finally {
  await browser.close();
  await site.close();
}
