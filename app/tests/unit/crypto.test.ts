import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

describe("crypto", () => {
  it("round-trips", () => {
    expect(decryptSecret(encryptSecret("api-key-123"))).toBe("api-key-123");
  });
  it("encrypting the same text twice differs", () => {
    expect(encryptSecret("x")).not.toBe(encryptSecret("x"));
  });
  it("has the iv.tag.cipher format", () => {
    expect(encryptSecret("x").split(".")).toHaveLength(3);
  });
  it("tampering is detected", () => {
    const enc = encryptSecret("api-key-123");
    const i = enc.length - 2;
    const tampered = enc.slice(0, i) + (enc[i] === "A" ? "B" : "A") + enc.slice(i + 1);
    expect(() => decryptSecret(tampered)).toThrow();
    const [iv, tag, c] = enc.split(".");
    const tagBad = (tag[0] === "A" ? "B" : "A") + tag.slice(1);
    expect(() => decryptSecret([iv, tagBad, c].join("."))).toThrow();
  });
});
