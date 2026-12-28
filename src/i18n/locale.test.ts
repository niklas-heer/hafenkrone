import { describe, expect, it } from "vitest";
import { isLanguage, languageCodes, manifestPath, pagePath, pathLanguage, preferredLanguage, resolveLanguage } from "./locale.ts";

describe("language selection", () => {
  it("uses a supported link first, then the device preference, then German", () => {
    expect(resolveLanguage("?lang=en", "de")).toBe("en");
    expect(resolveLanguage("?scenario=town&lang=de", "en")).toBe("de");
    expect(resolveLanguage("?lang=unknown", "en")).toBe("en");
    expect(resolveLanguage("", "en")).toBe("en");
    expect(resolveLanguage("", null)).toBe("de");
    expect(resolveLanguage("?lang=constructor", "__proto__")).toBe("de");
    expect(isLanguage(["en"])).toBe(false);
  });

  it("lets an address such as /en/ choose, but never changes / for a saved language", () => {
    expect(resolveLanguage("", null, "/en/")).toBe("en");
    expect(resolveLanguage("", "de", "/en/")).toBe("en");
    expect(resolveLanguage("", "de", "/en")).toBe("en");
    expect(resolveLanguage("?lang=de", "en", "/en/")).toBe("de");
    expect(resolveLanguage("", "en", "/")).toBe("en");
    expect(resolveLanguage("", null, "/")).toBe("de");
    expect(resolveLanguage("", null, "/entrance")).toBe("de");
    for (const code of languageCodes) expect(resolveLanguage("", null, pagePath(code))).toBe(code);
    expect(pathLanguage("/")).toBeUndefined();
  });

  it("keeps the last choice in an installed game, whose start address never changes", () => {
    expect(resolveLanguage("", "de", "/en/", true)).toBe("de");
    expect(resolveLanguage("", null, "/en/", true)).toBe("en");
    expect(resolveLanguage("", "en", "/", true)).toBe("en");
    expect(resolveLanguage("?lang=en", "de", "/", true)).toBe("en");
  });

  it("names one page and one manifest per language", () => {
    expect(languageCodes.map(pagePath)).toEqual(["/", "/en/"]);
    expect(languageCodes.map(manifestPath)).toEqual(["/manifest.webmanifest", "/manifest.en.webmanifest"]);
  });

  it("finds the first language the browser asks for that we have", () => {
    expect(preferredLanguage(["de-AT", "en"])).toBe("de");
    expect(preferredLanguage(["fr-FR", "DE", "en"])).toBe("de");
    expect(preferredLanguage(["en-US", "de"])).toBe("en");
    expect(preferredLanguage(["fr"])).toBe("en");
    expect(preferredLanguage([])).toBe("en");
  });
});
