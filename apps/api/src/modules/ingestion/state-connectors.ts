import type {
  ConnectorFetchInput,
  ConnectorRecordContext,
  GovernmentDataConnector,
  NormalisedContractRecord,
  NormalisedGovernmentRecord,
  NormalisedProjectRecord,
  StateDatasetKind,
  StateSourceConfig,
  ValidationResult,
  ExtractionMethod,
} from "@repwatch/shared";
import { stateSourceConfigBySlug } from "@repwatch/shared";
import { ApiConnector, CsvConnector, ExcelConnector, PdfConnector } from "./connectors";
import { BppNocopoConnector, BudgetOfficeConnector, detectContentKind } from "./federal-connectors";
import { dateOf, pick, slugify, textOf } from "./values";

/**
 * Config driven state connectors (Stage 12). One connector class per
 * dataset kind, built from a StateSourceConfig (packages/shared
 * state-sources.ts). The config for a run comes from the job's DataSource
 * slug, so onboarding a new state is a config entry plus seeded
 * DataSource rows carrying that state's licence note and update schedule.
 * No state name, portal URL or licence fact lives in this file.
 *
 * Dataset mapping reuses the proven federal mappers: state contracts reuse
 * the BPP OCDS mapper, state and LGA budgets reuse the Budget Office
 * mapper, and ward projects get a small dedicated mapper onto PROJECT
 * records. All of them then stamp the configured tier and geography,
 * which the publisher resolves against the seeded states, LGAs and wards
 * and rejects loudly when a row names places that do not match.
 */

function asRow(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : { value: raw };
}

interface GeoFields {
  tier: "STATE" | "LOCAL";
  stateName: string | null;
  stateCode: string | null;
  stateSlug: string | null;
  lgaName: string | null;
  lgaCode: string | null;
  lgaSlug: string | null;
  wardName: string | null;
  wardCode: string | null;
  wardSlug: string | null;
}

function geoFromRow(
  row: Record<string, unknown>,
  config: StateSourceConfig | null,
  fallbackTier: "STATE" | "LOCAL",
): GeoFields {
  const stateName = textOf(pick(row, ["stateName", "state"])) ?? config?.stateName ?? null;
  const stateCode = textOf(pick(row, ["stateCode", "state_code"])) ?? config?.stateCode ?? null;
  const stateSlug =
    textOf(pick(row, ["stateSlug", "state_slug"])) ??
    (config?.stateSlug ?? (stateName ? slugify(stateName) : null));
  const lgaName = textOf(pick(row, ["lgaName", "lga", "localGovernment", "localGovernmentArea", "council"])) ?? null;
  const lgaCode = textOf(pick(row, ["lgaCode", "lga_code", "localGovernmentCode"])) ?? null;
  const lgaSlug = textOf(pick(row, ["lgaSlug", "lga_slug"])) ?? (lgaName ? slugify(lgaName) : null);
  const wardName = textOf(pick(row, ["wardName", "ward"])) ?? null;
  const wardCode = textOf(pick(row, ["wardCode", "ward_code"])) ?? null;
  const wardSlug = textOf(pick(row, ["wardSlug", "ward_slug"])) ?? (wardName ? slugify(wardName) : null);
  return {
    tier: lgaName || lgaCode || lgaSlug ? "LOCAL" : fallbackTier,
    stateName,
    stateCode,
    stateSlug,
    lgaName,
    lgaCode,
    lgaSlug,
    wardName,
    wardCode,
    wardSlug,
  };
}

export const PROJECT_STATUS_WORDS = [
  "PROPOSED",
  "BUDGETED",
  "PROCUREMENT",
  "AWARDED",
  "ONGOING",
  "DELAYED",
  "COMPLETED",
  "ABANDONED",
  "UNVERIFIED",
] as const;

export function mapProjectStatus(raw: unknown): string {
  const text = (textOf(raw) ?? "").toUpperCase();
  if (!text) return "UNVERIFIED";
  if (text.includes("COMPLET")) return "COMPLETED";
  if (text.includes("ABANDON")) return "ABANDONED";
  if (text.includes("DELAY")) return "DELAYED";
  if (text.includes("ONGOING") || text.includes("IN PROGRESS") || text.includes("UNDER CONSTRUCTION")) return "ONGOING";
  if (text.includes("AWARD")) return "AWARDED";
  if (text.includes("PROCUREMENT") || text.includes("TENDER")) return "PROCUREMENT";
  if (text.includes("BUDGETED") || text.includes("BUDGET")) return "BUDGETED";
  if (text.includes("PROPOSED") || text.includes("PLANNED")) return "PROPOSED";
  return "UNVERIFIED";
}

export class ConfiguredStateConnector implements GovernmentDataConnector {
  readonly connectorKey: string;
  readonly sourceName: string;
  readonly sourceType = "api" as const;
  readonly extractionMethod: ExtractionMethod;

  constructor(
    readonly dataset: StateDatasetKind,
    connectorKey: string,
    sourceName: string,
    extractionMethod: ConfiguredStateConnector["extractionMethod"],
    /** When bound to one config (factory use), its geography is the default. */
    private readonly boundConfig: StateSourceConfig | null = null,
  ) {
    this.connectorKey = connectorKey;
    this.sourceName = sourceName;
    this.extractionMethod = extractionMethod;
  }

  private configFor(context: ConnectorRecordContext): StateSourceConfig | null {
    return this.boundConfig ?? stateSourceConfigBySlug(context.dataSourceSlug ?? null);
  }

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    if (this.dataset === "state-contracts") return new BppNocopoConnector().fetch(input);
    if (this.dataset === "state-budget" || this.dataset === "lga-budget") {
      return new BudgetOfficeConnector().fetch(input);
    }
    const kind = detectContentKind(input.content, input.sourceUrl);
    if (kind === "csv") return new CsvConnector().fetch(input);
    if (kind === "excel") return new ExcelConnector().fetch(input);
    if (kind === "pdf") return new PdfConnector().fetch(input);
    return new ApiConnector().fetch(input);
  }

  async normalize(
    raw: unknown,
    context: ConnectorRecordContext,
  ): Promise<NormalisedGovernmentRecord[]> {
    const config = this.configFor(context);
    if (this.dataset === "ward-projects") return [this.projectRecord(raw, context, config)];

    const row = asRow(raw);
    const geo = geoFromRow(row, config, this.dataset === "lga-budget" ? "LOCAL" : "STATE");

    if (this.dataset === "state-contracts") {
      const list = await new BppNocopoConnector().normalize(raw, context);
      for (const item of list) {
        if (item.record.entityType !== "CONTRACT") continue;
        const record = item.record as NormalisedContractRecord;
        Object.assign(record, geo);
        item.transformations.push(
          { targetField: "stateSlug", sourceField: "state source config or row state", rawValue: geo.stateSlug },
          { targetField: "tier", sourceField: "dataset kind", rawValue: geo.tier },
        );
      }
      return list;
    }

    const list = await new BudgetOfficeConnector().normalize(raw, context);
    for (const item of list) {
      if (item.record.entityType !== "BUDGET_LINE") continue;
      Object.assign(item.record, geo);
      // Natural keys for state lines carry the state segment so the same
      // budget code in two states is never one published line.
      const line = item.record;
      if (line.entityType === "BUDGET_LINE" && geo.stateSlug) {
        line.naturalKey = `${geo.stateSlug}:${line.naturalKey}`;
        item.provenance = { ...item.provenance, originalSourceIdentifier: line.naturalKey };
      }
      item.transformations.push(
        { targetField: "stateSlug", sourceField: "state source config or row state", rawValue: geo.stateSlug },
        { targetField: "tier", sourceField: "dataset kind", rawValue: geo.tier },
      );
    }
    return list;
  }

  private projectRecord(
    raw: unknown,
    context: ConnectorRecordContext,
    config: StateSourceConfig | null,
  ): NormalisedGovernmentRecord {
    const row = asRow(raw);
    const geo = geoFromRow(row, config, "STATE");
    const title = textOf(pick(row, ["title", "projectName", "projectTitle", "project", "name"])) ?? "";
    const rawStatus = pick(row, ["status", "projectStatus", "stage"]);
    const status = mapProjectStatus(rawStatus);
    const fundingName =
      textOf(pick(row, ["fundingInstitutionName", "fundingInstitution", "fundingAgency", "sponsor", "ministry"])) ?? "";
    const sourceId = textOf(pick(row, ["projectId", "projectCode", "project_code", "id", "code"]));
    const stateSegment = geo.stateSlug ?? config?.stateSlug ?? "state";
    const naturalKey = sourceId
      ? `${stateSegment}:${sourceId}`
      : `${stateSegment}:${slugify(title || `project row ${context.rowNumber}`)}`;
    const yearRaw = pick(row, ["budgetYear", "fiscalYear", "year"]);
    const budgetYear =
      typeof yearRaw === "number" && Number.isFinite(yearRaw)
        ? Math.trunc(yearRaw)
        : Number(textOf(yearRaw)?.slice(0, 4)) || null;
    const verificationRaw = (textOf(pick(row, ["verificationStatus"])) ?? "").toUpperCase();
    const record: NormalisedProjectRecord = {
      entityType: "PROJECT",
      naturalKey,
      title,
      description: textOf(pick(row, ["description", "projectDescription", "details"])),
      category: textOf(pick(row, ["category", "sector", "projectCategory"])),
      status,
      tier: geo.tier,
      fundingInstitutionName: fundingName,
      fundingInstitutionCode: textOf(pick(row, ["fundingInstitutionCode", "fundingCode", "mdaCode"])),
      implementingInstitutionName:
        textOf(pick(row, ["implementingInstitutionName", "implementingInstitution", "implementingAgency", "agency"])),
      implementingInstitutionCode: textOf(pick(row, ["implementingInstitutionCode", "implementingCode"])),
      constituencyName: textOf(pick(row, ["constituencyName", "constituency"])),
      budgetYear,
      startDate: dateOf(pick(row, ["startDate", "start_date", "commencementDate"])),
      expectedCompletionDate: dateOf(pick(row, ["expectedCompletionDate", "expected_completion", "completionTarget"])),
      actualCompletionDate: dateOf(pick(row, ["actualCompletionDate", "completionDate", "completedDate", "dateCompleted"])),
      verificationStatus:
        verificationRaw === "COMMUNITY_REPORTED" || verificationRaw === "INDEPENDENTLY_VERIFIED"
          ? verificationRaw
          : "OFFICIALLY_PUBLISHED",
      stateName: geo.stateName,
      stateCode: geo.stateCode,
      stateSlug: geo.stateSlug,
      lgaName: geo.lgaName,
      lgaCode: geo.lgaCode,
      lgaSlug: geo.lgaSlug,
      wardName: geo.wardName,
      wardCode: geo.wardCode,
      wardSlug: geo.wardSlug,
    };
    return {
      record,
      provenance: { ...context.provenanceBase, originalSourceIdentifier: naturalKey },
      transformations: [
        { targetField: "title", sourceField: "title", rawValue: title || null },
        { targetField: "status", sourceField: "status", rawValue: textOf(rawStatus) },
        { targetField: "fundingInstitutionName", sourceField: "fundingInstitution", rawValue: fundingName || null },
        { targetField: "wardSlug", sourceField: "ward", rawValue: geo.wardSlug },
        { targetField: "stateSlug", sourceField: "state source config or row state", rawValue: geo.stateSlug },
      ],
    };
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const value = record.record;

    if (this.dataset === "state-contracts") {
      const base = await new BppNocopoConnector().validate(record);
      errors.push(...base.errors);
      warnings.push(...base.warnings);
      if (value.entityType !== "CONTRACT") return { valid: false, errors, warnings };
      if (!value.stateSlug && !value.stateCode && !value.stateName) {
        errors.push(
          "state contract carries no state and the data source has no state source config: add a StateSourceConfig for this state or name the state on the row",
        );
      }
      return { valid: errors.length === 0, errors, warnings };
    }

    if (this.dataset === "state-budget" || this.dataset === "lga-budget") {
      const base = await new BudgetOfficeConnector().validate(record);
      errors.push(...base.errors);
      warnings.push(...base.warnings);
      if (value.entityType !== "BUDGET_LINE") return { valid: false, errors, warnings };
      if (!value.stateSlug && !value.stateCode && !value.stateName) {
        errors.push(
          "budget line carries no state and the data source has no state source config: add a StateSourceConfig for this state or name the state on the row",
        );
      }
      if (this.dataset === "lga-budget" && !value.lgaSlug && !value.lgaCode && !value.lgaName) {
        errors.push("LGA budget line carries no LGA: an LGA budget must name its council's LGA (code, slug or name inside the state)");
      }
      return { valid: errors.length === 0, errors, warnings };
    }

    if (value.entityType !== "PROJECT") {
      return { valid: false, errors: ["ward-projects normalises to PROJECT records only"], warnings };
    }
    if (!value.title) errors.push("missing project title");
    if (!value.fundingInstitutionName && !value.fundingInstitutionCode) {
      errors.push("missing funding institution: a project needs the institution that funds it");
    }
    if (!PROJECT_STATUS_WORDS.includes(value.status as never)) {
      errors.push(`status ${value.status} is not one of the nine locked project statuses`);
    }
    if (!value.stateSlug && !value.stateCode && !value.stateName) {
      errors.push("project carries no state and the data source has no state source config");
    }
    if (!value.wardSlug && !value.wardCode && !value.wardName) {
      if (value.lgaSlug || value.lgaCode || value.lgaName) {
        warnings.push("no ward named: this project will publish at LGA level only, not ward level");
      } else {
        errors.push("project carries no ward and no LGA: ward level coverage needs at least an LGA or ward name");
      }
    }
    if (value.expectedCompletionDate && value.startDate && value.expectedCompletionDate < value.startDate) {
      warnings.push("expected completion date is before the start date in the source row");
    }
    return { valid: errors.length === 0, errors, warnings };
  }
}

/**
 * Build the connector for one configured state source. Adding a state is
 * adding its StateSourceConfig entry and seeding its DataSource row; this
 * factory and the pipeline need no change.
 */
export function createStateConnector(config: StateSourceConfig): ConfiguredStateConnector {
  return new ConfiguredStateConnector(
    config.dataset,
    config.connectorKey,
    config.sourceName,
    config.extractionMethod,
    config,
  );
}

export function stateConnectorForDataset(dataset: StateDatasetKind): ConfiguredStateConnector {
  switch (dataset) {
    case "state-budget":
      return new ConfiguredStateConnector(dataset, "state-budget", "State budgets (per state portal)", "EXCEL_IMPORT");
    case "state-contracts":
      return new ConfiguredStateConnector(dataset, "state-contracts", "State contracts (per state portal, OCDS where published)", "API");
    case "lga-budget":
      return new ConfiguredStateConnector(dataset, "lga-budget", "LGA budgets (council financial documents)", "EXCEL_IMPORT");
    case "ward-projects":
      return new ConfiguredStateConnector(dataset, "ward-projects", "Ward level projects (per state portal)", "CSV_IMPORT");
  }
}
