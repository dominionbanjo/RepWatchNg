import { Module } from "@nestjs/common";
import { MoneyStagesService } from "./money-stages.service";

/** Labelled money-stage reads for budget lines and contracts. */
@Module({
  providers: [MoneyStagesService],
  exports: [MoneyStagesService],
})
export class FinanceModule {}
