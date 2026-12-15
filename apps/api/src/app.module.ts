import { Module } from "@nestjs/common";
import { HealthModule } from "./health/health.module";

/**
 * Root API module. Domain modules from docs/blueprint/05-nest-modules.md are
 * added by their owning Stage 2 to 11 tasks; the scaffold ships health only.
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
