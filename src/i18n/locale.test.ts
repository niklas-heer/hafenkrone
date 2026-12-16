import { describe, expect, it } from "vitest";
import { isLanguage, resolveLanguage } from "./locale.ts";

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
});
