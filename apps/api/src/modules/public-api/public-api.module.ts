import { Module } from "@nestjs/common";
import { PublicSubmissionsModule } from "../public-submissions/public-submissions.module";
import { PublicApiController } from "./public-api.controller";
import { PublicApiService } from "./public-api.service";
import { SearchIndexModule } from "./search-index.module";
import { SearchService } from "./search.service";

/**
 * Stage 11 public API and global search (blueprint 05: public-api and
 * search rows). Read endpoints delegate to this module's own Prisma
 * queries in the Section 10 envelope; POST reports and corrections
 * delegate to the Stage 9 public submissions service.
 */
@Module({
  imports: [SearchIndexModule, PublicSubmissionsModule],
  controllers: [PublicApiController],
  providers: [PublicApiService, SearchService],
  exports: [PublicApiService, SearchService],
})
export class PublicApiModule {}
