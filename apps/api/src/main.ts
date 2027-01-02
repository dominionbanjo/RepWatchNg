import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { parseApiEnv } from "@repwatch/shared";
import { AppModule } from "./app.module";

/**
 * API entrypoint. Validates env at boot and fails fast with a readable
 * Zod error when a required variable is missing or invalid.
 *
 * Stage 13 hardening applied here, before any route answers:
 * - security headers on every response (nosniff, frame denial,
 *   referrer and permissions policy, API-only content policy, HSTS
 *   behind TLS in production);
 * - X-Powered-By removed;
 * - client IP resolution honours TRUST_PROXY_HOPS (default 0: socket
 *   address only, so X-Forwarded-For cannot be spoofed into audit
 *   rows or rate-limit buckets unless the operator trusts a proxy).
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
  const expressApp = app.getHttpAdapter().getInstance() as {
    disable(name: string): void;
    set(name: string, value: unknown): void;
    use(middleware: (req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => void): void;
  };
  expressApp.disable("x-powered-by");
  if (env.TRUST_PROXY_HOPS > 0) {
    expressApp.set("trust proxy", env.TRUST_PROXY_HOPS);
  }
  expressApp.use((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    // The API returns JSON only; nothing it serves should execute as a document.
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });
  await app.listen(env.PORT);
  new Logger("Bootstrap").log(`API listening on port ${env.PORT} (GET /health)`);
}

void bootstrap();
