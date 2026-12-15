import { Module } from "@nestjs/common";
import { PrismaModule } from "../../infrastructure/prisma.module";
import { AnalyticsController } from "./analytics.controller";
import { AnalyticsService } from "./analytics.service";

/**
 * Analytics reports and the Public Information Transparency Index
 * (Stage 12, blueprint module analytics). Read models over budgets,
 * allocations, contracts, projects and data sources, plus Transparency
 * Index challenge intake for moderator review.
 */
@Module({
  imports: [PrismaModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
