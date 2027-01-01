import { Module } from "@nestjs/common";
import { PrismaModule } from "../../infrastructure/prisma.module";
import { ExplorerController } from "./explorer.controller";

/**
 * Stage 6 public discovery shell (blueprint 05: geography reads,
 * analytics statistics, projects and contracts public lists). Read-only
 * and public: the global guards still apply, every route here carries
 * @Public() explicitly.
 */
@Module({
  imports: [PrismaModule],
  controllers: [ExplorerController],
})
export class ExplorerModule {}
