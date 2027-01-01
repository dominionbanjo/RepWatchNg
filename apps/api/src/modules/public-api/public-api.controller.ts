import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseInterceptors,
} from "@nestjs/common";
import {
  PUBLIC_API_CHANGELOG,
  PUBLIC_API_LICENCE,
  createCorrectionSchema,
  createPublicReportSchema,
  parsePublicPagination,
  publicDetailEnvelope,
  type CreateCorrectionBody,
  type CreatePublicReportBody,
} from "@repwatch/shared";
import { CurrentUser, Public, RequirePermissions } from "../identity/decorators";
import type { AuthPrincipal } from "../identity/identity.types";
import { ZodBodyPipe } from "../identity/zod-body.pipe";
import { PublicSubmissionsService, type SubmissionRequestMeta } from "../public-submissions/public-submissions.service";
import { PublicApiService } from "./public-api.service";
import { PublicApiRateLimitInterceptor } from "./public-api-rate-limit.interceptor";
import { buildPublicApiOpenApiDocument } from "./public-api-openapi";
import { SearchService } from "./search.service";
import { SearchIndexService } from "./search-index.service";

type QueryMap = Record<string, string | string[] | undefined>;

function first(query: QueryMap, key: string): string | undefined {
  const value = query[key];
  return Array.isArray(value) ? value[0] : value;
}

interface HttpRequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  user?: AuthPrincipal;
}

function metaOf(request: HttpRequestLike): SubmissionRequestMeta {
  const forwarded = request.headers["x-forwarded-for"];
  const ip = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]?.trim();
  return { ipAddress: ip ?? request.ip ?? null };
}

/**
 * Versioned public API (blueprint Section 10, FR-19) and grouped
 * global search (Section 11, FR-20). Public GETs need no API key and
 * are rate limited by PublicApiRateLimitInterceptor. List responses
 * share the data/meta envelope from packages/shared; POST reports and
 * corrections delegate to the Stage 9 moderated submissions service,
 * so nothing submitted through the API publishes before moderation.
 */
@Controller("api/v1")
@UseInterceptors(PublicApiRateLimitInterceptor)
export class PublicApiController {
  constructor(
    private readonly api: PublicApiService,
    private readonly searchService: SearchService,
    private readonly searchIndex: SearchIndexService,
    private readonly submissions: PublicSubmissionsService,
  ) {}

  private pagination(query: QueryMap) {
    try {
      return parsePublicPagination(query);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : "Invalid pagination parameters");
    }
  }

  // ------------------------------------------------------------------ meta

  @Get("licence")
  @Public()
  licence() {
    return publicDetailEnvelope(PUBLIC_API_LICENCE);
  }

  @Get("changelog")
  @Public()
  changelog() {
    return publicDetailEnvelope({ changes: PUBLIC_API_CHANGELOG });
  }

  @Get("openapi.json")
  @Public()
  openapi() {
    return buildPublicApiOpenApiDocument();
  }

  // ------------------------------------------------------------- geography

  @Get("states")
  @Public()
  states(@Query() query: QueryMap) {
    return this.api.listStates(this.pagination(query), { q: first(query, "q") });
  }

  @Get("states/:id")
  @Public()
  state(@Param("id") id: string) {
    return this.api.getState(id);
  }

  @Get("lgas")
  @Public()
  lgas(@Query() query: QueryMap) {
    return this.api.listLgas(this.pagination(query), { state: first(query, "state"), q: first(query, "q") });
  }

  @Get("lgas/:id")
  @Public()
  lga(@Param("id") id: string, @Query("state") state?: string) {
    return this.api.getLga(id, state);
  }

  // -------------------------------------------------------------- officials

  @Get("officials")
  @Public()
  officials(@Query() query: QueryMap) {
    return this.api.listOfficials(this.pagination(query), {
      q: first(query, "q"), tier: first(query, "tier"), state: first(query, "state"),
      lga: first(query, "lga"), status: first(query, "status"),
    });
  }

  @Get("officials/:id")
  @Public()
  official(@Param("id") id: string) {
    return this.api.getOfficial(id);
  }

  // ---------------------------------------------------------------- budgets

  @Get("budgets")
  @Public()
  budgets(@Query() query: QueryMap) {
    return this.api.listBudgets(this.pagination(query), {
      tier: first(query, "tier"), year: first(query, "year"),
      institutionId: first(query, "institutionId"), q: first(query, "q"),
    });
  }

  @Get("budget-lines")
  @Public()
  budgetLines(@Query() query: QueryMap) {
    return this.api.listBudgetLines(this.pagination(query), {
      year: first(query, "year"), category: first(query, "category"),
      institutionId: first(query, "institutionId"), code: first(query, "code"),
      projectCode: first(query, "projectCode"), q: first(query, "q"), tier: first(query, "tier"),
    });
  }

  @Get("budget-lines/:id")
  @Public()
  budgetLine(@Param("id") id: string) {
    return this.api.getBudgetLine(id);
  }

  @Get("allocations")
  @Public()
  allocations(@Query() query: QueryMap) {
    return this.api.listAllocations(this.pagination(query), {
      state: first(query, "state"), lga: first(query, "lga"),
      from: first(query, "from"), to: first(query, "to"), tier: first(query, "tier"),
    });
  }

  // --------------------------------------------------------------- contracts

  @Get("contracts")
  @Public()
  contracts(@Query() query: QueryMap) {
    return this.api.listContracts(this.pagination(query), {
      state: first(query, "state"), lga: first(query, "lga"), year: first(query, "year"),
      minAmount: first(query, "minAmount"), maxAmount: first(query, "maxAmount"),
      contractorId: first(query, "contractorId"), status: first(query, "status"), q: first(query, "q"),
    });
  }

  @Get("contracts/:id")
  @Public()
  contract(@Param("id") id: string) {
    return this.api.getContract(id);
  }

  @Get("contractors")
  @Public()
  contractors(@Query() query: QueryMap) {
    return this.api.listContractors(this.pagination(query), { q: first(query, "q") });
  }

  // --------------------------------------------------------------- projects

  @Get("projects")
  @Public()
  projects(@Query() query: QueryMap) {
    return this.api.listProjects(this.pagination(query), {
      state: first(query, "state"), lga: first(query, "lga"), year: first(query, "year"),
      status: first(query, "status"), category: first(query, "category"), q: first(query, "q"),
    });
  }

  @Get("projects/:id")
  @Public()
  project(@Param("id") id: string) {
    return this.api.getProject(id);
  }

  // ----------------------------------------------------------- institutions

  @Get("institutions")
  @Public()
  institutions(@Query() query: QueryMap) {
    return this.api.listInstitutions(this.pagination(query), {
      tier: first(query, "tier"), state: first(query, "state"), q: first(query, "q"),
    });
  }

  @Get("institutions/:id")
  @Public()
  institution(@Param("id") id: string) {
    return this.api.getInstitution(id);
  }

  // ----------------------------------------------------------------- sources

  @Get("sources")
  @Public()
  sources(@Query() query: QueryMap) {
    return this.api.listSources(this.pagination(query), { q: first(query, "q") });
  }

  @Get("statistics")
  @Public()
  statistics(@Query("year") year?: string) {
    return this.api.statistics(year);
  }

  // ------------------------------------------------------------------ search

  @Get("search")
  @Public()
  search(@Query("q") q?: string) {
    return this.searchService.groupedSearch(q ?? "");
  }

  @Post("search/reindex")
  @RequirePermissions(["settings:manage"])
  async reindex() {
    const indexed = await this.searchIndex.rebuild();
    return { ...indexed, at: new Date().toISOString() };
  }

  // ----------------------------------------------------------------- exports

  @Get("exports")
  @Public()
  exportsManifest() {
    return this.api.exportManifest();
  }

  @Get("exports/:dataset.csv")
  @Public()
  @Header("Content-Type", "text/csv; charset=utf-8")
  async exportCsv(@Param("dataset") dataset: string) {
    const csv = await this.api.exportCsv(dataset);
    return csv;
  }

  @Get("exports/:dataset.json")
  @Public()
  exportJson(@Param("dataset") dataset: string) {
    return this.api.exportJson(dataset);
  }

  // ------------------------------------------------------------- submissions

  @Post("reports")
  @Public()
  @HttpCode(201)
  submitReport(
    @Req() request: HttpRequestLike,
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createPublicReportSchema)) body: CreatePublicReportBody,
  ) {
    return this.submissions.submitReport(body, [], metaOf(request), user);
  }

  @Post("corrections")
  @Public()
  @HttpCode(201)
  submitCorrection(
    @Req() request: HttpRequestLike,
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createCorrectionSchema)) body: CreateCorrectionBody,
  ) {
    return this.submissions.submitCorrection(body, [], metaOf(request), user);
  }
}
