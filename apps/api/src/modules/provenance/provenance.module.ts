import { Module } from "@nestjs/common";
import { ProvenanceService } from "./provenance.service";

/** Provenance contract: verification labels, serializer, corrections, hashes. */
@Module({
  providers: [ProvenanceService],
  exports: [ProvenanceService],
})
export class ProvenanceModule {}
