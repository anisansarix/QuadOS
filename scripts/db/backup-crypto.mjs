import crypto from "node:crypto";

// Binary envelope: 4-byte magic "QDB1" | 12-byte random IV | 16-byte GCM authTag | ciphertext
const MAGIC = Buffer.from("QDB1", "ascii");
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export function parseEncryptionKey(rawKey) {
  const trimmed = String(rawKey ?? "").trim();
  if (!trimmed) {
    throw new Error("BACKUP_ENCRYPTION_KEY is empty");
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.byteLength === 32) {
    return decoded;
  }

  throw new Error(
    "BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 32-byte base64).",
  );
}

export function encryptBufferAes256Gcm(plaintext, keyBuffer) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.byteLength !== 32) {
    throw new Error("Encryption key must be exactly 32 bytes");
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, authTag, ciphertext]);
}

export function decryptBufferAes256Gcm(envelope, keyBuffer) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.byteLength !== 32) {
    throw new Error("Decryption key must be exactly 32 bytes");
  }
  const minLen = MAGIC.byteLength + IV_LENGTH + AUTH_TAG_LENGTH;
  if (!Buffer.isBuffer(envelope) || envelope.byteLength < minLen) {
    throw new Error("Encrypted backup payload is truncated or invalid");
  }
  if (!envelope.subarray(0, MAGIC.byteLength).equals(MAGIC)) {
    throw new Error("Encrypted backup header magic mismatch");
  }

  const ivStart = MAGIC.byteLength;
  const tagStart = ivStart + IV_LENGTH;
  const cipherStart = tagStart + AUTH_TAG_LENGTH;

  const iv = envelope.subarray(ivStart, tagStart);
  const authTag = envelope.subarray(tagStart, cipherStart);
  const ciphertext = envelope.subarray(cipherStart);

  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuffer, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function verifySha256Hex(buffer, expectedHex) {
  const actual = sha256Hex(buffer);
  const expected = String(expectedHex ?? "")
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}
