import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

/** PrismaService: single Prisma entry point with connect/disconnect lifecycle (blueprint 05, infrastructure/database). */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log("Prisma connected via DATABASE_URL");
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
