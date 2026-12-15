import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Injectable } from "@nestjs/common";
import { parseApiEnv } from "@repwatch/shared";

/** Injection token for the raw snapshot store (S3 in production, fake in tests). */
export const RAW_STORAGE = "RAW_STORAGE";

export interface RawStorage {
  putRaw(input: {
    bytes: Buffer;
    contentHash: string;
    mimeType: string;
    documentName: string;
  }): Promise<{ storageKey: string }>;
}

/**
 * Raw snapshot storage (blueprint 07 section 2: snapshot first, parse
 * second). Bytes land in the source documents bucket under a key derived
 * from the import job and content hash before any parsing runs.
 */
@Injectable()
export class S3RawStorage implements RawStorage {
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
      this.bucket = env.S3_SOURCE_DOCUMENTS_BUCKET;
    }
    return { client: this.client, bucket: this.bucket as string };
  }

  async putRaw(input: {
    bytes: Buffer;
    contentHash: string;
    mimeType: string;
    documentName: string;
  }): Promise<{ storageKey: string }> {
    const { client, bucket } = this.ensureClient();
    const storageKey = `imports/${input.contentHash}/${input.documentName}`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: input.bytes,
        ContentType: input.mimeType,
      }),
    );
    return { storageKey };
  }
}

/** In-memory store for unit tests and the local verification script. */
export class MemoryRawStorage implements RawStorage {
  readonly objects = new Map<string, Buffer>();

  async putRaw(input: {
    bytes: Buffer;
    contentHash: string;
    mimeType: string;
    documentName: string;
  }): Promise<{ storageKey: string }> {
    const storageKey = `imports/${input.contentHash}/${input.documentName}`;
    this.objects.set(storageKey, Buffer.from(input.bytes));
    return { storageKey };
  }
}
