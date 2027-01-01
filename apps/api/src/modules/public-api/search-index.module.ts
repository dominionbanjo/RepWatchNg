import { Module } from "@nestjs/common";
import { PrismaModule } from "../../infrastructure/prisma.module";
import { SearchIndexService } from "./search-index.service";

/**
 * Standalone search index provider so ingestion and moderation modules
 * can queue a resync after publishing without importing the whole
 * public API module (which itself depends on public submissions).
 */
@Module({
  imports: [PrismaModule],
  providers: [SearchIndexService],
  exports: [SearchIndexService],
})
export class SearchIndexModule {}
