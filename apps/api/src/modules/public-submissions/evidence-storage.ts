import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Injectable } from "@nestjs/common";
import { parseApiEnv } from "@repwatch/shared";
import { sniffEvidenceKind } from "./public-submissions-shaping";

/** Injection token for the private evidence store (S3 in production, fake in tests). */
export const EVIDENCE_STORAGE = "EVIDENCE_STORAGE";
/** Injection token for the upload content check seam. */
export const EVIDENCE_SCANNER = "EVIDENCE_SCANNER";

export interface EvidenceStorage {
  putEvidence(input: {
    reference: string;
    bytes: Buffer;
    fileName: string;
  }): Promise<{ storageKey: string }>;
  /**
   * Stage 13: mint a short-lived signed GET URL for a private evidence
   * object. This is the ONLY way evidence bytes leave the bucket: there
   * is no public URL, and staff endpoints that return a URL audit the
   * minting. Default lifetime 5 minutes, hard cap 1 hour.
   */
  createSignedUrl(storageKey: string, expiresInSeconds?: number): Promise<string>;
}

/** Clamp a requested signed-URL lifetime into the Stage 13 bounds. */
export function clampSignedUrlTtl(requested?: number): number {
  const fallback = 300;
  if (!requested || !Number.isFinite(requested)) return fallback;
  return Math.min(Math.max(Math.round(requested), 30), 3600);
}

function sha256Hex(data: string): string {
  return createHash("sha256").update(data, "utf8").digest("hex");
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function uriEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface S3SignedGetUrlInput {
  endpoint: string;
  bucket: string;
  key: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  expiresInSeconds: number;
  /** Injectable clock for tests. */
  now?: Date;
}

/**
 * Pure AWS SigV4 query-string presigning for GET. Implemented directly
 * (instead of a presigner dependency) so the signature scheme is
 * auditable here and unit-testable without network access. The result
 * is accepted by any S3-compatible store (RustFS locally, managed S3 in
 * production) and expires on its own: possession of the URL after the
 * window grants nothing.
 */
export function createS3SignedGetUrl(input: S3SignedGetUrlInput): string {
  const now = input.now ?? new Date();
  const base = new URL(input.endpoint);
  const host = base.host;
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${input.region}/s3/aws4_request`;
  const expires = clampSignedUrlTtl(input.expiresInSeconds);
  const params = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${input.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": "host",
  });
  const canonicalUri = `/${input.bucket}/${input.key.split("/").map(uriEncode).join("/")}`;
  const canonicalQuery = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`)
    .join("&");
  const canonicalRequest = ["GET", canonicalUri, canonicalQuery, `host:${host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  const proto = base.protocol === "https:" ? "https" : "http";
  return `${proto}://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/**
 * Verify a URL minted by createS3SignedGetUrl: recompute the signature
 * from its own parameters and check the expiry window. Used in tests
 * and available to any future download proxy that wants to validate
 * before streaming bytes.
 */
export function verifyS3SignedGetUrl(
  url: string,
  credentials: { secretAccessKey: string; region: string },
  now: Date = new Date(),
): boolean {
  try {
    const parsed = new URL(url);
    const signature = parsed.searchParams.get("X-Amz-Signature");
    const amzDate = parsed.searchParams.get("X-Amz-Date") ?? "";
    const expiresRaw = parsed.searchParams.get("X-Amz-Expires") ?? "";
    const credential = parsed.searchParams.get("X-Amz-Credential") ?? "";
    if (!signature || !amzDate || !expiresRaw || !credential) return false;
    const signedAt = Date.parse(
      `${amzDate.slice(0, 4)}-${amzDate.slice(4, 6)}-${amzDate.slice(6, 8)}T${amzDate.slice(9, 11)}:${amzDate.slice(11, 13)}:${amzDate.slice(13, 15)}Z`,
    );
    if (Number.isNaN(signedAt)) return false;
    if (now.getTime() > signedAt + Number(expiresRaw) * 1000) return false;
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${credentials.region}/s3/aws4_request`;
    if (credential !== `${credential.split("/")[0]}/${scope}`) return false;
    const entries = [...parsed.searchParams.entries()].filter(([k]) => k !== "X-Amz-Signature");
    const canonicalQuery = entries
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`)
      .join("&");
    const canonicalRequest = [
      "GET",
      parsed.pathname,
      canonicalQuery,
      `host:${parsed.host}`,
      "",
      "host",
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
    const kDate = hmac(`AWS4${credentials.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, credentials.region);
    const kService = hmac(kRegion, "s3");
    const kSigning = hmac(kService, "aws4_request");
    const expected = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(signature, "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export interface EvidenceScanner {
  scan(input: { mimeType: string; bytes: Buffer }): Promise<"CLEAN" | "FLAGGED">;
}

function sanitiseFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "evidence";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 120) : "evidence";
}

export function evidenceStorageKey(reference: string, bytes: Buffer, fileName: string): string {
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return `citizen-submissions/${reference}/${digest}-${sanitiseFileName(fileName)}`;
}

/**
 * Private evidence storage. Files land in the evidence bucket behind signed
 * URLs (blueprint 07 section 2 and 09 section 1) and are never given a
 * public URL by this service. Keys carry the submission reference and a
 * content digest, never the submitter identity.
 */
@Injectable()
export class S3EvidenceStorage implements EvidenceStorage {
  private client: S3Client | null = null;
  private bucket: string | null = null;

  private ensureClient(): { client: S3Client; bucket: string } {
    if (!this.client || !this.bucket) {
      const env = parseApiEnv(process.env);
      this.client = new S3Client({
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT,
        credentials: {
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        },
        forcePathStyle: true,
      });
      this.bucket = env.S3_EVIDENCE_BUCKET;
    }
    return { client: this.client, bucket: this.bucket as string };
  }

  async putEvidence(input: {
    reference: string;
    bytes: Buffer;
    fileName: string;
  }): Promise<{ storageKey: string }> {
    const { client, bucket } = this.ensureClient();
    const storageKey = evidenceStorageKey(input.reference, input.bytes, input.fileName);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: input.bytes,
      }),
    );
    return { storageKey };
  }

  async createSignedUrl(storageKey: string, expiresInSeconds?: number): Promise<string> {
    const env = parseApiEnv(process.env);
    return createS3SignedGetUrl({
      endpoint: env.S3_ENDPOINT,
      bucket: env.S3_EVIDENCE_BUCKET,
      key: storageKey,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      region: env.S3_REGION,
      expiresInSeconds: clampSignedUrlTtl(expiresInSeconds ?? env.EVIDENCE_SIGNED_URL_TTL_SECONDS),
    });
  }
}

/** In-memory evidence store for unit tests. */
export class MemoryEvidenceStorage implements EvidenceStorage {
  readonly objects = new Map<string, Buffer>();

  async putEvidence(input: {
    reference: string;
    bytes: Buffer;
    fileName: string;
  }): Promise<{ storageKey: string }> {
    const storageKey = evidenceStorageKey(input.reference, input.bytes, input.fileName);
    this.objects.set(storageKey, Buffer.from(input.bytes));
    return { storageKey };
  }

  async createSignedUrl(storageKey: string, expiresInSeconds?: number): Promise<string> {
    // Same SigV4 shape as production, with placeholder credentials, so
    // tests exercise the real signing and verification code.
    return createS3SignedGetUrl({
      endpoint: "http://s3.local:9000",
      bucket: "repwatch-evidence",
      key: storageKey,
      accessKeyId: "memory-access-key",
      secretAccessKey: "memory-secret-key",
      region: "us-east-1",
      expiresInSeconds: clampSignedUrlTtl(expiresInSeconds),
    });
  }
}

/**
 * Active-content markers that must never appear in citizen evidence,
 * whatever the container claims to be. PDFs carrying script or launch
 * actions, and image or video polyglots smuggling markup, are flagged
 * for a human reviewer instead of publishing as clean evidence.
 */
const ACTIVE_CONTENT_MARKERS = [
  "/JavaScript",
  "/OpenAction",
  "/Launch",
  "<script",
  "<?php",
  "app.alert",
];

/**
 * Stage 13 scanner: magic-byte verification against the declared mime
 * type, plus the active-content marker pass above over the raw bytes
 * (capped at 8 MiB for the text scan). This is a heuristic first line,
 * not a malware engine: the EVIDENCE_SCANNER seam stays the place a
 * ClamAV or equivalent service plugs in at deployment (see
 * docs/security-and-production-launch.md) without changing callers or
 * the stored scanStatus values.
 */
@Injectable()
export class MagicByteEvidenceScanner implements EvidenceScanner {
  async scan(input: { mimeType: string; bytes: Buffer }): Promise<"CLEAN" | "FLAGGED"> {
    if (sniffEvidenceKind(input.mimeType, input.bytes) !== "CLEAN") return "FLAGGED";
    const head = input.bytes.subarray(0, Math.min(input.bytes.length, 8 * 1024 * 1024)).toString("latin1").toLowerCase();
    return ACTIVE_CONTENT_MARKERS.some((marker) => head.includes(marker.toLowerCase())) ? "FLAGGED" : "CLEAN";
  }
}

/** Exported for unit tests and for a future external-scanner adapter. */
export function containsActiveContent(bytes: Buffer): boolean {
  const head = bytes.subarray(0, Math.min(bytes.length, 8 * 1024 * 1024)).toString("latin1").toLowerCase();
  return ACTIVE_CONTENT_MARKERS.some((marker) => head.includes(marker.toLowerCase()));
}
