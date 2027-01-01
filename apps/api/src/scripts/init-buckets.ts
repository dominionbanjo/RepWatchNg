import { CreateBucketCommand, HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { parseApiEnv } from "@repwatch/shared";

/** One-shot s3-init: creates the two RepWatch buckets on a fresh MinIO volume. */
async function main(): Promise<void> {
  const env = parseApiEnv(process.env);
  const s3 = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
    forcePathStyle: true,
  });

  const buckets = [env.S3_SOURCE_DOCUMENTS_BUCKET, env.S3_EVIDENCE_BUCKET];
  for (const bucket of buckets) {
    let created = false;
    for (let attempt = 1; attempt <= 30 && !created; attempt += 1) {
      try {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }));
        console.log(`[s3-init] bucket ${bucket} already exists`);
        created = true;
      } catch {
        try {
          await s3.send(new CreateBucketCommand({ Bucket: bucket }));
          console.log(`[s3-init] created bucket ${bucket}`);
          created = true;
        } catch (error) {
          console.log(`[s3-init] attempt ${attempt} for ${bucket} failed, retrying: ${(error as Error).message}`);
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }
    }
    if (!created) {
      console.error(`[s3-init] failed to ensure bucket ${bucket}`);
      process.exit(1);
    }
  }
}

void main();
