// Check the built pages as a robot reads them: no JavaScript, only files.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { languageCodes, languages, pagePath } from "../src/i18n/locale.ts";
import { sharePicture } from "../src/pwa/page.ts";
import { gameOrigin } from "../src/site-events.ts";

const dist = (process.argv[2] ?? "dist") + "/";
const read = (file) => readFileSync(dist + file, "utf8");
const unescape = (text) => text.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key, unescape(value)]));

function jpegSize(file) {
  const data = readFileSync(file);
  assert.equal(data.readUInt16BE(0), 0xffd8, file + " is not a JPEG");
  for (let at = 2; at < data.length; at += 2 + data.readUInt16BE(at + 2)) {
    const marker = data[at + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
  }
  throw Error("No size in " + file);
}

const sw = read("sw.js");
const offline = JSON.parse(sw.match(/RELATIVE_PRECACHE_PATHS = (\[[\s\S]*?\]);/)[1]);
const seen = { title: new Set(), description: new Set(), text: new Set() };
const alternates = [
  ...languageCodes.map((code) => [code, gameOrigin + pagePath(code)]),
  ["x-default", gameOrigin + pagePath("en")],
];
for (const code of languageCodes) {
  const file = pagePath(code).slice(1) + "index.html";
  const html = read(file);
  const { LANGUAGE } = await import(`../src/i18n/${code}/language.ts`);
  const head = html.slice(0, html.indexOf("</head>"));
  const tags = (name) => [...head.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map(([tag]) => attributes(tag));
  const meta = (key) => {
    const found = tags("meta").filter((tag) => (tag.name ?? tag.property) === key);
    assert.equal(found.length, 1, `${file}: ${key}`);
    return found[0].content;
  };
  const link = (rel) => tags("link").filter((tag) => tag.rel === rel);
  const address = gameOrigin + pagePath(code);
  const picture = `share/${code}.jpg`;

  assert.doesNotMatch(html, /<!--page-|\{\{/, file + ": unfilled slot");
  assert.equal(html.match(/<html lang="([^"]+)"/)[1], code);
  const title = unescape(html.match(/<title>([^<]+)<\/title>/)[1]);
  assert.equal(title, LANGUAGE.title, "The game must not change the title of the page");
  assert.ok(title.length <= 70, title);
  assert.ok(meta("description").length >= 70 && meta("description").length <= 200);
  assert.deepEqual(link("canonical").map((tag) => tag.href), [address]);
  // Every page must name every page, itself included.
  assert.deepEqual(link("alternate").map((tag) => [tag.hreflang, tag.href]), alternates);
  assert.equal(meta("og:url"), address);
  assert.equal(meta("og:locale"), languages[code].region.replace("-", "_"));
  assert.ok(meta("og:title") && meta("og:description") && meta("og:image:alt"));
  assert.equal(meta("og:image"), gameOrigin + "/" + picture);
  assert.equal(meta("twitter:card"), "summary_large_image");
  assert.deepEqual({ width: Number(meta("og:image:width")), height: Number(meta("og:image:height")) }, sharePicture);
  assert.deepEqual(jpegSize(dist + picture), sharePicture);
  assert.ok(readFileSync(dist + picture).length < 300_000, picture + " is too heavy for some previews");

  const [manifest] = link("manifest");
  const app = JSON.parse(read(manifest.href.slice(1)));
  assert.deepEqual([app.lang, app.start_url, app.scope, app.id], [code, pagePath(code), "/", "/"]);

  const data = JSON.parse(head.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
  assert.ok(data["@type"].includes("VideoGame"));
  assert.deepEqual([data.url, data.image, data.description], [address, gameOrigin + "/" + picture, meta("description")]);
  assert.equal(data.aggregateRating ?? data.review, undefined, "Never invent a rating");

  const text = html.match(/<noscript>([\s\S]+?)<\/noscript>/)[1];
  assert.match(text, /<h1>Hafenkrone<\/h1>/);
  for (const other of languageCodes) if (other !== code) assert.ok(text.includes(`href="${pagePath(other)}"`));
  seen.title.add(title);
  seen.description.add(meta("description"));
  seen.text.add(text);
  // Robots fetch these. Players must not download them for offline play.
  assert.ok(existsSync(dist + picture) && !offline.some((path) => path.includes("share/")));
  if (code !== "de") assert.ok(!offline.includes("./" + file));
}
for (const values of Object.values(seen)) assert.equal(values.size, languageCodes.length, "Untranslated page");
assert.ok(offline.includes("./") && !offline.includes("./sitemap.xml") && !offline.includes("./robots.txt"));

const sitemap = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
assert.deepEqual(sitemap, languageCodes.map((code) => gameOrigin + pagePath(code)));
assert.match(read("robots.txt"), new RegExp(`^Sitemap: ${gameOrigin}/sitemap.xml$`, "m"));
assert.doesNotMatch(read("robots.txt"), /^Disallow: *\S/m);

// Apply the static host's rules: `*` matches anything, `:name` matches up to the next dot or slash.
const rules = [];
for (const line of read("_headers").split("\n")) {
  if (/^\s/.test(line)) rules.at(-1).headers.push(line.trim());
  else if (line && !line.startsWith("#")) rules.push({ url: line, headers: [] });
}
const headers = (url) => rules.filter((rule) => {
  const pattern = rule.url.replace(/^\//, () => new URL(url).origin + "/")
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replace(/:[A-Za-z]\w*/g, "[^/.]+");
  return new RegExp(`^${pattern}$`).test(url);
}).flatMap((rule) => rule.headers);
const noindex = "X-Robots-Tag: noindex";
const { env, name } = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const copies = [...Object.values(env).flatMap(({ routes }) => routes.map(({ pattern }) => "https://" + pattern)),
  `https://${name}.niklas-heer.workers.dev`, `https://1a2b3c4d-${name}.niklas-heer.workers.dev`];
for (const path of ["/", "/en/", "/share/en.jpg"]) {
  assert.ok(!headers(gameOrigin + path).some((header) => /robots/i.test(header)), "Production must stay in search results");
  assert.ok(headers(gameOrigin + path).some((header) => header.startsWith("Content-Security-Policy:")));
  for (const copy of copies) assert.ok(headers(copy + path).includes(noindex), copy + path);
}
console.log("Verified pages, previews and search rules in " + languageCodes.join(", "));
