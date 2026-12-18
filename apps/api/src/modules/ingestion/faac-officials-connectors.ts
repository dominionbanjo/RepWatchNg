import type {
  ConnectorFetchInput,
  ConnectorRecordContext,
  ConstituencyKindValue,
  GovernmentDataConnector,
  NormalisedAllocationRecord,
  NormalisedGovernmentRecord,
  NormalisedInstitutionRecord,
  NormalisedLgaProfileRecord,
  NormalisedOfficialRecord,
  OfficeLevelValue,
  ValidationResult,
  VerificationStatusValue,
} from "@repwatch/shared";
import { ApiConnector, CsvConnector, ExcelConnector, PdfConnector } from "./connectors";
import { detectContentKind } from "./federal-connectors";
import { classifyOfficeKind, monthPeriodOf, numberOrNull, resolveTier, stateSegmentOf } from "./geography-coverage";
import { currencyOf, dateOf, isNegativeMoney, moneyOf, pick, slugify, textOf } from "./values";

/**
 * Stage 5 specialised connectors: FAAC allocations (NBS and OAGF),
 * Local Governance Accountability Portal profiles, and institutions and
 * elected officials from INEC, NASS and state records.
 *
 * Licence gate (docs/blueprint/07-connectors.md and decision D-03): live
 * scheduled fetching stays off until the licence and redistribution check
 * is recorded per source. These connectors process operator supplied
 * downloads, documents and URLs through the same review gated pipeline
 * as the federal connectors, so enabling a verified endpoint later is a
 * data source configuration change, not new code. No figure is ever
 * invented here: an unreadable amount or period becomes a failed row
 * that stays visible on the import rows and review queue.
 *
 * LGA matching is by state plus slug or source code against the seeded
 * geography, never by LGA name alone (blueprint 07 section 1.4). Portal
 * officials are COMMUNITY_REPORTED until cross-checked against an
 * official source, because the portal is a secondary aggregator.
 */

function asRow(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : { value: raw };
}

async function fetchAny(input: ConnectorFetchInput, connector: GovernmentDataConnector): Promise<unknown[]> {
  if (input.payload) {
    const payload = input.payload as Record<string, unknown>;
    if (Array.isArray((payload as { records?: unknown })?.records)) return (payload as { records: unknown[] }).records;
    if (Array.isArray(input.payload)) return input.payload as unknown[];
    return [input.payload];
  }
  const kind = detectContentKind(input.content, input.sourceUrl);
  if (kind === "csv") return new CsvConnector().fetch(input);
  if (kind === "excel") return new ExcelConnector().fetch(input);
  if (kind === "pdf") return new PdfConnector().fetch(input);
  void connector;
  return new ApiConnector().fetch(input);
}

function geoOf(row: Record<string, unknown>) {
  return {
    stateName: textOf(pick(row, ["stateName", "state", "state_name", "parentState"])),
    stateCode: textOf(pick(row, ["stateCode", "state_code", "stateSourceCode"])),
    stateSlug: textOf(pick(row, ["stateSlug", "state_slug"])),
    lgaName: textOf(pick(row, ["lgaName", "lga", "lga_name", "localGovernment", "localGovernmentArea", "councilArea"])),
    lgaCode: textOf(pick(row, ["lgaCode", "lga_code", "lgaSourceCode", "lgaIdCode"])),
    lgaSlug: textOf(pick(row, ["lgaSlug", "lga_slug"])),
  };
}

function geoSegment(tier: string, geo: ReturnType<typeof geoOf>): string {
  if (tier === "LOCAL") return geo.lgaSlug ?? (geo.lgaName ? slugify(geo.lgaName) : geo.lgaCode ?? "unknown-lga");
  if (tier === "STATE") return stateSegmentOf(geo) ?? "unknown-state";
  return "federal";
}

function periodOf(row: Record<string, unknown>, context: ConnectorRecordContext): { start: string; end: string; monthKey: string } {
  const explicitStart = dateOf(pick(row, ["periodStart", "reportingPeriodStart", "period_start"]));
  const explicitEnd = dateOf(pick(row, ["periodEnd", "reportingPeriodEnd", "period_end"]));
  if (explicitStart && explicitEnd) return { start: explicitStart, end: explicitEnd, monthKey: explicitStart.slice(0, 7) };
  const fromText = monthPeriodOf(pick(row, ["period", "month", "reportingPeriod", "allocationMonth", "monthName"]))
    ?? monthPeriodOf(textOf(pick(row, ["year"])) && textOf(pick(row, ["monthNumber"])) ? `${textOf(pick(row, ["year"]))}-${textOf(pick(row, ["monthNumber"]))}` : null)
    ?? monthPeriodOf(context.provenanceBase.reportingPeriodStart);
  if (fromText) return fromText;
  if (explicitStart) {
    const parsed = monthPeriodOf(explicitStart);
    if (parsed) return parsed;
  }
  return { start: "", end: "", monthKey: "unknown-period" };
}

function allocationFromRow(row: Record<string, unknown>, context: ConnectorRecordContext): NormalisedAllocationRecord {
  const geo = geoOf(row);
  const explicitTier = resolveTier(pick(row, ["tier", "governmentTier", "recipientTier", "levelOfGovernment"]));
  const tier = explicitTier ?? (geo.lgaName || geo.lgaCode || geo.lgaSlug ? "LOCAL" : geo.stateName || geo.stateCode || geo.stateSlug ? "STATE" : "FEDERAL");
  const period = periodOf(row, context);
  const institutionName = textOf(pick(row, ["institutionName", "institution", "recipientInstitution", "ministry"]));
  const institutionCode = textOf(pick(row, ["institutionCode", "recipientCode"]));
  const institutionSegment = institutionCode ? slugify(institutionCode) : institutionName ? slugify(institutionName) : "none";
  const stateSegment = stateSegmentOf(geo);
  const amount = moneyOf(pick(row, ["amount", "allocation", "faacAllocation", "netAllocation", "grossAllocation", "amountNgn", "allocationAmount"])) ?? "";
  return {
    entityType: "ALLOCATION",
    naturalKey: `${tier}:${stateSegment ?? "federal"}:${geoSegment(tier, geo)}:${institutionSegment}:${period.monthKey}`,
    tier,
    ...geo,
    institutionName,
    institutionCode,
    amount,
    currency: currencyOf(pick(row, ["currency"])),
    periodStart: period.start,
    periodEnd: period.end,
  };
}

function validateAllocation(record: NormalisedAllocationRecord, provenance: NormalisedGovernmentRecord["provenance"]): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!["FEDERAL", "STATE", "LOCAL"].includes(record.tier)) errors.push(`unknown allocation tier: ${record.tier}`);
  if (!record.amount) errors.push("missing allocation amount: an unreadable figure never becomes zero");
  if (isNegativeMoney(record.amount || null)) errors.push("allocation amount is negative");
  if (!record.periodStart || !record.periodEnd) errors.push("missing allocation period: FAAC rows need a reporting month or period dates");
  else if (record.periodEnd < record.periodStart) errors.push("allocation period end is before its start");
  if (record.tier === "LOCAL") {
    if (!record.stateName && !record.stateCode && !record.stateSlug) errors.push("LOCAL allocation carries no state identifier");
    if (!record.lgaName && !record.lgaCode && !record.lgaSlug) errors.push("LOCAL allocation carries no LGA identifier: match by state plus LGA slug or source code");
  }
  if (record.tier === "STATE" && !record.stateName && !record.stateCode && !record.stateSlug) {
    errors.push("STATE allocation carries no state identifier");
  }
  if (record.tier === "FEDERAL" && (record.lgaCode || record.lgaSlug || record.lgaName)) {
    warnings.push("FEDERAL allocation row also names an LGA; the tier governs, the LGA is kept in the payload for review");
  }
  if (!provenance.originalSourceIdentifier && !provenance.sourceUrl) {
    errors.push("missing source reference in provenance");
  }
  return { valid: errors.length === 0, errors, warnings };
}

function lgaProfileFromRow(row: Record<string, unknown>, context: ConnectorRecordContext): NormalisedLgaProfileRecord {
  const geo = geoOf(row);
  const stateSegment = stateSegmentOf(geo) ?? "unknown-state";
  const lgaSegment = geo.lgaSlug ?? (geo.lgaName ? slugify(geo.lgaName) : geo.lgaCode ?? "unknown-lga");
  return {
    entityType: "LGA_PROFILE",
    naturalKey: `${stateSegment}/${lgaSegment}`,
    ...geo,
    latitude: numberOrNull(pick(row, ["latitude", "lat"])),
    longitude: numberOrNull(pick(row, ["longitude", "lon", "lng"])),
    headquarters: textOf(pick(row, ["headquarters", "headquarter", "secretariatLocation"])),
    councilName: textOf(pick(row, ["councilName", "council", "localGovernmentCouncil"])),
    councilCode: textOf(pick(row, ["councilCode"])),
    councilAcronym: textOf(pick(row, ["councilAcronym"])),
    lastVerifiedAt: dateOf(pick(row, ["lastVerifiedAt", "last_verified_at", "verifiedAt"])) ?? dateOf(context.provenanceBase.publicationDate),
    verificationStatus: verificationOf(row, "COMMUNITY_REPORTED"),
  };
}

function validateLgaProfile(record: NormalisedLgaProfileRecord, provenance: NormalisedGovernmentRecord["provenance"]): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!record.stateName && !record.stateCode && !record.stateSlug) errors.push("LGA profile carries no state identifier");
  if (!record.lgaName && !record.lgaCode && !record.lgaSlug) errors.push("LGA profile carries no LGA identifier");
  if (record.latitude !== null && (record.latitude < -90 || record.latitude > 90)) errors.push("latitude is outside the valid range");
  if (record.longitude !== null && (record.longitude < -180 || record.longitude > 180)) errors.push("longitude is outside the valid range");
  if (!record.lastVerifiedAt) warnings.push("no last verified date on the LGA profile row; the import publication date is used where present");
  if (!provenance.originalSourceIdentifier && !provenance.sourceUrl) errors.push("missing source reference in provenance");
  return { valid: errors.length === 0, errors, warnings };
}

function verificationOf(row: Record<string, unknown>, fallback: VerificationStatusValue): VerificationStatusValue {
  const raw = textOf(pick(row, ["verificationStatus", "verification_status"]))?.toUpperCase();
  if (raw === "OFFICIALLY_PUBLISHED" || raw === "INDEPENDENTLY_VERIFIED" || raw === "COMMUNITY_REPORTED") return raw;
  return fallback;
}

function lastVerifiedOf(row: Record<string, unknown>, context: ConnectorRecordContext): string | null {
  return dateOf(pick(row, ["lastVerifiedAt", "last_verified_at", "verifiedAt", "verificationDate", "dateVerified"]))
    ?? dateOf(context.provenanceBase.publicationDate);
}

function sourceReferenceOf(row: Record<string, unknown>, context: ConnectorRecordContext): string | null {
  return textOf(pick(row, ["sourceReference", "sourceUrl", "referenceUrl", "sourceLink"]))
    ?? context.provenanceBase.originalSourceIdentifier
    ?? context.provenanceBase.sourceUrl;
}

function institutionKindOf(row: Record<string, unknown>, name: string): { typeCode: string; typeName: string } {
  const explicit = textOf(pick(row, ["institutionTypeCode", "typeCode", "type"]))?.toUpperCase() ?? "";
  const haystack = `${explicit} ${name} ${textOf(pick(row, ["institutionType", "typeName"])) ?? ""}`.toUpperCase();
  if (explicit && !haystack.includes("MINISTRY") && !haystack.includes("COUNCIL")) {
    return { typeCode: slugify(explicit).toUpperCase().replace(/-/g, "_"), typeName: explicit };
  }
  if (haystack.includes("COUNCIL")) return { typeCode: "COUNCIL", typeName: "Local government council" };
  if (haystack.includes("LEGISLATURE") || haystack.includes("ASSEMBLY") || haystack.includes("PARLIAMENT") || haystack.includes("SENATE") || haystack.includes("HOUSE OF REPRESENTATIVES")) {
    return { typeCode: "LEGISLATURE", typeName: "Legislature" };
  }
  if (haystack.includes("MINISTRY")) return { typeCode: "MINISTRY", typeName: "Ministry" };
  if (haystack.includes("DEPARTMENT")) return { typeCode: "DEPARTMENT", typeName: "Department" };
  return { typeCode: "MDA", typeName: "Ministry, department or agency" };
}

function institutionFromRow(row: Record<string, unknown>, context: ConnectorRecordContext): NormalisedInstitutionRecord {
  const geo = geoOf(row);
  const name = textOf(pick(row, ["institutionName", "name", "title", "mda", "ministry", "agency", "councilName"])) ?? "";
  const code = textOf(pick(row, ["institutionCode", "mdaCode", "code"]));
  const tier = resolveTier(pick(row, ["tier", "governmentTier", "levelOfGovernment"]))
    ?? (geo.lgaName || geo.lgaCode ? "LOCAL" : geo.stateName || geo.stateCode ? "STATE" : "FEDERAL");
  const kind = institutionKindOf(row, name);
  const formerRaw = pick(row, ["formerNames", "formerName", "previousNames"]);
  const formerNames = Array.isArray(formerRaw)
    ? formerRaw.map((value) => String(value).trim()).filter(Boolean)
    : textOf(formerRaw) ? [String(formerRaw)] : [];
  return {
    entityType: "INSTITUTION",
    naturalKey: `${tier}:${geoSegment(tier, geo)}:${slugify(code ?? name)}`,
    ...geo,
    name,
    code,
    acronym: textOf(pick(row, ["acronym", "abbreviation"])),
    typeCode: kind.typeCode,
    typeName: kind.typeName,
    tier,
    parentName: textOf(pick(row, ["parentName", "parentMinistry", "parentInstitution", "parent"])),
    parentCode: textOf(pick(row, ["parentCode", "parentMinistryCode"])),
    parentSlug: textOf(pick(row, ["parentSlug"])),
    formerNames,
    status: (textOf(pick(row, ["status"])) ?? "ACTIVE").toUpperCase(),
    lastVerifiedAt: lastVerifiedOf(row, context),
    sourceReference: sourceReferenceOf(row, context),
    verificationStatus: verificationOf(row, "OFFICIALLY_PUBLISHED"),
  };
}

function validateInstitution(record: NormalisedInstitutionRecord): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!record.name) errors.push("missing institution name");
  if (!["FEDERAL", "STATE", "LOCAL"].includes(record.tier)) errors.push(`unknown institution tier: ${record.tier}`);
  if (!record.sourceReference) errors.push("missing source reference: every institution profile carries its source");
  if (!record.lastVerifiedAt) errors.push("missing last verified date: every institution profile carries one");
  if (record.parentSlug && record.parentSlug === slugify(record.code ?? record.name)) {
    errors.push("institution names itself as its parent");
  }
  if (!record.parentName && !record.parentCode && !record.parentSlug && (record.typeCode === "DEPARTMENT" || record.typeCode === "AGENCY")) {
    warnings.push("department or agency row carries no parent ministry; publish the parent link when the source names it");
  }
  return { valid: errors.length === 0, errors, warnings };
}

interface OfficialOptions {
  defaultSourceSystem: string;
  forceCommunityReported?: boolean;
}

function officialFromRow(row: Record<string, unknown>, context: ConnectorRecordContext, options: OfficialOptions): NormalisedOfficialRecord {
  const geo = geoOf(row);
  const fullName = textOf(pick(row, ["fullName", "officialName", "name", "personName"])) ?? "";
  const officeTitle = textOf(pick(row, ["officeTitle", "office", "title", "position", "role"])) ?? "";
  const officeKind = (textOf(pick(row, ["officeKind", "officeType"])) ?? classifyOfficeKind(officeTitle)).toUpperCase();
  const officeTier = resolveTier(pick(row, ["officeTier", "tier", "governmentTier"]))
    ?? (geo.lgaName || geo.lgaCode ? "LOCAL" : geo.stateName || geo.stateCode ? "STATE" : "FEDERAL");
  const explicitLevel = textOf(pick(row, ["officeLevel", "level"]))?.toUpperCase();
  const officeLevel: OfficeLevelValue = explicitLevel === "EXECUTIVE" || explicitLevel === "LEGISLATURE"
    ? explicitLevel
    : ["SENATOR", "HOUSE_MEMBER", "STATE_ASSEMBLY_MEMBER", "LEGISLATURE"].includes(officeKind)
      ? "LEGISLATURE"
      : "EXECUTIVE";
  let institutionName = textOf(pick(row, ["institutionName", "institution", "ministry", "agency", "assemblyName", "councilName"])) ?? "";
  if (!institutionName && (officeKind === "SENATOR" || officeKind === "HOUSE_MEMBER")) institutionName = "National Assembly";
  if (!institutionName && officeKind === "LGA_OFFICIAL" && geo.lgaName) institutionName = `${geo.lgaName} Council`;
  const tenureStart = dateOf(pick(row, ["tenureStart", "startDate", "swornInDate", "fromDate"]))
    ?? (textOf(pick(row, ["startYear"])) ? `${textOf(pick(row, ["startYear"]))}-01-01T00:00:00.000Z` : null)
    ?? "";
  const tenureEndRaw = pick(row, ["tenureEnd", "endDate", "leftOfficeDate", "toDate"]);
  const tenureEnd = tenureEndRaw === null || tenureEndRaw === undefined || String(tenureEndRaw).trim().toLowerCase() === "current"
    ? null
    : dateOf(tenureEndRaw);
  const constituencyName = textOf(pick(row, ["constituencyName", "constituency", "districtName", "senatorialDistrict"]));
  const explicitConstituencyKind = textOf(pick(row, ["constituencyKind"]))?.toUpperCase();
  const constituencyKind: ConstituencyKindValue | null = explicitConstituencyKind === "SENATORIAL_DISTRICT" || explicitConstituencyKind === "FEDERAL" || explicitConstituencyKind === "STATE"
    ? explicitConstituencyKind
    : officeKind === "SENATOR" ? "SENATORIAL_DISTRICT"
      : officeKind === "HOUSE_MEMBER" ? "FEDERAL"
        : officeKind === "STATE_ASSEMBLY_MEMBER" ? "STATE"
          : null;
  const sourceOfficialId = textOf(pick(row, ["sourceOfficialId", "inecId", "nassId", "officialSourceId", "id"]));
  const sourceSystem = textOf(pick(row, ["sourceSystem", "sourcePublisher"])) ?? options.defaultSourceSystem;
  return {
    entityType: "OFFICIAL",
    naturalKey: sourceOfficialId
      ? `official:${slugify(sourceSystem)}:${slugify(sourceOfficialId)}`
      : `official:${slugify(fullName)}`,
    ...geo,
    fullName,
    sourceOfficialId,
    sourceSystem,
    officeKind,
    officeTitle,
    officeTier,
    officeLevel,
    institutionName,
    institutionCode: textOf(pick(row, ["institutionCode", "mdaCode"])),
    constituencyName,
    constituencyKind,
    partyName: textOf(pick(row, ["partyName", "party"])),
    partyAbbreviation: textOf(pick(row, ["partyAbbreviation", "partyAbbr", "partyAbbreviationCode"])),
    tenureStart,
    tenureEnd,
    affiliationStart: dateOf(pick(row, ["affiliationStart", "partySince"])) ?? (tenureStart || null),
    affiliationEnd: dateOf(pick(row, ["affiliationEnd"])) ?? tenureEnd,
    lastVerifiedAt: lastVerifiedOf(row, context),
    sourceReference: sourceReferenceOf(row, context),
    verificationStatus: options.forceCommunityReported ? "COMMUNITY_REPORTED" : verificationOf(row, "OFFICIALLY_PUBLISHED"),
  };
}

function validateOfficial(record: NormalisedOfficialRecord): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!record.fullName) errors.push("missing official full name");
  if (!record.officeTitle) errors.push("missing office title: a profile needs the office the person holds");
  if (!record.institutionName && !record.institutionCode) errors.push("missing institution: the office sits in an institution");
  if (!record.tenureStart) errors.push("missing tenure start date");
  if (record.tenureStart && record.tenureEnd && record.tenureEnd < record.tenureStart) errors.push("tenure end is before its start");
  if (!record.sourceReference) errors.push("missing source reference (INEC, NASS or state record identifier or URL)");
  if (!record.lastVerifiedAt) errors.push("missing last verified date");
  if (["SENATOR", "HOUSE_MEMBER", "STATE_ASSEMBLY_MEMBER"].includes(record.officeKind) && !record.constituencyName) {
    warnings.push("legislative office row carries no constituency name; add it when the source publishes it");
  }
  if (record.verificationStatus === "COMMUNITY_REPORTED") {
    warnings.push("community reported record: staged for cross-checking and kept out of the public directory until an official source verifies it");
  }
  return { valid: errors.length === 0, errors, warnings };
}

function wrap(
  record: NormalisedAllocationRecord | NormalisedLgaProfileRecord | NormalisedInstitutionRecord | NormalisedOfficialRecord,
  context: ConnectorRecordContext,
  transformations: NormalisedGovernmentRecord["transformations"],
): NormalisedGovernmentRecord {
  return {
    record,
    provenance: { ...context.provenanceBase, originalSourceIdentifier: record.naturalKey },
    transformations,
  };
}

/** FAAC allocation connector shared by the NBS and OAGF catalogue entries. */
abstract class FaacConnectorBase implements GovernmentDataConnector {
  abstract readonly connectorKey: string;
  abstract readonly sourceName: string;
  readonly sourceType = "excel" as const;
  readonly extractionMethod = "EXCEL_IMPORT" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    return fetchAny(input, this);
  }

  async normalize(raw: unknown, context: ConnectorRecordContext): Promise<NormalisedGovernmentRecord[]> {
    const row = asRow(raw);
    const record = allocationFromRow(row, context);
    return [wrap(record, context, [
      { targetField: "tier", sourceField: "tier", rawValue: record.tier },
      { targetField: "amount", sourceField: "amount", rawValue: record.amount || null },
      { targetField: "currency", sourceField: "currency", rawValue: record.currency },
      { targetField: "periodStart", sourceField: "period", rawValue: record.periodStart || null },
      { targetField: "periodEnd", sourceField: "period", rawValue: record.periodEnd || null },
      { targetField: "lgaCode", sourceField: "lgaCode", rawValue: record.lgaCode },
      { targetField: "stateCode", sourceField: "stateCode", rawValue: record.stateCode },
    ])];
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    if (record.record.entityType !== "ALLOCATION") {
      return { valid: false, errors: ["FAAC connector normalises to ALLOCATION records only"], warnings: [] };
    }
    return validateAllocation(record.record, record.provenance);
  }
}

export class NbsFaacConnector extends FaacConnectorBase {
  readonly connectorKey = "nbs-faac";
  readonly sourceName = "National Bureau of Statistics (FAAC reports)";
}

export class OagfFaacConnector extends FaacConnectorBase {
  readonly connectorKey = "oagf-faac";
  readonly sourceName = "Office of the Accountant-General of the Federation (FAAC)";
}

/** Local Governance Accountability Portal: profiles, FAAC history and officials. */
export class LgaPortalConnector implements GovernmentDataConnector {
  readonly connectorKey = "lga-portal";
  readonly sourceName = "Local Governance Accountability Portal";
  readonly sourceType = "api" as const;
  readonly extractionMethod = "API" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    return fetchAny(input, this);
  }

  async normalize(raw: unknown, context: ConnectorRecordContext): Promise<NormalisedGovernmentRecord[]> {
    const row = asRow(raw);
    const hint = (textOf(pick(row, ["recordType", "entityType", "kind"])) ?? "").toUpperCase();
    const hasAmount = moneyOf(pick(row, ["amount", "allocation", "faacAllocation", "netAllocation", "allocationAmount"])) !== null;
    const hasOfficial = Boolean(textOf(pick(row, ["fullName", "officialName", "personName"])) && textOf(pick(row, ["officeTitle", "office", "position"])));
    if (hint.includes("ALLOCATION") || hint.includes("FAAC") || (!hasOfficial && hasAmount)) {
      const record = allocationFromRow(row, context);
      return [wrap(record, context, [
        { targetField: "tier", sourceField: "tier", rawValue: record.tier },
        { targetField: "amount", sourceField: "amount", rawValue: record.amount || null },
        { targetField: "periodStart", sourceField: "period", rawValue: record.periodStart || null },
      ])];
    }
    if (hint.includes("OFFICIAL") || hasOfficial) {
      const record = officialFromRow(row, context, { defaultSourceSystem: "LGA_PORTAL", forceCommunityReported: true });
      return [wrap(record, context, [
        { targetField: "fullName", sourceField: "officialName", rawValue: record.fullName || null },
        { targetField: "officeTitle", sourceField: "officeTitle", rawValue: record.officeTitle || null },
        { targetField: "tenureStart", sourceField: "startDate", rawValue: record.tenureStart || null },
        { targetField: "verificationStatus", sourceField: "portal cross-check required", rawValue: record.verificationStatus },
      ])];
    }
    const record = lgaProfileFromRow(row, context);
    return [wrap(record, context, [
      { targetField: "stateSlug", sourceField: "state", rawValue: record.stateSlug ?? record.stateName },
      { targetField: "lgaSlug", sourceField: "lga", rawValue: record.lgaSlug ?? record.lgaName },
      { targetField: "councilName", sourceField: "councilName", rawValue: record.councilName },
      { targetField: "verificationStatus", sourceField: "verificationStatus", rawValue: record.verificationStatus },
    ])];
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    if (record.record.entityType === "ALLOCATION") return validateAllocation(record.record, record.provenance);
    if (record.record.entityType === "LGA_PROFILE") return validateLgaProfile(record.record, record.provenance);
    if (record.record.entityType === "OFFICIAL") return validateOfficial(record.record);
    return { valid: false, errors: ["lga-portal normalises to ALLOCATION, LGA_PROFILE or OFFICIAL records"], warnings: [] };
  }
}

/** Elected officials from INEC, National Assembly and state assembly records. */
export class InecNassOfficialsConnector implements GovernmentDataConnector {
  readonly connectorKey = "inec-nass-officials";
  readonly sourceName = "INEC, National Assembly and state records (elected officials)";
  readonly sourceType = "api" as const;
  readonly extractionMethod = "API" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    return fetchAny(input, this);
  }

  async normalize(raw: unknown, context: ConnectorRecordContext): Promise<NormalisedGovernmentRecord[]> {
    const row = asRow(raw);
    const explicitSource = textOf(pick(row, ["sourceSystem", "sourcePublisher"]))?.toUpperCase();
    const record = officialFromRow(row, context, {
      defaultSourceSystem: explicitSource?.includes("INEC") ? "INEC" : explicitSource?.includes("NASS") || explicitSource?.includes("NATIONAL ASSEMBLY") ? "NASS" : "INEC_NASS_STATE",
    });
    return [wrap(record, context, [
      { targetField: "fullName", sourceField: "fullName", rawValue: record.fullName || null },
      { targetField: "officeTitle", sourceField: "officeTitle", rawValue: record.officeTitle || null },
      { targetField: "officeKind", sourceField: "officeTitle", rawValue: record.officeKind },
      { targetField: "tenureStart", sourceField: "tenureStart", rawValue: record.tenureStart || null },
      { targetField: "tenureEnd", sourceField: "tenureEnd", rawValue: record.tenureEnd },
      { targetField: "lastVerifiedAt", sourceField: "lastVerifiedAt", rawValue: record.lastVerifiedAt },
      { targetField: "sourceReference", sourceField: "sourceReference", rawValue: record.sourceReference },
    ])];
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    if (record.record.entityType !== "OFFICIAL") {
      return { valid: false, errors: ["inec-nass-officials normalises to OFFICIAL records only"], warnings: [] };
    }
    return validateOfficial(record.record);
  }
}

/** Ministries, departments, agencies and councils with tier and parent links. */
export class InstitutionsConnector implements GovernmentDataConnector {
  readonly connectorKey = "institutions";
  readonly sourceName = "MDAs and councils (institution lists)";
  readonly sourceType = "csv" as const;
  readonly extractionMethod = "CSV_IMPORT" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    return fetchAny(input, this);
  }

  async normalize(raw: unknown, context: ConnectorRecordContext): Promise<NormalisedGovernmentRecord[]> {
    const row = asRow(raw);
    const record = institutionFromRow(row, context);
    return [wrap(record, context, [
      { targetField: "name", sourceField: "name", rawValue: record.name || null },
      { targetField: "code", sourceField: "code", rawValue: record.code },
      { targetField: "tier", sourceField: "tier", rawValue: record.tier },
      { targetField: "typeCode", sourceField: "type", rawValue: record.typeCode },
      { targetField: "parentName", sourceField: "parentMinistry", rawValue: record.parentName },
      { targetField: "lastVerifiedAt", sourceField: "lastVerifiedAt", rawValue: record.lastVerifiedAt },
      { targetField: "sourceReference", sourceField: "sourceReference", rawValue: record.sourceReference },
    ])];
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    if (record.record.entityType !== "INSTITUTION") {
      return { valid: false, errors: ["institutions normalises to INSTITUTION records only"], warnings: [] };
    }
    return validateInstitution(record.record);
  }
}

export { validateAllocation, validateInstitution, validateLgaProfile, validateOfficial };
