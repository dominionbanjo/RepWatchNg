import { BadRequestException, Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import {
  analyticsQuerySchema,
  transparencyChallengeSchema,
  type AnalyticsQuery,
  type TransparencyChallengeBody,
} from "@repwatch/shared";
import { Public, RequirePermissions } from "../identity/decorators";
import { ZodBodyPipe } from "../identity/zod-body.pipe";
import { AnalyticsService } from "./analytics.service";

function parseQuery(raw: Record<string, string | undefined>): AnalyticsQuery {
  const result = analyticsQuerySchema.safeParse({
    ...(raw.year ? { year: raw.year } : {}),
    ...(raw.state ? { state: raw.state } : {}),
    ...(raw.tier ? { tier: raw.tier.toUpperCase() } : {}),
    ...(raw.limit ? { limit: raw.limit } : {}),
  });
  if (!result.success) {
    throw new BadRequestException({
      message: "query parameters failed validation",
      issues: result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
  }
  return result.data;
}

/**
 * Public analytics endpoints (blueprint module analytics: GET /statistics
 * and GET /analytics/*). Reports are public reads; challenges are public
 * intake stored for moderator review and change no score by themselves.
 * The admin challenge list stays behind analytics permissions so intake
 * volume is staff visible only.
 */
@Controller()
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get("statistics")
  @Public()
  statistics(
    @Query("year") year?: string,
    @Query("state") state?: string,
    @Query("tier") tier?: string,
    @Query("limit") limit?: string,
  ) {
    return this.analytics.statistics(parseQuery({ year, state, tier, limit }));
  }

  @Get("analytics")
  @Public()
  catalogue() {
    return this.analytics.catalogue();
  }

  @Get("analytics/state-expansion")
  @Public()
  stateExpansion() {
    return this.analytics.stateExpansion();
  }

  @Get("analytics/state-expansion/:stateSlug")
  @Public()
  stateExpansionOne(@Param("stateSlug") stateSlug: string) {
    return this.analytics.stateExpansionForState(stateSlug);
  }

  @Get("analytics/transparency-index")
  @Public()
  transparencyIndex() {
    return this.analytics.transparencyIndex();
  }

  @Get("analytics/transparency-index/:type/:slug")
  @Public()
  transparencyIndexOne(@Param("type") type: string, @Param("slug") slug: string, @Query("state") state?: string) {
    return this.analytics.transparencyIndexFor(type, slug, state);
  }

  @Post("analytics/transparency-index/challenges")
  @Public()
  submitChallenge(@Body(new ZodBodyPipe(transparencyChallengeSchema)) body: TransparencyChallengeBody) {
    return this.analytics.submitChallenge(body);
  }

  @Get("admin/transparency-index/challenges")
  @RequirePermissions(["analytics:view"])
  listChallenges(@Query("jurisdictionType") jurisdictionType?: string, @Query("jurisdictionSlug") jurisdictionSlug?: string) {
    return this.analytics.listChallenges(jurisdictionType, jurisdictionSlug);
  }

  @Get("analytics/:reportKey")
  @Public()
  report(
    @Param("reportKey") reportKey: string,
    @Query("year") year?: string,
    @Query("state") state?: string,
    @Query("tier") tier?: string,
    @Query("limit") limit?: string,
  ) {
    return this.analytics.getReport(reportKey, parseQuery({ year, state, tier, limit }));
  }
}
