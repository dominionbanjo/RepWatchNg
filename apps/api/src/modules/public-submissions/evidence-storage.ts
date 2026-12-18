import { createHash } from "node:crypto";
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
}

/**
 * Default scanner: magic byte verification against the declared mime type.
 * A production malware scanner replaces this provider at the same seam
 * (Stage 13) without changing callers or the stored scanStatus values.
 */
@Injectable()
export class MagicByteEvidenceScanner implements EvidenceScanner {
  async scan(input: { mimeType: string; bytes: Buffer }): Promise<"CLEAN" | "FLAGGED"> {
    return sniffEvidenceKind(input.mimeType, input.bytes);
  }
}
