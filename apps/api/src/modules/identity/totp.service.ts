import { Injectable, InternalServerErrorException } from "@nestjs/common";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error(`invalid base32 character: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function decodeKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, "hex");
  const fromBase64 = Buffer.from(trimmed, "base64");
  if (fromBase64.length === 32) return fromBase64;
  return fromBase64;
}

/**
 * TOTP MFA for privileged accounts (RFC 6238, SHA-1, 6 digits, 30 second
 * step, one step either side accepted). Secrets are encrypted at rest
 * with AES-256-GCM under AUTH_MFA_ENCRYPTION_KEY; plaintext secrets only
 * exist in the enrolment response and in memory during verification.
 */
@Injectable()
export class TotpService {
  private encryptionKey(): Buffer {
    const raw = process.env.AUTH_MFA_ENCRYPTION_KEY;
    if (!raw) {
      throw new InternalServerErrorException(
        "AUTH_MFA_ENCRYPTION_KEY is not set, so MFA enrolment is unavailable. " +
          'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"',
      );
    }
    const key = decodeKey(raw);
    if (key.length !== 32) {
      throw new InternalServerErrorException(
        "AUTH_MFA_ENCRYPTION_KEY must decode to 32 bytes (base64 or 64 hex characters).",
      );
    }
    return key;
  }

  generateSecret(): string {
    return base32Encode(randomBytes(20));
  }

  keyUri(secretBase32: string, accountLabel: string): string {
    const issuer = "RepWatch NG";
    const label = encodeURIComponent(`${issuer}:${accountLabel}`);
    return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  }

  encryptSecret(secretBase32: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
  }

  decryptSecret(encrypted: string): string {
    const parts = encrypted.split(":");
    if (parts.length !== 4 || parts[0] !== "v1") {
      throw new InternalServerErrorException("stored MFA secret has an unknown format");
    }
    const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey(), Buffer.from(parts[1], "base64"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64"));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64")), decipher.final()]).toString("utf8");
  }

  generateCode(secretBase32: string, at: Date = new Date()): string {
    const counter = Math.floor(at.getTime() / 30000);
    return this.codeForCounter(base32Decode(secretBase32), counter);
  }

  verifyCode(secretBase32: string, code: string, at: Date = new Date()): boolean {
    if (!/^\d{6}$/.test(code)) return false;
    const secret = base32Decode(secretBase32);
    const counter = Math.floor(at.getTime() / 30000);
    const given = Buffer.from(code, "utf8");
    for (const candidate of [counter - 1, counter, counter + 1]) {
      const expected = Buffer.from(this.codeForCounter(secret, candidate), "utf8");
      if (expected.length === given.length && timingSafeEqual(expected, given)) return true;
    }
    return false;
  }

  private codeForCounter(secret: Buffer, counter: number): string {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac("sha1", secret).update(message).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return String(binary % 1_000_000).padStart(6, "0");
  }
}
