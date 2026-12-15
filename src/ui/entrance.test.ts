import { describe, expect, it } from "vitest";
import { ENTRANCE } from "../i18n/entrance.ts";
import { entranceError, parseInvite } from "./entrance.ts";

const CODE = "aB3_-zZ9aB3_-zZ9aB3_-zZ9";

describe("invitation codes", () => {
  it("reads a raw code without changing its case", () => {
    expect(parseInvite(` ${CODE}\n`)).toBe(CODE);
  });
  it("reads links, also inside a message", () => {
    expect(parseInvite(`https://example.test/#invite=${CODE}`)).toBe(CODE);
    expect(parseInvite(`/#invite=${CODE}`)).toBe(CODE);
    expect(parseInvite(`Komm an Bord: https://example.test/#invite=${CODE}. Bis bald!`)).toBe(CODE);
  });
  it("rejects anything that is not exactly one full code", () => {
    for (const text of ["", CODE.slice(1), `${CODE}x`, `#invite=${CODE}x`, `${CODE.slice(1)}ä`, `https://example.test/${CODE}`])
      expect(parseInvite(text)).toBeNull();
  });
});

describe("entrance errors", () => {
  const E = ENTRANCE.errors;
  it("explains invitation failures", () => {
    expect(entranceError({ status: 410 }, "redeem")).toBe(E.invalid);
    expect(entranceError({ status: 409 }, "redeem")).toBe(E.admitted);
    expect(entranceError({ status: 429 }, "redeem")).toBe(E.slow);
    expect(entranceError({ status: 503 }, "redeem")).toBe(E.failed);
    expect(entranceError(new TypeError("Failed to fetch"), "redeem")).toBe(E.connection);
  });
  it("explains passkey failures", () => {
    expect(entranceError({ name: "NotAllowedError" }, "login")).toBe(E.cancelled);
    expect(entranceError({ status: 401 }, "login")).toBe(E.account);
    expect(entranceError(new Error(), "login", false)).toBe(E.unsupported);
    expect(entranceError(undefined, "login")).toBe(E.failed);
  });
});
