import { PUBLIC_API_LICENCE, PUBLIC_API_VERSION } from "@repwatch/shared";
import { EXPORT_DATASETS } from "./public-api-shaping";

/**
 * Live OpenAPI document served at GET /api/v1/openapi.json. It is built
 * from the same constants the controllers use, and the unit tests pin
 * the path list so the document cannot drift from the live routes.
 */
export function buildPublicApiOpenApiDocument() {
  const pageParams = [
    { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
    { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
    { name: "sort", in: "query", schema: { type: "string" } },
    { name: "order", in: "query", schema: { type: "string", enum: ["asc", "desc"] } },
  ];
  const listResponse = (description: string) => ({
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["data", "meta"],
          properties: {
            data: { type: "array", items: { type: "object" } },
            meta: { $ref: "#/components/schemas/PaginationMeta" },
          },
        },
      },
    },
  });
  const responses = (description: string) => ({
    "200": listResponse(description),
    "429": { $ref: "#/components/responses/TooManyRequests" },
  });
  const operation = (summary: string, owner: string, parameters: unknown[], description?: string) => ({
    summary,
    "x-owner-module": owner,
    ...(parameters.length ? { parameters } : {}),
    ...(description ? { description } : {}),
    responses: { "200": listResponse(summary), "429": { $ref: "#/components/responses/TooManyRequests" } },
  });
  const detail = (summary: string, owner: string) => ({
    summary,
    "x-owner-module": owner,
    parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
    responses: {
      "200": { description: summary, content: { "application/json": { schema: { $ref: "#/components/schemas/DetailEnvelope" } } } },
      "404": { $ref: "#/components/responses/NotFound" },
      "429": { $ref: "#/components/responses/TooManyRequests" },
    },
  });

  return {
    openapi: "3.1.0",
    info: {
      title: "RepWatch NG Public API",
      version: PUBLIC_API_VERSION,
      description:
        "Versioned public API (Section 10). Public GET access needs no API key and is rate limited per caller. " +
        "Every figure carries its money stage, verification status and source attribution. " +
        `Licence: ${PUBLIC_API_LICENCE.name}.`,
      contact: { name: "RepWatch NG" },
      license: { name: PUBLIC_API_LICENCE.name, url: PUBLIC_API_LICENCE.url },
    },
    servers: [{ url: "/api/v1", description: "RepWatch NG API" }],
    paths: {
      "/states": { get: operation("List states", "geography/states", pageParams) },
      "/states/{id}": { get: detail("State profile with LGAs", "geography/states") },
      "/lgas": {
        get: operation("List LGAs (all 774 exist even when data is missing)", "geography/lgas", [
          ...pageParams, { name: "state", in: "query", schema: { type: "string" } },
        ]),
      },
      "/lgas/{id}": { get: detail("LGA profile", "geography/lgas") },
      "/officials": {
        get: operation("Search officials", "officials", [...pageParams, { name: "q", in: "query", schema: { type: "string" } }]),
      },
      "/officials/{id}": { get: detail("Official profile with tenures", "officials") },
      "/budgets": { get: operation("Search budgets", "budgets", pageParams) },
      "/budget-lines": {
        get: operation("Search budget lines", "budgets", [...pageParams, { name: "code", in: "query", schema: { type: "string" } }, { name: "q", in: "query", schema: { type: "string" } }]),
      },
      "/budget-lines/{id}": { get: detail("Budget line detail", "budgets") },
      "/allocations": { get: operation("Search allocations (FAAC)", "allocations", pageParams) },
      "/contracts": {
        get: operation(
          "Search contracts",
          "contracts",
          [...pageParams, { name: "q", in: "query", schema: { type: "string" } }, { name: "state", in: "query", schema: { type: "string" }, example: "abia" }, { name: "lga", in: "query", schema: { type: "string" }, example: "aba-north" }, { name: "year", in: "query", schema: { type: "integer" }, example: 2026 }],
          "Example row: { contractAmount: { value, currency }, contractor: { name }, location: { state, lga }, verificationStatus, source: { name, url } }.",
        ),
      },
      "/contracts/{id}": { get: detail("Contract detail with amendments and payments", "contracts") },
      "/contractors": { get: operation("Search contractors", "contractors", pageParams) },
      "/projects": { get: operation("Search projects", "projects", pageParams) },
      "/projects/{id}": { get: detail("Project detail", "projects") },
      "/institutions": { get: operation("Search institutions", "government/institutions", pageParams) },
      "/institutions/{id}": { get: detail("Institution profile", "government/institutions") },
      "/sources": { get: operation("Published data sources with licence notes", "data-sources", pageParams) },
      "/statistics": {
        get: {
          summary: "Public platform statistics",
          "x-owner-module": "analytics",
          parameters: [{ name: "year", in: "query", schema: { type: "integer" } }],
          responses: { "200": { description: "National overview figures with coverage", content: { "application/json": { schema: { $ref: "#/components/schemas/DetailEnvelope" } } } }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
      "/search": {
        get: {
          summary: "Grouped global search (Meilisearch, database fallback)",
          "x-owner-module": "search",
          parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Hits grouped into locations, officials, institutions, budgets, contracts, contractors, projects and documents, each linking to its detail page", content: { "application/json": { schema: { $ref: "#/components/schemas/GroupedSearchResponse" } } } }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
      "/exports": {
        get: {
          summary: "Bulk download manifest",
          "x-owner-module": "public-api",
          responses: { "200": { description: "Dataset list with record counts, licence and download URLs", content: { "application/json": { schema: { $ref: "#/components/schemas/DetailEnvelope" } } } }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
      "/exports/{dataset}.csv": {
        get: {
          summary: "CSV export of a public dataset",
          "x-owner-module": "public-api",
          parameters: [{ name: "dataset", in: "path", required: true, schema: { type: "string", enum: [...EXPORT_DATASETS] } }],
          responses: { "200": { description: "CSV download with attribution header rows", content: { "text/csv": { schema: { type: "string", format: "binary" } } } }, "404": { $ref: "#/components/responses/NotFound" }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
      "/exports/{dataset}.json": {
        get: {
          summary: "JSON export of a public dataset",
          "x-owner-module": "public-api",
          parameters: [{ name: "dataset", in: "path", required: true, schema: { type: "string", enum: [...EXPORT_DATASETS] } }],
          responses: { "200": { description: "JSON download with licence and record count", content: { "application/json": { schema: { type: "object" } } } }, "404": { $ref: "#/components/responses/NotFound" }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
      "/licence": {
        get: {
          summary: "Licence and attribution information",
          "x-owner-module": "public-api",
          responses: { "200": { description: "Licence name, URL and attribution text", content: { "application/json": { schema: { $ref: "#/components/schemas/DetailEnvelope" } } } } },
        },
      },
      "/changelog": {
        get: {
          summary: "Public API changelog",
          "x-owner-module": "public-api",
          responses: { "200": { description: "Version history with change notes", content: { "application/json": { schema: { $ref: "#/components/schemas/DetailEnvelope" } } } } },
        },
      },
      "/openapi.json": {
        get: {
          summary: "This OpenAPI document",
          "x-owner-module": "public-api",
          responses: { "200": { description: "OpenAPI 3.1 document for this API version", content: { "application/json": { schema: { type: "object" } } } } },
        },
      },
      "/reports": {
        post: {
          summary: "Submit a public report (guest allowed, moderated)",
          "x-owner-module": "public-submissions",
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/PublicReportRequest" } } } },
          responses: { "201": { description: "Accepted as pending; nothing publishes before moderation", content: { "application/json": { schema: { $ref: "#/components/schemas/SubmissionAcceptedResponse" } } } }, "400": { $ref: "#/components/responses/BadRequest" }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
      "/corrections": {
        post: {
          summary: "Submit a correction request",
          "x-owner-module": "public-submissions",
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CorrectionRequest" } } } },
          responses: { "201": { description: "Accepted as pending", content: { "application/json": { schema: { $ref: "#/components/schemas/SubmissionAcceptedResponse" } } } }, "400": { $ref: "#/components/responses/BadRequest" }, "429": { $ref: "#/components/responses/TooManyRequests" } },
        },
      },
    },
    components: {
      responses: {
        BadRequest: { description: "Validation failed", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" } } } },
        NotFound: { description: "Record not found", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" } } } },
        TooManyRequests: { description: "Rate limit exceeded. Public GETs need no key; keys later raise limits only.", headers: { "Retry-After": { schema: { type: "integer" } } }, content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" } } } },
      },
      schemas: {
        PaginationMeta: {
          type: "object",
          required: ["page", "limit", "total"],
          properties: {
            page: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" },
            total: { type: "integer" }, totalPages: { type: "integer" },
            licence: { type: "string" }, apiVersion: { type: "string" }, generatedAt: { type: "string", format: "date-time" },
          },
        },
        DetailEnvelope: {
          type: "object",
          required: ["data", "meta"],
          properties: {
            data: { type: "object" },
            meta: { type: "object", properties: { licence: { type: "string" }, apiVersion: { type: "string" }, generatedAt: { type: "string", format: "date-time" } } },
          },
        },
        ErrorEnvelope: {
          type: "object",
          required: ["error"],
          properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" } } } },
        },
        GroupedSearchResponse: {
          type: "object",
          properties: {
            query: { type: "string" }, total: { type: "integer" },
            engine: { type: "string", enum: ["meilisearch", "database"] },
            groups: { type: "array", items: { type: "object", properties: { key: { type: "string" }, label: { type: "string" }, hits: { type: "array", items: { $ref: "#/components/schemas/SearchHit" } } } } },
          },
        },
        SearchHit: {
          type: "object",
          properties: {
            id: { type: "string" }, kind: { type: "string" }, group: { type: "string" },
            title: { type: "string" }, subtitle: { type: ["string", "null"] }, href: { type: "string" },
            score: { type: "number" }, verificationStatus: { type: ["string", "null"] }, sourceName: { type: ["string", "null"] },
          },
        },
        PublicReportRequest: { type: "object", description: "Same validated shape as the Stage 9 guest report flow." },
        CorrectionRequest: { type: "object", description: "Same validated shape as the Stage 9 correction flow." },
        SubmissionAcceptedResponse: { type: "object", properties: { reference: { type: "string" }, status: { type: "string" } } },
      },
    },
  };
}
