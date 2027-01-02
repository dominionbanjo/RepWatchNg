import { Module } from "@nestjs/common";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import { PeopleAdminController, PeopleController } from "./people.controller";
import { PeopleService } from "./people.service";
import { TenureService } from "./tenure.service";

/** Effective-dated tenure and affiliation queries. */
@Module({
  controllers: [PeopleController, PeopleAdminController],
  providers: [TenureService, PeopleService, AuditService, AuthorizationService],
  exports: [TenureService, PeopleService],
})
export class PeopleModule {}
