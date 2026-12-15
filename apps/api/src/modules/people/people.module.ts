import { Module } from "@nestjs/common";
import { TenureService } from "./tenure.service";

/** Effective-dated tenure and affiliation queries. */
@Module({
  providers: [TenureService],
  exports: [TenureService],
})
export class PeopleModule {}
