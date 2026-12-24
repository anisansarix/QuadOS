import crypto from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  decryptBufferAes256Gcm,
  encryptBufferAes256Gcm,
  parseEncryptionKey,
  sha256Hex,
  verifySha256Hex,
} from "../../../../scripts/db/backup-crypto.mjs";

describe("Encrypted backup crypto helpers (AES-256-GCM + SHA-256)", () => {
  it("parses 32-byte hex and base64 keys and rejects invalid key lengths", () => {
    const raw = crypto.randomBytes(32);
    expect(parseEncryptionKey(raw.toString("hex")).equals(raw)).toBe(true);
    expect(parseEncryptionKey(raw.toString("base64")).equals(raw)).toBe(true);
    expect(() => parseEncryptionKey("too-short")).toThrow();
    expect(() => parseEncryptionKey("")).toThrow();
  });

  it("round-trips AES-256-GCM encryption/decryption and fails closed on tampering", () => {
    const key = crypto.randomBytes(32);
    const plaintext = Buffer.from("PGDMP mock PostgreSQL custom archive bytes");

    const encrypted = encryptBufferAes256Gcm(plaintext, key);
    expect(encrypted.equals(plaintext)).toBe(false);
    expect(encrypted.subarray(0, 4).toString("ascii")).toBe("QDB1");

    const decrypted = decryptBufferAes256Gcm(encrypted, key);
    expect(decrypted.equals(plaintext)).toBe(true);

    // Flip a byte in the ciphertext -> GCM auth tag verification must fail
    const tampered = Buffer.from(encrypted);
    tampered[tampered.byteLength - 1] = tampered[tampered.byteLength - 1]! ^ 0xff;
    expect(() => decryptBufferAes256Gcm(tampered, key)).toThrow();

    // Wrong key -> must fail
    const wrongKey = crypto.randomBytes(32);
    expect(() => decryptBufferAes256Gcm(encrypted, wrongKey)).toThrow();
  });

  it("verifies SHA-256 checksums using timing-safe comparison and detects mismatch", () => {
    const payload = Buffer.from("quados-backup-payload");
    const digest = sha256Hex(payload);
    expect(verifySha256Hex(payload, digest)).toBe(true);
    expect(verifySha256Hex(Buffer.from("quados-backup-tampered"), digest)).toBe(false);
    expect(verifySha256Hex(payload, "not-a-hex-digest")).toBe(false);
  });
});
