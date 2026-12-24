export function parseEncryptionKey(rawKey: string): Buffer;
export function encryptBufferAes256Gcm(plaintext: Buffer, keyBuffer: Buffer): Buffer;
export function decryptBufferAes256Gcm(envelope: Buffer, keyBuffer: Buffer): Buffer;
export function sha256Hex(buffer: Buffer): string;
export function verifySha256Hex(buffer: Buffer, expectedHex: string): boolean;
