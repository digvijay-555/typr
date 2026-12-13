import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/password";
import { generateOpaqueToken, hashToken, safeEqual } from "../src/auth/tokens";

describe("auth cryptographic utilities", () => {
  it("hashes and verifies passwords with Argon2id", async () => {
    const hash = await hashPassword("Sup3rS3curePass!");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "Sup3rS3curePass!")).toBe(true);
    expect(await verifyPassword(hash, "wrong-password")).toBe(false);
  });

  it("generates opaque tokens and HMAC digests without storing plaintext", () => {
    const t1 = generateOpaqueToken();
    const t2 = generateOpaqueToken();
    expect(t1).not.toBe(t2);
    expect(t1).toHaveLength(64);

    const secret = "test-secret-of-at-least-32-characters-long";
    const h1 = hashToken(t1, secret);
    const h2 = hashToken(t1, secret);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(t1);
    expect(safeEqual(h1, h2)).toBe(true);
    expect(safeEqual(h1, hashToken(t2, secret))).toBe(false);
  });
});
