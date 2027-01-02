import {
  HttpException,
  HttpStatus,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Observable } from "rxjs";
import { FixedWindowRateLimiter } from "../public-api/public-api-shaping";

interface HttpRequestLike {
  ip?: string;
  url?: string;
  body?: Record<string, unknown>;
}

interface HttpResponseLike {
  setHeader(name: string, value: string): void;
}

function envLimit(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Stage 13 brute-force guard for the auth surface. Login, MFA verify
 * and forgot-password get fixed-window buckets keyed by client IP and,
 * where the body carries an email, by a hash of that email, so one
 * account cannot be password-sprayed from many addresses and one
 * address cannot spray many accounts. Limits are env-tunable
 * (AUTH_LOGIN_RATE_LIMIT_PER_MINUTE, AUTH_MFA_RATE_LIMIT_PER_MINUTE);
 * forgot-password is fixed at 5 per minute per IP.
 *
 * The limiter is in-process per API replica. A multi-replica deploy
 * should move buckets to Redis; the decision shape stays the same.
 */
@Injectable()
export class AuthRateLimitInterceptor implements NestInterceptor {
  private readonly limiter = new FixedWindowRateLimiter(60_000);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    const response = context.switchToHttp().getResponse<HttpResponseLike>();
    const path = request.url ?? "";
    const ip = request.ip ?? "unknown";
    const email = typeof request.body?.email === "string" ? request.body.email.trim().toLowerCase() : "";
    const emailKey = email ? createHash("sha256").update(email, "utf8").digest("hex").slice(0, 16) : "no-email";

    let bucket = "auth";
    let limit = envLimit("AUTH_LOGIN_RATE_LIMIT_PER_MINUTE", 10);
    if (path.includes("/mfa/")) {
      bucket = "mfa";
      limit = envLimit("AUTH_MFA_RATE_LIMIT_PER_MINUTE", 10);
    } else if (path.includes("/forgot-password")) {
      bucket = "forgot";
      limit = 5;
    }

    const decision = this.limiter.check(`${bucket}:${ip}:${emailKey}`, limit);
    response.setHeader("X-RateLimit-Limit", String(decision.limit));
    response.setHeader("X-RateLimit-Remaining", String(decision.remaining));
    if (!decision.allowed) {
      response.setHeader("Retry-After", String(decision.retryAfterSeconds));
      throw new HttpException(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many authentication attempts. Wait a minute and try again.",
            retryAfterSeconds: decision.retryAfterSeconds,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return next.handle();
  }
}
