import { Controller, Get } from "@nestjs/common";
import type { HealthResponse } from "@repwatch/shared";
import { Public } from "../modules/identity/decorators";
import { HealthService } from "./health.service";

@Controller("health")
@Public()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  getHealth(): Promise<HealthResponse> {
    return this.healthService.getHealth();
  }
}
