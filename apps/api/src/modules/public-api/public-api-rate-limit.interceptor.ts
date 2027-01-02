import {
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { PUBLIC_API_RATE_LIMITS } from "@repwatch/shared";
import { FixedWindowRateLimiter } from "./public-api-shaping";
import { Observable } from "rxjs";

interface HttpRequestLike {
  ip?: string;
  method?: string;
  path?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
}
interface HttpResponseLike {
  setHeader(name: string, value: string): void;
}

function envLimit(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Key-less rate limiting for the public API (Section 10): ordinary
 * GETs are open, abusive callers get a 429 with Retry-After. Exports
 * and submissions get tighter buckets. API keys are deliberately not
 * an entry gate here; they may only raise limits later.
 */
@Injectable()
export class PublicApiRateLimitInterceptor implements NestInterceptor {
  private readonly limiter = new FixedWindowRateLimiter(60_000);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    const response = context.switchToHttp().getResponse<HttpResponseLike>();
    const path = request.path ?? request.url ?? "";
    const forwarded = request.headers["x-forwarded-for"];
    const ip =
      (Array.isArray(forwarded) ? forwarded[0]?.split(",")[0]?.trim() : forwarded?.split(",")[0]?.trim()) ??
      request.ip ??
      "unknown";

    let bucket = "get";
    let limit = envLimit("PUBLIC_API_RATE_LIMIT_PER_MINUTE", PUBLIC_API_RATE_LIMITS.getPerMinute);
    if (path.includes("/exports")) {
      bucket = "export";
      limit = envLimit("PUBLIC_API_EXPORT_RATE_LIMIT_PER_MINUTE", PUBLIC_API_RATE_LIMITS.exportPerMinute);
    } else if (path.includes("/search")) {
      bucket = "search";
      limit = envLimit("PUBLIC_API_SEARCH_RATE_LIMIT_PER_MINUTE", PUBLIC_API_RATE_LIMITS.searchPerMinute);
    } else if (request.method && request.method.toUpperCase() !== "GET") {
      bucket = "post";
      limit = envLimit("PUBLIC_API_POST_RATE_LIMIT_PER_MINUTE", PUBLIC_API_RATE_LIMITS.postPerMinute);
    }

    const decision = this.limiter.check(`${bucket}:${ip}`, limit);
    response.setHeader("X-RateLimit-Limit", String(decision.limit));
    response.setHeader("X-RateLimit-Remaining", String(decision.remaining));
    if (!decision.allowed) {
      response.setHeader("Retry-After", String(decision.retryAfterSeconds));
      throw new HttpException(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Public API access is free but rate limited; retry after the window resets.",
            retryAfterSeconds: decision.retryAfterSeconds,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return next.handle();
  }
}
