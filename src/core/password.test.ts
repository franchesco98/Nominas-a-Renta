import { describe, expect, it } from "vitest";
import { PdfPasswordError, rememberPassword } from "./password";

describe("PdfPasswordError", () => {
  it("distinguishes a missing password from an incorrect one", () => {
    expect(new PdfPasswordError("required").reason).toBe("required");
    expect(new PdfPasswordError("incorrect").reason).toBe("incorrect");
    expect(new PdfPasswordError("required").name).toBe("PdfPasswordError");
  });
});

describe("rememberPassword", () => {
  it("adds a password once and preserves its exact text", () => {
    const first = rememberPassword([], "  con espacios  ");
    expect(first).toEqual(["  con espacios  "]);

    const second = rememberPassword(first, "  con espacios  ");
    expect(second).toEqual(["  con espacios  "]);
    expect(second).not.toBe(first);
  });

  it("ignores an empty password", () => {
    expect(rememberPassword(["una"], "")).toEqual(["una"]);
  });
});
