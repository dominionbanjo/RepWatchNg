import { Module } from "@nestjs/common";
import { parseApiEnv } from "@repwatch/shared";
import { PrismaService } from "../infrastructure/prisma.service";
import { createHealthCheckers, HEALTH_CHECKERS } from "./health-checkers";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";

@Module({
  controllers: [HealthController],
  providers: [
    PrismaService,
    HealthService,
    {
      provide: HEALTH_CHECKERS,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createHealthCheckers(prisma, parseApiEnv(process.env)),
    },
  ],
})
export class HealthModule {}
