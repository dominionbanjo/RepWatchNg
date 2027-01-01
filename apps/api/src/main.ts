import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { parseApiEnv } from "@repwatch/shared";
import { AppModule } from "./app.module";

/**
 * API entrypoint. Validates env at boot and fails fast with a readable
 * Zod error when a required variable is missing or invalid.
 */
async function bootstrap(): Promise<void> {
  let env;
  try {
    env = parseApiEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule);
  await app.listen(env.PORT);
  new Logger("Bootstrap").log(`API listening on port ${env.PORT} (GET /health)`);
}

void bootstrap();
