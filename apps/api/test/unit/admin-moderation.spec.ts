import { ForbiddenException } from "@nestjs/common";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  ROLE_DEFINITIONS,
  createDataSourceSchema,
  createInstitutionSchema,
  createOfficialSchema,
  createProjectSchema,
} from "@repwatch/shared";
import { AuditService } from "../../src/modules/identity/audit.service";
import { AuthorizationService } from "../../src/modules/identity/authorization.service";
import type { AuthPrincipal } from "../../src/modules/identity/identity.types";
import { AdminDashboardService } from "../../src/modules/admin/admin-dashboard.service";
import { AdminRecordsService } from "../../src/modules/admin/admin-records.service";
import { effectiveOn } from "../../src/modules/people/tenure.service";

// ---------------------------------------------------------------------------
// Shared schema rules (blueprint 09 sections 3 and 4, Stage 10)
// ---------------------------------------------------------------------------

describe("admin form schemas", () => {
  it("requires the geo pairing that matches the institution tier", () => {
    const base = {
      name: "Abia State Ministry of Works",
      typeId: "type-mda",
      reason: "Creating the ministry record from the published organogram.",
    };
    expect(createInstitutionSchema.safeParse({ ...base, tier: "STATE" }).success).toBe(false);
    expect(createInstitutionSchema.safeParse({ ...base, tier: "STATE", stateId: "state-abia" }).success).toBe(true);
    expect(createInstitutionSchema.safeParse({ ...base, tier: "LOCAL", stateId: "state-abia" }).success).toBe(false);
    expect(
      createInstitutionSchema.safeParse({ ...base, tier: "LOCAL", stateId: "state-abia", lgaId: "lga-aba-north" }).success,
    ).toBe(true);
    expect(createInstitutionSchema.safeParse({ ...base, tier: "FEDERAL", stateId: "state-abia" }).success).toBe(false);
  });

  it("supports a second official tenure and rejects overlapping tenures for one person", () => {
    const official = {
      fullName: "Adaeze Example",
      reason: "Entering the member record from the official gazette.",
      tenures: [
        { officeId: "office-1", startDate: "2019-06-01", endDate: "2023-05-31" },
        { officeId: "office-2", startDate: "2023-06-01" },
      ],
    };
    expect(createOfficialSchema.safeParse(official).success).toBe(true);

    const overlapping = {
      ...official,
      tenures: [
        { officeId: "office-1", startDate: "2019-06-01" },
        { officeId: "office-2", startDate: "2023-06-01" },
      ],
    };
    const parsed = createOfficialSchema.safeParse(overlapping);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.path.join(".").includes("tenures"))).toBe(true);
    }
  });

  it("requires a source record for a photograph and a reason for every admin change", () => {
    const parsed = createOfficialSchema.safeParse({
      fullName: "Adaeze Example",
      photographUrl: "https://example.gov.ng/photo.jpg",
      reason: "short",
      tenures: [{ officeId: "office-1", startDate: "2019-06-01" }],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const paths = parsed.error.issues.map((issue) => issue.path.join("."));
      expect(paths).toContain("photographSourceRecordId");
      expect(paths).toContain("reason");
    }
  });

  it("rejects entering one figure as both the project budget amount and contract amount", () => {
    const project = {
      title: "Umuahia ring road phase one",
      tier: "STATE",
      fundingInstitutionId: "inst-1",
      implementingInstitutionId: "inst-2",
      budgetAmount: "500000000.00",
      contractAmount: "500000000.00",
      locations: [{ stateId: "state-abia", locationLabel: "Umuahia" }],
      reason: "Creating the project from the published budget book.",
    };
    const parsed = createProjectSchema.safeParse(project);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.path.join(".") === "contractAmount")).toBe(true);
    }
    expect(createProjectSchema.safeParse({ ...project, contractAmount: "480000000.00" }).success).toBe(true);
  });

  it("requires a sponsoring official to carry an evidence source record", () => {
    const project = {
      title: "Umuahia ring road phase one",
      tier: "STATE",
      fundingInstitutionId: "inst-1",
      implementingInstitutionId: "inst-2",
      sponsoringOfficialId: "official-1",
      locations: [{ stateId: "state-abia", locationLabel: "Umuahia" }],
      reason: "Creating the project from the published budget book.",
    };
    expect(createProjectSchema.safeParse(project).success).toBe(false);
    expect(createProjectSchema.safeParse({ ...project, sponsoringEvidenceSourceRecordId: "source-1" }).success).toBe(true);
  });

  it("stores source type, URL, tier, category and frequency, and keeps licences conditional", () => {
    const source = {
      sourceName: "Bureau of Public Procurement NOCOPO",
      sourceType: "api",
      sourceUrl: "https://example.gov.ng/nocopo",
      governmentTier: "FEDERAL",
      dataCategory: "CONTRACTS",
      collectionFrequency: "WEEKLY",
      connectorKey: "bpp-nocopo",
      licenceNote: "Published open data with attribution.",
      credentialEnvRef: "BPP_API_TOKEN",
      reason: "Configuring the federal contracts feed for scheduled collection.",
    };
    const parsed = createDataSourceSchema.safeParse(source);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.sourceType).toBe("api");
      expect(parsed.data.sourceUrl).toContain("example.gov.ng");
      expect(parsed.data.governmentTier).toBe("FEDERAL");
      expect(parsed.data.dataCategory).toBe("CONTRACTS");
      expect(parsed.data.collectionFrequency).toBe("WEEKLY");
    }
    // No licence note and an active source cannot publish credentials.
    expect(createDataSourceSchema.safeParse({ ...source, licenceNote: undefined, licenceName: undefined }).success).toBe(false);
    // A secret value is not an UPPER_SNAKE_CASE environment variable name.
    expect(createDataSourceSchema.safeParse({ ...source, credentialEnvRef: "actual-secret-value-123" }).success).toBe(false);
    // An API source needs a registered connector key.
    expect(createDataSourceSchema.safeParse({ ...source, connectorKey: undefined }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// In-memory Prisma fake
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

function matchesWhere(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [key, condition] of Object.entries(where)) {
    if (key === "OR") {
      if (!Array.isArray(condition) || !condition.some((clause) => matchesWhere(row, clause))) return false;
      continue;
    }
    if (key === "AND") {
      if (!Array.isArray(condition) || !condition.every((clause) => matchesWhere(row, clause))) return false;
      continue;
    }
    if (key === "NOT" && condition && typeof condition === "object" && "id" in condition) {
      if (row.id === condition.id) return false;
      continue;
    }
    if (condition !== null && typeof condition === "object" && !(condition instanceof Date) && !Array.isArray(condition)) {
      if ("gte" in condition && !(row[key] >= condition.gte)) return false;
      if ("in" in condition && !condition.in.includes(row[key])) return false;
      if ("not" in condition && row[key] === condition.not) return false;
      continue;
    }
    if (row[key] !== condition) return false;
  }
  return true;
}

class FakeModel {
  constructor(
    private readonly rows: Row[],
    private readonly prefix: string,
    private readonly hydrate?: (row: Row, include: Row | undefined) => Row,
  ) {}

  private nextId(): string {
    return `${this.prefix}-${this.rows.length + 1}-${Math.floor(Math.random() * 1e6)}`;
  }

  async findUnique(args: { where: Row; select?: Row; include?: Row }) {
    const where = args.where;
    let row: Row | undefined;
    if (where.family_slug) {
      row = this.rows.find((entry) => entry.family === where.family_slug.family && entry.slug === where.family_slug.slug);
    } else {
      row = this.rows.find((entry) => matchesWhere(entry, where));
    }
    if (!row) return null;
    return this.hydrate ? this.hydrate({ ...row }, args.include) : { ...row };
  }

  async findFirst(args: { where?: Row; select?: Row; include?: Row }) {
    const row = this.rows.find((entry) => matchesWhere(entry, args.where));
    return row ? (this.hydrate ? this.hydrate({ ...row }, args.include) : { ...row }) : null;
  }

  async findMany(args: { where?: Row; take?: number; skip?: number; include?: Row; orderBy?: unknown } = {}) {
    let rows = this.rows.filter((entry) => matchesWhere(entry, args.where));
    if (args.take) rows = rows.slice(args.skip ?? 0, (args.skip ?? 0) + args.take);
    else if (args.skip) rows = rows.slice(args.skip);
    return rows.map((row) => (this.hydrate ? this.hydrate({ ...row }, args.include) : { ...row }));
  }

  async count(args: { where?: Row } = {}) {
    return this.rows.filter((entry) => matchesWhere(entry, args.where)).length;
  }

  async create(args: { data: Row }) {
    const row: Row = {
      id: args.data.id ?? this.nextId(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...args.data,
    };
    this.rows.push(row);
    return { ...row };
  }

  async update(args: { where: Row; data: Row }) {
    const row = this.rows.find((entry) => entry.id === args.where.id);
    if (!row) throw new Error("update target missing in fake");
    Object.assign(row, args.data);
    row.updatedAt = new Date();
    return { ...row };
  }

  async upsert(args: { where: Row; create: Row; update: Row; select?: Row }) {
    const existing = this.rows.find((entry) => matchesWhere(entry, args.where));
    if (existing) {
      Object.assign(existing, args.update);
      return { ...existing };
    }
    const row: Row = { id: this.nextId(), createdAt: new Date(), updatedAt: new Date(), ...args.create };
    this.rows.push(row);
    return { ...row };
  }
}

function principalFor(roleKeys: string[], overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  const grants: AuthPrincipal["permissionGrants"] = [];
  for (const key of roleKeys) {
    const role = ROLE_DEFINITIONS.find((entry) => entry.key === key);
    if (!role) continue;
    for (const permission of role.permissions) grants.push({ key: permission, requiresScope: false });
    for (const permission of role.scopedPermissions) grants.push({ key: permission, requiresScope: true });
  }
  return {
    kind: "user",
    id: "user-1",
    email: "user@example.ng",
    name: "Test User",
    roleKeys,
    permissionGrants: grants,
    scopes: [],
    sessionId: "session-1",
    mfaVerified: true,
    ...overrides,
  };
}

const ABIA = "state-abia";
const ABA_NORTH = "lga-aba-north";
const LAGOS = "state-lagos";

function buildFake() {
  const db = {
    states: [
      { id: ABIA, name: "Abia", slug: "abia", code: "NG002" },
      { id: LAGOS, name: "Lagos", slug: "lagos", code: "NG001" },
    ],
    lgas: [
      { id: ABA_NORTH, stateId: ABIA, name: "Aba North", slug: "aba-north", sourceCode: "NG002001" },
      { id: "lga-ikeja", stateId: LAGOS, name: "Ikeja", slug: "ikeja", sourceCode: "NG001001" },
    ],
    wards: [] as Row[],
    institutionTypes: [{ id: "type-mda", code: "MDA", name: "Ministry, Department or Agency" }],
    institutions: [
      { id: "inst-1", name: "Abia State Ministry of Works", slug: "abia-ministry-of-works", tier: "STATE", stateId: ABIA, lgaId: null },
      { id: "inst-2", name: "Abia State Rural Roads Agency", slug: "abia-rural-roads", tier: "STATE", stateId: ABIA, lgaId: null },
      { id: "inst-fed", name: "Federal Ministry of Works", slug: "federal-ministry-of-works", tier: "FEDERAL", stateId: null, lgaId: null },
    ],
    offices: [
      { id: "office-1", title: "Governor of Abia", slug: "governor-of-abia", tier: "STATE", level: "EXECUTIVE", institutionId: "inst-1", stateId: ABIA, lgaId: null, wardId: null, constituencyId: null },
      { id: "office-2", title: "Senator for Abia South", slug: "senator-abia-south", tier: "STATE", level: "LEGISLATURE", institutionId: "inst-fed", stateId: ABIA, lgaId: null, wardId: null, constituencyId: null },
    ],
    parties: [{ id: "party-1", name: "Example Party", slug: "example-party", abbreviation: "EXP" }],
    officials: [
      {
        id: "official-1",
        slug: "adaeze-example",
        fullName: "Adaeze Example",
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: "source-1",
        verifiedById: "user-9",
        verifiedAt: new Date("2024-01-01T00:00:00.000Z"),
        tenures: [
          {
            id: "tenure-old",
            officialId: "official-1",
            officeId: "office-1",
            startDate: new Date("2019-06-01T00:00:00.000Z"),
            endDate: new Date("2023-05-31T00:00:00.000Z"),
          },
        ],
      },
    ],
    officeTenures: [
      {
        id: "tenure-old",
        officialId: "official-1",
        officeId: "office-1",
        startDate: new Date("2019-06-01T00:00:00.000Z"),
        endDate: new Date("2023-05-31T00:00:00.000Z"),
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: "source-1",
      },
    ],
    affiliations: [] as Row[],
    electionEvents: [] as Row[],
    biographies: [] as Row[],
    publicProfiles: [] as Row[],
    photographs: [] as Row[],
    contractors: [{ id: "contractor-1", name: "Example Builders Ltd", slug: "example-builders" }],
    contracts: [
      {
        id: "contract-1",
        slug: "aba-north-road-contract",
        ocid: "OCID-ABA-1",
        title: "Aba North Road Contract",
        status: "AWARDED",
        awardValue: "500000000",
        currency: "NGN",
        awardDate: new Date("2026-01-15T00:00:00.000Z"),
        method: "Open bidding",
        category: "Works",
        stateId: ABIA,
        lgaId: ABA_NORTH,
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: "source-1",
      },
    ],
    projects: [] as Row[],
    projectLocations: [] as Row[],
    projectAttributions: [] as Row[],
    dataSources: [
      { id: "source-ds-1", slug: "bpp-nocopo", name: "BPP NOCOPO", sourceType: "api", baseUrl: "https://example.gov.ng", publisherName: "BPP", isActive: true, governmentTier: "FEDERAL", dataCategory: "CONTRACTS", collectionFrequency: "WEEKLY", connectorKey: "bpp-nocopo", credentialEnvRef: "BPP_API_TOKEN", licenceName: "Open data", termsNotes: null, coverageNotes: null, updateSchedule: "WEEKLY" },
    ],
    categories: [] as Row[],
    verificationRequests: [] as Row[],
    publishedReports: [] as Row[],
    users: [
      { id: "user-1", name: "Test User", email: "user@example.ng" },
      { id: "mod-abia", name: "Abia Moderator", email: "mod@example.ng" },
      { id: "mod-lagos", name: "Lagos Moderator", email: "mod2@example.ng" },
    ],
    auditLogs: [] as Row[],
    verifications: [] as Row[],
    moderationActions: [] as Row[],
    transformationHistory: [] as Row[],
    publicReports: [
      {
        id: "report-1",
        reference: "RW-REP-20261218-ABIA01",
        projectName: "Aba North Road",
        projectId: null,
        stateId: ABIA,
        lgaId: ABA_NORTH,
        observationKind: "WORK_STOPPED",
        description: "Work stopped at the Aba North site last month and no workers were seen.",
        status: "PENDING_REVIEW",
        spamFlagged: false,
        escalated: false,
        duplicateCandidateOfId: null,
        submitterId: "user-1",
        createdAt: new Date("2026-12-17T10:00:00.000Z"),
        attachments: [{ scanStatus: "CLEAN" }],
      },
      {
        id: "report-2",
        reference: "RW-REP-20261218-LAGO01",
        projectName: "Ikeja market works",
        projectId: null,
        stateId: LAGOS,
        lgaId: "lga-ikeja",
        observationKind: "CONSTRUCTION_ONGOING",
        description: "Workers were on site at the Ikeja market project this week.",
        status: "PENDING_REVIEW",
        spamFlagged: false,
        escalated: false,
        duplicateCandidateOfId: null,
        submitterId: null,
        createdAt: new Date("2026-12-17T11:00:00.000Z"),
        attachments: [],
      },
    ],
    corrections: [
      {
        id: "correction-1",
        reference: "RW-COR-20261218-ABIA01",
        recordType: "CONTRACT",
        recordId: "contract-1",
        recordLabel: "Aba North Road Contract",
        fieldName: "awardValue",
        status: "PENDING_REVIEW",
        spamFlagged: false,
        escalated: false,
        duplicateOfId: null,
        submitterId: null as string | null,
        createdAt: new Date("2026-12-17T12:00:00.000Z"),
        attachments: [] as Row[],
      },
      {
        id: "correction-2",
        reference: "RW-COR-20261218-ABIA02",
        recordType: "OFFICIAL",
        recordId: "official-1",
        recordLabel: "Adaeze Example",
        fieldName: "fullName",
        status: "PENDING_REVIEW",
        spamFlagged: false,
        escalated: false,
        duplicateOfId: null,
        submitterId: null as string | null,
        createdAt: new Date("2026-12-17T12:30:00.000Z"),
        attachments: [] as Row[],
      },
    ],
    reviewQueueItems: [
      {
        id: "review-1",
        importRowId: "import-row-1",
        importJobId: "job-1",
        entityType: "CONTRACT",
        naturalKey: "OCID-ABA-1",
        status: "PENDING",
        priority: "NORMAL",
        reason: "Normalised contract awaiting approval",
        duplicateOf: null,
        createdAt: new Date("2026-12-17T09:00:00.000Z"),
      },
    ],
    importRows: [
      { id: "import-row-1", status: "PENDING_REVIEW", errors: null, normalisedPayload: null },
      { id: "import-row-2", status: "FAILED", errors: ["amount missing"], normalisedPayload: null },
    ],
    importJobs: [
      { id: "job-1", dataSourceId: "source-ds-1", connectorKey: "bpp-nocopo", status: "COMPLETED", createdAt: new Date("2026-12-17T09:00:00.000Z") },
      { id: "job-2", dataSourceId: "source-ds-1", connectorKey: "bpp-nocopo", status: "FAILED", createdAt: new Date("2026-12-16T09:00:00.000Z") },
    ],
    constituencies: [{ id: "const-1", stateId: ABIA, name: "Abia South", slug: "abia-south", kind: "SENATORIAL_DISTRICT" }],
  };

  const byId = (rows: Row[]) => (id: unknown) => rows.find((row) => row.id === id) ?? null;

  const fake: Record<string, any> = {
    state: new FakeModel(db.states, "state"),
    lga: new FakeModel(db.lgas, "lga"),
    ward: new FakeModel(db.wards, "ward"),
    institutionType: new FakeModel(db.institutionTypes, "type"),
    institution: new FakeModel(db.institutions, "institution"),
    office: new FakeModel(db.offices, "office"),
    politicalParty: new FakeModel(db.parties, "party"),
    contractor: new FakeModel(db.contractors, "contractor"),
    constituency: new FakeModel(db.constituencies, "constituency"),
    official: new FakeModel(db.officials, "official", (row, include) => {
      if (include?.tenures) {
        row.tenures = db.officeTenures.filter((tenure) => tenure.officialId === row.id).map((tenure) => ({ ...tenure }));
      }
      return row;
    }),
    officeTenure: new FakeModel(db.officeTenures, "tenure"),
    politicalAffiliation: new FakeModel(db.affiliations, "affiliation"),
    electionEvent: new FakeModel(db.electionEvents, "election"),
    biography: new FakeModel(db.biographies, "biography"),
    publicProfile: new FakeModel(db.publicProfiles, "profile"),
    photograph: new FakeModel(db.photographs, "photo"),
    contract: new FakeModel(db.contracts, "contract"),
    project: new FakeModel(db.projects, "project"),
    projectLocation: new FakeModel(db.projectLocations, "location"),
    projectAttribution: new FakeModel(db.projectAttributions, "attribution"),
    dataSource: new FakeModel(db.dataSources, "datasource"),
    category: new FakeModel(db.categories, "category"),
    verificationRequest: new FakeModel(db.verificationRequests, "verification-request"),
    publishedReport: new FakeModel(db.publishedReports, "published-report"),
    user: new FakeModel(db.users, "user"),
    auditLog: new FakeModel(db.auditLogs, "audit", (row, include) => {
      if (include?.actor) row.actor = byId(db.users)(row.actorId) ? { name: byId(db.users)(row.actorId)!.name } : null;
      return row;
    }),
    verification: new FakeModel(db.verifications, "verification", (row, include) => {
      if (include?.actor) row.actor = byId(db.users)(row.actorId) ? { name: byId(db.users)(row.actorId)!.name } : null;
      return row;
    }),
    moderationAction: new FakeModel(db.moderationActions, "moderation", (row, include) => {
      if (include?.actor) row.actor = byId(db.users)(row.actorId) ? { name: byId(db.users)(row.actorId)!.name } : null;
      if (include?.assignee) row.assignee = byId(db.users)(row.assigneeId) ? { name: byId(db.users)(row.assigneeId)!.name } : null;
      return row;
    }),
    transformationHistory: new FakeModel(db.transformationHistory, "transform"),
    publicReport: new FakeModel(db.publicReports, "report", (row) => {
      row.state = byId(db.states)(row.stateId) ? { name: byId(db.states)(row.stateId)!.name } : null;
      row.lga = byId(db.lgas)(row.lgaId) ? { name: byId(db.lgas)(row.lgaId)!.name } : null;
      return row;
    }),
    correction: new FakeModel(db.corrections, "correction"),
    reviewQueueItem: new FakeModel(db.reviewQueueItems, "review", (row, include) => {
      if (include?.importRow) row.importRow = byId(db.importRows)(row.importRowId);
      if (include?.importJob) row.importJob = byId(db.importJobs)(row.importJobId);
      return row;
    }),
    importRow: new FakeModel(db.importRows, "import-row"),
    importJob: new FakeModel(db.importJobs, "job"),
  };
  fake.$transaction = async (callback: (tx: Record<string, any>) => Promise<unknown>) => callback(fake);
  return { fake, db };
}

function recordsService(fake: Record<string, any>) {
  const authorization = new AuthorizationService();
  const audit = new AuditService(fake as never, authorization);
  return { service: new AdminRecordsService(fake as never, audit, authorization), audit, authorization };
}

const META = { ipAddress: "203.0.113.10" };

// ---------------------------------------------------------------------------
// Admin record entry
// ---------------------------------------------------------------------------

describe("admin record entry service", () => {
  it("creates an official with a second tenure without editing the first", async () => {
    const { fake, db } = buildFake();
    const { service } = recordsService(fake);
    const actor = principalFor(["PLATFORM_ADMINISTRATOR"], { id: "user-1", scopes: [{ type: "NATIONWIDE" }] });

    const created = await service.createOfficial(
      actor,
      {
        fullName: "Chidi Example",
        reason: "Entering the senator record from the official gazette.",
        tenures: [
          { officeId: "office-1", startDate: "2023-06-01", endDate: "2027-05-31" },
          { officeId: "office-2", startDate: "2027-06-01", endDate: "2031-05-31" },
        ],
      } as never,
      META,
    );
    expect(created.tenures).toHaveLength(2);
    expect(db.officeTenures.filter((row) => row.officialId === created.id)).toHaveLength(2);
    expect(created.tenures[0].id).not.toEqual(created.tenures[1].id);

    // Adding a further tenure appends a row and leaves both earlier rows untouched.
    const before = db.officeTenures.filter((row) => row.officialId === created.id).map((row) => ({ ...row }));
    await service.addTenure(
      actor,
      created.id,
      {
        tenure: { officeId: "office-1", startDate: "2031-06-01" },
        reason: "Recording the next Abia administration term from the gazette.",
      } as never,
      META,
    );
    const after = db.officeTenures.filter((row) => row.officialId === created.id);
    expect(after).toHaveLength(3);
    for (const previous of before) {
      const current = after.find((row) => row.id === previous.id);
      expect(current).toEqual(previous);
    }
    // The second tenure (office-2) was not closed or edited by the append.
    expect(after.find((row) => row.id === created.tenures[1].id)?.endDate).toEqual(before[1].endDate);
  });

  it("keeps a former officeholder resolvable after a successor starts", () => {
    const tenures = [
      { startDate: new Date("2019-06-01T00:00:00.000Z"), endDate: new Date("2023-05-31T00:00:00.000Z"), label: "former" },
      { startDate: new Date("2023-06-01T00:00:00.000Z"), endDate: null, label: "successor" },
    ];
    expect(effectiveOn(tenures, "2022-01-01")?.label).toBe("former");
    expect(effectiveOn(tenures, "2026-01-01")?.label).toBe("successor");
  });

  it("rejects a duplicate contract OCID and an overlapping office tenure", async () => {
    const { fake } = buildFake();
    const { service } = recordsService(fake);
    const actor = principalFor(["DATA_ADMINISTRATOR"], { id: "user-1" });

    await expect(
      service.createContract(
        actor,
        {
          title: "Aba North Road Contract Again",
          procuringEntityId: "inst-1",
          contractorName: "Example Builders Ltd",
          ocid: "OCID-ABA-1",
          reason: "Entering the published contract award manually.",
        } as never,
        META,
      ),
    ).rejects.toThrow(/already exists/);

    const platform = principalFor(["PLATFORM_ADMINISTRATOR"], { id: "user-1", scopes: [{ type: "NATIONWIDE" }] });
    await expect(
      service.createOfficial(
        platform,
        {
          fullName: "Successor Example",
          reason: "Entering the successor from the official gazette.",
          tenures: [{ officeId: "office-1", startDate: "2020-01-01" }],
        } as never,
        META,
      ),
    ).rejects.toThrow(/already has a tenure/);
  });

  it("stores project budget and contract amounts as separate stage figures with an audit row", async () => {
    const { fake, db } = buildFake();
    const { service } = recordsService(fake);
    const actor = principalFor(["PLATFORM_ADMINISTRATOR"], { id: "user-1", scopes: [{ type: "NATIONWIDE" }] });

    const created = await service.createProject(
      actor,
      {
        title: "Umuahia ring road phase one",
        tier: "STATE",
        fundingInstitutionId: "inst-1",
        implementingInstitutionId: "inst-2",
        budgetAmount: "500000000.00",
        contractAmount: "480000000.00",
        locations: [{ stateId: ABIA, locationLabel: "Umuahia", isPrimary: true }],
        reason: "Creating the project from the published budget book.",
      } as never,
      META,
    );
    const project = db.projects.find((row) => row.id === created.id)!;
    expect(String(project.budgetAmount)).toBe("500000000.00");
    expect(String(project.contractAmount)).toBe("480000000.00");
    const audit = db.auditLogs.find((row) => row.action === "project.create")!;
    expect(audit.reason).toContain("budget book");
    expect(audit.ipAddress).toBe("203.0.113.10");
    expect(audit.newValue.budgetStageLabel).toBe("budget stage");
    expect(audit.newValue.contractStageLabel).toBe("award stage");
  });

  it("creates a data source storing type, URL, tier, category and frequency without exposing a secret", async () => {
    const { fake, db } = buildFake();
    const { service } = recordsService(fake);
    const actor = principalFor(["DATA_ADMINISTRATOR"], { id: "user-1" });

    const created = await service.createDataSource(
      actor,
      {
        sourceName: "Abia State Budget Office releases",
        sourceType: "csv",
        sourceUrl: "https://example.gov.ng/abia-releases.csv",
        governmentTier: "STATE",
        dataCategory: "BUDGETS",
        collectionFrequency: "MONTHLY",
        connectorKey: "generic-csv",
        licenceNote: "Published for reuse with attribution.",
        credentialEnvRef: "ABIA_FEED_TOKEN",
        reason: "Configuring the monthly Abia releases feed.",
      } as never,
      META,
    );
    expect(created.sourceType).toBe("csv");
    expect(created.sourceUrl).toBe("https://example.gov.ng/abia-releases.csv");
    expect(created.governmentTier).toBe("STATE");
    expect(created.dataCategory).toBe("BUDGETS");
    expect(created.collectionFrequency).toBe("MONTHLY");
    expect(created.hasCredentialReference).toBe(true);
    expect(JSON.stringify(created)).not.toContain("ABIA_FEED_TOKEN");
    expect(JSON.stringify(created)).not.toContain("credentialEnvRef");
    const stored = db.dataSources.find((row) => row.id === created.id)!;
    expect(stored.credentialEnvRef).toBe("ABIA_FEED_TOKEN");
  });

  it("blocks a regional moderator from creating an institution outside their scope", async () => {
    const { fake } = buildFake();
    const { service } = recordsService(fake);
    const actor = principalFor(["REGIONAL_MODERATOR"], {
      id: "mod-abia",
      scopes: [{ type: "STATE", stateId: ABIA }],
    });
    await expect(
      service.createInstitution(
        actor,
        {
          name: "Lagos State Ministry of Works",
          typeId: "type-mda",
          tier: "STATE",
          stateId: LAGOS,
          reason: "Creating the Lagos ministry record from the organogram.",
        } as never,
        META,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

// ---------------------------------------------------------------------------
// Dashboard scoping and tabs
// ---------------------------------------------------------------------------

describe("moderator dashboard service", () => {
  it("shows a regional moderator only queue items inside their geographic scope", async () => {
    const { fake } = buildFake();
    const authorization = new AuthorizationService();
    const dashboard = new AdminDashboardService(fake as never, authorization);
    const actor = principalFor(["REGIONAL_MODERATOR"], {
      id: "mod-abia",
      scopes: [{ type: "STATE", stateId: ABIA }],
    });

    const summary = await dashboard.getDashboard(actor);
    expect(summary.counts.pendingSubmissions).toBe(3); // Abia report + contract and official corrections, no Lagos report
    expect(summary.tabs.PROJECT_REPORTS.count).toBe(1);
    expect(summary.tabs.CONTRACT_CORRECTIONS.count).toBe(1);
    expect(summary.tabs.OFFICIAL_CORRECTIONS.count).toBe(1);
    expect(summary.tabs.BUDGET_CORRECTIONS.count).toBe(0);
    expect(summary.tabs.EVIDENCE_UPLOADS.count).toBe(1);
    expect(summary.scope.scoped).toBe(true);

    const reports = await dashboard.getQueue(actor, "PROJECT_REPORTS");
    expect(reports.data.every((item) => item.state === "Abia")).toBe(true);
    expect(reports.data.some((item) => item.reference === "RW-REP-20261218-LAGO01")).toBe(false);
  });

  it("rejects a researcher from the dashboard approval surfaces and flags self-submission", async () => {
    const { fake } = buildFake();
    const authorization = new AuthorizationService();
    const dashboard = new AdminDashboardService(fake as never, authorization);
    const researcher = principalFor(["RESEARCH_ANALYST"], { id: "user-1" });
    // Research Analyst holds no moderation permission at all.
    expect(() => authorization.assertPermission(researcher, "moderation:approve")).toThrow(ForbiddenException);
    expect(authorization.canActOn(researcher, "moderation:approve", {}, "user-1")).toBe(false);

    const verifier = principalFor(["VERIFICATION_MODERATOR"], { id: "user-1", name: "Test User" });
    const conflict = await dashboard.conflictFor(verifier, "user-1", "Test User");
    expect(conflict.hasConflict).toBe(true);
    expect(conflict.canApproveByYou).toBe(false);
    expect(conflict.reasons.join(" ")).toContain("cannot approve");
  });

  it("counts failed imports and sources needing attention in the summary", async () => {
    const { fake } = buildFake();
    const authorization = new AuthorizationService();
    const dashboard = new AdminDashboardService(fake as never, authorization);
    const actor = principalFor(["VERIFICATION_MODERATOR"], { id: "verifier-1" });
    const summary = await dashboard.getDashboard(actor);
    expect(summary.counts.failedImports).toBe(1);
    expect(summary.counts.failedImportJobs).toBe(1);
    expect(summary.counts.sourcesNeedingAttention).toBe(1);
    expect(summary.tabs.IMPORT_REVIEWS.count).toBe(1);
    expect(summary.counts.unresolvedDuplicates).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Audit timeline and append-only surface
// ---------------------------------------------------------------------------

describe("audit timeline service", () => {
  it("merges audit, verification and moderation history oldest first with actor, reason and IP for full viewers", async () => {
    const { fake, db } = buildFake();
    db.auditLogs.push(
      {
        id: "audit-1",
        actorId: "user-1",
        action: "contract.update",
        resourceType: "CONTRACT",
        resourceId: "contract-1",
        previousValue: { awardValue: "500000000" },
        newValue: { awardValue: "480000000" },
        reason: "Correcting the award figure from the award letter.",
        ipAddress: "203.0.113.10",
        createdAt: new Date("2026-12-17T08:00:00.000Z"),
      },
    );
    db.verifications.push({
      id: "verification-1",
      subjectType: "CONTRACT",
      subjectId: "contract-1",
      previousStatus: "OFFICIALLY_PUBLISHED",
      newStatus: "INDEPENDENTLY_VERIFIED",
      actorId: "user-1",
      reason: "Second source confirms the corrected award value.",
      createdAt: new Date("2026-12-17T09:00:00.000Z"),
    });
    const authorization = new AuthorizationService();
    const audit = new AuditService(fake as never, authorization);
    const actor = principalFor(["SUPER_ADMINISTRATOR"], { id: "user-1" });

    const timeline = await audit.timelineForRecord(actor, "CONTRACT", "aba-north-road-contract");
    expect(timeline.resourceId).toBe("contract-1");
    expect(timeline.entries).toHaveLength(2);
    expect(timeline.entries[0].action).toBe("contract.update");
    expect(timeline.entries[0].ipAddress).toBe("203.0.113.10");
    expect(timeline.entries[0].reason).toContain("award letter");
    expect(timeline.entries[1].source).toBe("VERIFICATION");
  });

  it("limits an own-scope viewer to their own rows and refuses roles without audit access", async () => {
    const { fake, db } = buildFake();
    db.auditLogs.push(
      {
        id: "audit-1",
        actorId: "someone-else",
        action: "contract.update",
        resourceType: "Contract",
        resourceId: "contract-1",
        previousValue: null,
        newValue: { title: "Changed" },
        reason: "Changed by another moderator.",
        ipAddress: "198.51.100.5",
        createdAt: new Date("2026-12-17T08:00:00.000Z"),
      },
      {
        id: "audit-2",
        actorId: "mod-abia",
        action: "contract.update",
        resourceType: "Contract",
        resourceId: "contract-1",
        previousValue: null,
        newValue: { title: "Changed by me" },
        reason: "My own change.",
        ipAddress: "203.0.113.10",
        createdAt: new Date("2026-12-17T08:05:00.000Z"),
      },
    );
    const authorization = new AuthorizationService();
    const audit = new AuditService(fake as never, authorization);
    const moderator = principalFor(["VERIFICATION_MODERATOR"], { id: "mod-abia" });
    const timeline = await audit.timelineForRecord(moderator, "CONTRACT", "contract-1");
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.entries[0].ipAddress).toBeNull();

    const researcher = principalFor(["RESEARCH_ANALYST"], { id: "user-1" });
    await expect(audit.timelineForRecord(researcher, "CONTRACT", "contract-1")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("returns a public timeline without actor names, IP addresses or pending submissions", async () => {
    const { fake, db } = buildFake();
    (db.corrections as Row[]).push({
      id: "correction-applied",
      reference: "RW-COR-20261218-DONE01",
      recordType: "CONTRACT" as never,
      recordId: "contract-1",
      recordLabel: "Aba North Road Contract",
      fieldName: "awardValue",
      existingValue: "500000000.00",
      suggestedValue: "480000000.00",
      explanation: "The published award letter shows the lower figure.",
      status: "APPROVED_AND_PUBLISHED",
      appliedAt: new Date("2026-12-17T08:00:00.000Z"),
      submitterId: "user-1",
      contactEmail: "hidden@example.ng",
      attachments: [],
    });
    const authorization = new AuthorizationService();
    const audit = new AuditService(fake as never, authorization);
    const timeline = await audit.publicTimelineForRecord("CONTRACT", "aba-north-road-contract");
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.entries[0].previousValue).toBe("500000000.00");
    expect(timeline.entries[0].newValue).toBe("480000000.00");
    const serialised = JSON.stringify(timeline);
    expect(serialised).not.toContain("hidden@example.ng");
    expect(serialised).not.toContain("203.0.113");
    expect(serialised).not.toContain("Test User");
  });

  it("exposes no edit or delete path for audit rows and locks the history tables in the migration", () => {
    const auditPrototype = AuditService.prototype as unknown as Record<string, unknown>;
    expect(typeof auditPrototype.record).toBe("function");
    expect(typeof auditPrototype.listFor).toBe("function");
    expect(typeof auditPrototype.timelineForRecord).toBe("function");
    for (const forbidden of ["update", "delete", "remove", "edit", "patch"]) {
      expect(auditPrototype[forbidden]).toBeUndefined();
    }

    const migrationPath = path.join(
      __dirname,
      "..",
      "..",
      "prisma",
      "migrations",
      "20261219000000_admin_moderation_audit",
      "migration.sql",
    );
    const migration = fs.readFileSync(migrationPath, "utf8");
    for (const table of ["moderation_actions", "verifications", "transformation_history"]) {
      expect(migration).toContain(`BEFORE UPDATE OR DELETE ON "${table}"`);
      expect(migration).toContain(`BEFORE TRUNCATE ON "${table}"`);
    }
    const identityMigration = fs.readFileSync(
      path.join(__dirname, "..", "..", "prisma", "migrations", "20261215120000_identity_permissions_audit", "migration.sql"),
      "utf8",
    );
    expect(identityMigration).toContain('BEFORE UPDATE OR DELETE ON "audit_logs"');

    const schema = fs.readFileSync(path.join(__dirname, "..", "..", "prisma", "schema.prisma"), "utf8");
    expect(schema).toContain('credentialEnvRef');
    expect(schema).toContain('@@map("categories")');
    expect(schema).toContain('@@map("verification_requests")');
    expect(schema).toContain('@@map("published_reports")');
  });
});
