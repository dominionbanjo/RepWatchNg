import { Module } from "@nestjs/common";
import { FinanceModule } from "./modules/finance/money-stages.module";
import { ExplorerModule } from "./modules/explorer/explorer.module";
import { IngestionModule } from "./modules/ingestion/ingestion.module";
import { IdentityModule } from "./modules/identity/identity.module";
import { PeopleModule } from "./modules/people/people.module";
import { PublicSubmissionsModule } from "./modules/public-submissions/public-submissions.module";
import { AdminModule } from "./modules/admin/admin.module";
import { PublicApiModule } from "./modules/public-api/public-api.module";
import { ProvenanceModule } from "./modules/provenance/provenance.module";
import { PrismaModule } from "./infrastructure/prisma.module";
import { HealthModule } from "./health/health.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";

/**
 * Root API module. Stage 2 adds the core data model service seams
 * (provenance, finance money stages, people tenures) on top of health.
 * Domain controllers arrive with their owning explorer tasks. Stage 4
 * adds the ingestion module (imports, review queue, federal connectors).
 * Stage 12 adds analytics (Section 11 reports, Transparency Index and
 * state expansion sources) on top of the explorer tree.
 */
@Module({
  imports: [PrismaModule, HealthModule, ProvenanceModule, FinanceModule, PeopleModule, IdentityModule, IngestionModule, ExplorerModule, PublicSubmissionsModule, AdminModule, PublicApiModule, AnalyticsModule],
})
export class AppModule {}
