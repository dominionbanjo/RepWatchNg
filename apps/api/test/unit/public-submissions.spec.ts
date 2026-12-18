import {
  REFERENCE_PATTERN,
  assessSpam,
  correctableField,
  createCorrectionSchema,
  createPublicReportSchema,
  makeSubmissionReference,
  moderationDecisionSchema,
  textSimilarity,
  validateEvidenceFile,
  validateEvidenceFileList,
} from "@repwatch/shared";
import { AuditService } from "../../src/modules/identity/audit.service";
import { AuthorizationService } from "../../src/modules/identity/authorization.service";
import type { AuthPrincipal } from "../../src/modules/identity/identity.types";
import {
  MagicByteEvidenceScanner,
  MemoryEvidenceStorage,
} from "../../src/modules/public-submissions/evidence-storage";
import {
  parseSuggestedValue,
  serialiseRecordValue,
  sniffEvidenceKind,
} from "../../src/modules/public-submissions/public-submissions-shaping";
import {
  PublicSubmissionsService,
  type UploadedFileLike,
} from "../../src/modules/public-submissions/public-submissions.service";

const MB = 1024 * 1024;

describe("public submission schemas", () => {
  const validReport = {
    projectName: "Example road rehabilitation",
    stateId: "state-lagos",
    lgaId: "lga-ikeja",
    observationKind: "CONSTRUCTION_ONGOING",
    description: "Graders and workers were on site along the northern section this morning.",
    consent: true,
  };

  it("accepts a valid guest report and rejects missing consent or short descriptions", () => {
    expect(createPublicReportSchema.safeParse(validReport).success).toBe(true);
    const multipart = createPublicReportSchema.safeParse({ ...validReport, consent: "true" });
    expect(multipart.success).toBe(true);
    if (multipart.success) expect(multipart.data.consent).toBe(true);
    expect(createPublicReportSchema.safeParse({ ...validReport, consent: false }).success).toBe(false);
    expect(createPublicReportSchema.safeParse({ ...validReport, description: "too short" }).success).toBe(false);
    expect(createPublicReportSchema.safeParse({ ...validReport, contactEmail: "not-an-email" }).success).toBe(false);
    expect(createPublicReportSchema.safeParse({ ...validReport, unknownField: "x" }).success).toBe(false);
  });

  it("accepts a valid correction body with no client supplied existing value", () => {
    const parsed = createCorrectionSchema.safeParse({
      recordType: "CONTRACT",
      recordReference: "example-contract",
      fieldName: "awardValue",
      suggestedCorrection: "700000000",
      explanation: "The published award letter shows a different figure from the page.",
      supportingSourceUrl: "https://example.gov.ng/award-letter.pdf",
      consent: true,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).not.toHaveProperty("existingValue");
  });

  it("requires reasons for reject and more-info decisions", () => {
    expect(moderationDecisionSchema.safeParse({ action: "REJECT" }).success).toBe(false);
    expect(moderationDecisionSchema.safeParse({ action: "REJECT", reason: "short" }).success).toBe(false);
    expect(moderationDecisionSchema.safeParse({ action: "REJECT", reason: "The source document contradicts the claim." }).success).toBe(true);
    expect(moderationDecisionSchema.safeParse({ action: "REQUEST_MORE_INFO" }).success).toBe(false);
    expect(moderationDecisionSchema.safeParse({ action: "MARK_DUPLICATE" }).success).toBe(false);
    expect(moderationDecisionSchema.safeParse({ action: "APPROVE" }).success).toBe(true);
  });
});

describe("evidence upload rules", () => {
  it("accepts images, video and pdf inside the blueprint limits", () => {
    expect(validateEvidenceFile({ name: "a.jpg", mimeType: "image/jpeg", sizeBytes: 10 * MB })).toEqual({ ok: true, kind: "PHOTO" });
    expect(validateEvidenceFile({ name: "a.mp4", mimeType: "video/mp4", sizeBytes: 50 * MB })).toEqual({ ok: true, kind: "VIDEO" });
    expect(validateEvidenceFile({ name: "a.pdf", mimeType: "application/pdf", sizeBytes: 25 * MB })).toEqual({ ok: true, kind: "DOCUMENT" });
  });

  it("rejects oversized and unsupported files", () => {
    expect(validateEvidenceFile({ name: "a.jpg", mimeType: "image/jpeg", sizeBytes: 10 * MB + 1 }).ok).toBe(false);
    expect(validateEvidenceFile({ name: "a.mp4", mimeType: "video/mp4", sizeBytes: 50 * MB + 1 }).ok).toBe(false);
    expect(validateEvidenceFile({ name: "a.pdf", mimeType: "application/pdf", sizeBytes: 25 * MB + 1 }).ok).toBe(false);
    expect(validateEvidenceFile({ name: "a.exe", mimeType: "application/x-msdownload", sizeBytes: 100 }).ok).toBe(false);
    expect(validateEvidenceFile({ name: "a.gif", mimeType: "image/gif", sizeBytes: 100 }).ok).toBe(false);
  });

  it("caps a submission at ten files", () => {
    const eleven = Array.from({ length: 11 }, (_, index) => ({
      name: `f${index}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 10,
    }));
    expect(validateEvidenceFileList(eleven).ok).toBe(false);
    expect(validateEvidenceFileList(eleven.slice(0, 10)).ok).toBe(true);
  });

  it("sniffs magic bytes so a renamed file cannot pass as a photo", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pdf = Buffer.from("%PDF-1.7");
    expect(sniffEvidenceKind("image/png", png)).toBe("CLEAN");
    expect(sniffEvidenceKind("image/png", pdf)).toBe("FLAGGED");
    expect(sniffEvidenceKind("application/pdf", pdf)).toBe("CLEAN");
    expect(sniffEvidenceKind("application/pdf", png)).toBe("FLAGGED");
  });
});

describe("references, duplicates and spam signals", () => {
  it("builds references in the tracked format", () => {
    const reference = makeSubmissionReference("REP", new Date("2026-12-18T10:00:00.000Z"), "ab12cd");
    expect(reference).toBe("RW-REP-20261218-AB12CD");
    expect(REFERENCE_PATTERN.test(reference)).toBe(true);
    expect(REFERENCE_PATTERN.test(makeSubmissionReference("COR", new Date(), "XYZ999"))).toBe(true);
  });

  it("scores near-identical descriptions as duplicates and unrelated text as different", () => {
    const a = "Graders and workers were on site along the northern section this morning";
    const b = "Graders and workers were on site along the northern section this morning";
    const c = "The bridge pillars show fresh concrete and scaffolding near the river bank";
    expect(textSimilarity(a, b)).toBe(1);
    expect(textSimilarity(a, c)).toBeLessThan(0.75);
  });

  it("flags honeypot fills and link stuffing without flagging plain reports", () => {
    expect(assessSpam({ honeypot: "http://spam.example", description: "a perfectly normal observation about road works today" }).flagged).toBe(true);
    expect(
      assessSpam({ description: "see https://a.example and https://b.example and www.c.example and https://d.example now" }).flagged,
    ).toBe(true);
    expect(assessSpam({ description: "workers were resurfacing the road near the market junction today" }).flagged).toBe(false);
  });
});

describe("correction value parsing", () => {
  const award = correctableField("CONTRACT", "awardValue")!;
  const awardDate = correctableField("CONTRACT", "awardDate")!;
  const status = correctableField("PROJECT", "status")!;
  const year = correctableField("PROJECT", "budgetYear")!;

  it("parses money into a two-decimal string and rejects words", () => {
    expect(parseSuggestedValue(award, "700,000,000")).toBe("700000000.00");
    expect(parseSuggestedValue(award, "NGN 12.5")).toBe("12.50");
    expect(() => parseSuggestedValue(award, "seven hundred million")).toThrow();
    expect(() => parseSuggestedValue(award, "-5")).toThrow();
  });

  it("validates dates, integers and project statuses", () => {
    expect(parseSuggestedValue(awardDate, "2026-02-01")).toBe("2026-02-01");
    expect(() => parseSuggestedValue(awardDate, "2026-02-30")).toThrow();
    expect(parseSuggestedValue(year, "2027")).toBe(2027);
    expect(() => parseSuggestedValue(year, "next year")).toThrow();
    expect(parseSuggestedValue(status, "ongoing")).toBe("ONGOING");
    expect(() => parseSuggestedValue(status, "nearly done")).toThrow();
  });

  it("serialises published decimal values with two decimals", () => {
    expect(serialiseRecordValue(award, "500000000")).toBe("500000000.00");
    expect(serialiseRecordValue(award, null)).toBeNull();
    expect(serialiseRecordValue(status, "ONGOING")).toBe("ONGOING");
  });
});

// ---------------------------------------------------------------------------
// In-memory Prisma fake covering the query shapes the service uses.
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

function matchesWhere(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [key, condition] of Object.entries(where)) {
    if (key === "OR") {
      if (!Array.isArray(condition) || !condition.some((clause) => matchesWhere(row, clause))) return false;
      continue;
    }
    if (condition !== null && typeof condition === "object" && !(condition instanceof Date)) {
      if ("gte" in condition && !(row[key] >= condition.gte)) return false;
      if ("in" in condition && !condition.in.includes(row[key])) return false;
      if ("not" in condition) {
        if (condition.not === null && row[key] === null) return false;
        if (row[key] === condition.not) return false;
      }
      continue;
    }
    if (row[key] !== condition) return false;
  }
  return true;
}

class FakePrisma {
  states: Row[] = [
    { id: "state-lagos", name: "Lagos", slug: "lagos", code: "NG001" },
    { id: "state-abuja", name: "FCT Abuja", slug: "fct-abuja", code: "NG015" },
  ];
  lgas: Row[] = [
    { id: "lga-ikeja", stateId: "state-lagos", name: "Ikeja", slug: "ikeja", sourceCode: "NG001001" },
    { id: "lga-amac", stateId: "state-abuja", name: "Abuja Municipal", slug: "abuja-municipal", sourceCode: "NG015001" },
  ];
  projects: Row[] = [
    {
      id: "project-1", slug: "example-road", title: "Example Road Rehabilitation",
      description: "Northern section works", category: "Roads", status: "ONGOING",
      budgetYear: 2026, stateId: "state-lagos", lgaId: "lga-ikeja", tier: "STATE",
      verificationStatus: "OFFICIALLY_PUBLISHED", primarySourceRecordId: "source-1",
    },
  ];
  contracts: Row[] = [
    {
      id: "contract-1", slug: "example-road-contract", ocid: "OCID-1", title: "Example Road Contract",
      awardValue: "500000000", status: "AWARDED", awardDate: new Date("2026-01-15T00:00:00.000Z"),
      method: "Open bidding", category: "Works", stateId: "state-lagos", lgaId: "lga-ikeja",
      verificationStatus: "OFFICIALLY_PUBLISHED", primarySourceRecordId: "source-1",
    },
  ];
  budgetLines: Row[] = [];
  officials: Row[] = [
    {
      id: "official-1", slug: "example-official", fullName: "Example Official",
      verificationStatus: "OFFICIALLY_PUBLISHED", primarySourceRecordId: "source-1",
    },
  ];
  users: Row[] = [
    { id: "mod-1", name: "Moderator One" },
    { id: "mod-2", name: "Moderator Two" },
  ];
  publicReports: Row[] = [];
  corrections: Row[] = [];
  reportAttachments: Row[] = [];
  correctionAttachments: Row[] = [];
  moderationActions: Row[] = [];
  evidenceRows: Row[] = [];
  verifications: Row[] = [];
  auditLogs: Row[] = [];
  private counter = 0;

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  private pick(row: Row, select: Row | undefined): Row {
    if (!select) return row;
    const out: Row = {};
    for (const [key, rule] of Object.entries(select)) {
      if (key === "_count") {
        const table = (rule as Row).select?.attachments ? this.reportAttachments : this.correctionAttachments;
        const fk = (rule as Row).select?.attachments && "projectName" in row ? "publicReportId" : "correctionId";
        out._count = { attachments: table.filter((entry) => entry[fk] === row.id).length };
        continue;
      }
      if (rule === true) out[key] = row[key];
      if (rule !== null && typeof rule === "object" && "select" in (rule as Row)) {
        const tables: Record<string, Row[]> = { state: this.states, lga: this.lgas, project: this.projects };
        const table = tables[key];
        const related = table?.find((entry) => entry.id === row[`${key}Id`]) ?? null;
        out[key] = related ? this.pick(related, (rule as Row).select as Row) : null;
      }
    }
    return out;
  }

  private withIncludes(table: Row[], row: Row, include: Row | undefined): Row {
    if (!include) return row;
    const out: Row = { ...row };
    const byId = (rows: Row[], id: unknown) => rows.find((entry) => entry.id === id) ?? null;
    const sub = (related: Row | null, rule: Row) => {
      if (!related) return null;
      const sel = (rule as Row)?.select as Row | undefined;
      return sel ? this.pick(related, sel) : related;
    };
    if (include.state) out.state = sub(byId(this.states, row.stateId), include.state);
    if (include.lga) out.lga = sub(byId(this.lgas, row.lgaId), include.lga);
    if (include.project) out.project = sub(byId(this.projects, row.projectId), include.project);
    if (include.attachments) {
      const fk = "projectName" in row ? "publicReportId" : "correctionId";
      const source = fk === "publicReportId" ? this.reportAttachments : this.correctionAttachments;
      out.attachments = source
        .filter((entry) => entry[fk] === row.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    }
    if (include.moderationActions) {
      let actions = this.moderationActions.filter((entry) => entry.subjectId === row.id);
      actions = [...actions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const rule = include.moderationActions as Row;
      out.moderationActions = actions.map((action) => {
        if (rule.include) {
          return {
            ...action,
            actor: action.actorId ? { name: byId(this.users, action.actorId)?.name ?? null } : null,
            assignee: action.assigneeId ? { name: byId(this.users, action.assigneeId)?.name ?? null } : null,
          };
        }
        if (rule.select) return this.pick(action, rule.select);
        return action;
      });
    }
    if (include.verificationRows) {
      out.verificationRows = this.verifications.filter((entry) => entry.correctionId === row.id);
    }
    if (include.duplicateOf) {
      const source = "projectName" in row ? this.publicReports : this.corrections;
      out.duplicateOf = sub(byId(source, row.duplicateOfId), include.duplicateOf);
    }
    if (include.duplicateCandidateOf) {
      out.duplicateCandidateOf = sub(byId(this.publicReports, row.duplicateCandidateOfId), include.duplicateCandidateOf);
    }
    void table;
    return out;
  }

  private makeModel(rows: Row[], prefix: string, fkForCount?: string) {
    void fkForCount;
    const self = this;
    return {
      findUnique: async (args: Row) => {
        const row = rows.find((entry) =>
          args.where.id ? entry.id === args.where.id : entry.reference === args.where.reference,
        );
        if (!row) return null;
        const withInc = self.withIncludes(rows, row, args.include);
        return args.select ? self.pick(withInc, args.select) : withInc;
      },
      findFirst: async (args: Row) => {
        const row = rows.find((entry) => matchesWhere(entry, args.where)) ?? null;
        if (!row) return null;
        return args.select ? self.pick(row, args.select) : row;
      },
      findMany: async (args: Row = {}) => {
        let found = rows.filter((entry) => matchesWhere(entry, args.where));
        if (args.orderBy?.createdAt === "desc") found = [...found].reverse();
        if (args.orderBy?.createdAt === "asc") found = [...found].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        if (args.take) found = found.slice(0, args.take);
        return found.map((row) => {
          const withInc = self.withIncludes(rows, row, args.include);
          return args.select ? self.pick(withInc, args.select) : withInc;
        });
      },
      count: async (args: Row = {}) => rows.filter((entry) => matchesWhere(entry, args.where)).length,
      create: async (args: Row) => {
        const now = new Date();
        const row: Row = {
          id: self.nextId(prefix),
          createdAt: now,
          updatedAt: now,
          status: "PENDING_REVIEW",
          spamFlagged: false,
          escalated: false,
          moderationReason: null,
          duplicateOfId: null,
          duplicateCandidateOfId: null,
          publishedAt: null,
          appliedAt: null,
          appliedById: null,
          ...args.data,
        };
        rows.push(row);
        return row;
      },
      update: async (args: Row) => {
        const row = rows.find((entry) => entry.id === args.where.id);
        if (!row) throw new Error(`fake update: ${prefix} ${args.where.id} not found`);
        for (const [key, value] of Object.entries(args.data)) {
          if (value !== undefined) row[key] = value;
        }
        row.updatedAt = new Date();
        return row;
      },
    };
  }

  state = { findFirst: async (args: Row) => this.states.find((s) => matchesWhere(s, args.where)) ?? null };
  lga = { findFirst: async (args: Row) => this.lgas.find((l) => matchesWhere(l, args.where)) ?? null };
  user = {
    findUnique: async (args: Row) => {
      const row = this.users.find((u) => u.id === args.where.id) ?? null;
      return row && args.select ? this.pick({ ...row }, args.select) : row;
    },
  };
  project = this.makeModel(this.projects, "project");
  contract = this.makeModel(this.contracts, "contract");
  budgetLine = this.makeModel(this.budgetLines, "budgetline");
  official = this.makeModel(this.officials, "official");
  publicReport = this.makeModel(this.publicReports, "report");
  correction = this.makeModel(this.corrections, "correction");
  reportAttachment = this.makeModel(this.reportAttachments, "rfile");
  correctionAttachment = this.makeModel(this.correctionAttachments, "cfile");
  moderationAction = this.makeModel(this.moderationActions, "modaction");
  projectEvidence = this.makeModel(this.evidenceRows, "evidence");
  verification = this.makeModel(this.verifications, "verification");
  auditLog = {
    create: async (args: Row) => {
      const row = { id: this.nextId("audit"), createdAt: new Date(), ...args.data };
      this.auditLogs.push(row);
      return row;
    },
  };

  async $transaction<T>(fn: (tx: FakePrisma) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

function principal(overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    kind: "user",
    id: "mod-1",
    email: "mod@example.org",
    name: "Moderator One",
    roleKeys: ["VERIFICATION_MODERATOR"],
    permissionGrants: [
      { key: "moderation:review", requiresScope: false },
      { key: "moderation:approve", requiresScope: false },
    ],
    scopes: [],
    sessionId: "session-1",
    mfaVerified: true,
    ...overrides,
  };
}

const visitor: AuthPrincipal = {
  kind: "visitor",
  id: null,
  email: null,
  name: "Public Visitor",
  roleKeys: ["PUBLIC_VISITOR"],
  permissionGrants: [{ key: "submissions:create", requiresScope: false }],
  scopes: [],
  sessionId: null,
  mfaVerified: false,
};

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF_BYTES = Buffer.from("%PDF-1.7 fake document bytes");

function pngFile(name = "site-photo.png"): UploadedFileLike {
  return { originalname: name, mimetype: "image/png", size: PNG_BYTES.length, buffer: PNG_BYTES };
}

function setup() {
  const prisma = new FakePrisma();
  const authorization = new AuthorizationService();
  const audit = new AuditService(prisma as never, authorization);
  const storage = new MemoryEvidenceStorage();
  const service = new PublicSubmissionsService(
    prisma as never,
    audit,
    authorization,
    storage,
    new MagicByteEvidenceScanner(),
  );
  return { prisma, service, storage };
}

const reportBody = {
  projectName: "Example Road Rehabilitation",
  projectSlug: "example-road",
  stateId: "state-lagos",
  lgaId: "lga-ikeja",
  observationKind: "CONSTRUCTION_ONGOING" as const,
  description: "Graders and workers were on site along the northern section this morning.",
  contactEmail: "citizen@example.org",
  consent: true as const,
};

describe("guest citizen reports", () => {
  it("saves a report as pending with a reference, stores validated evidence privately, and publishes nothing", async () => {
    const { prisma, service, storage } = setup();
    const result = await service.submitReport(reportBody, [pngFile()], { ipAddress: "203.0.113.10" }, visitor);

    expect(REFERENCE_PATTERN.test(result.reference)).toBe(true);
    expect(result.status).toBe("PENDING_REVIEW");
    expect(result.statusUrl).toBe(`/submission/${result.reference}`);
    expect(result.attachmentCount).toBe(1);
    expect(prisma.reportAttachments).toHaveLength(1);
    expect(prisma.reportAttachments[0].scanStatus).toBe("CLEAN");
    expect(storage.objects.size).toBe(1);
    expect(prisma.evidenceRows).toHaveLength(0);

    const status = await service.getStatusByReference(result.reference);
    expect(status.kind).toBe("REPORT");
    expect(status.status).toBe("PENDING_REVIEW");
    expect(JSON.stringify(status)).not.toContain("citizen@example.org");
    expect(JSON.stringify(status)).not.toContain("203.0.113.10");
    expect(JSON.stringify(status)).not.toContain(prisma.reportAttachments[0].fileKey);
    if (status.kind === "REPORT") {
      expect(status.report?.project?.slug).toBe("example-road");
      expect(status.attachments[0].fileName).toBe("site-photo.png");
    }
  });

  it("flags a near-identical repeat report inside seven days as a duplicate candidate", async () => {
    const { service } = setup();
    const first = await service.submitReport(reportBody, [], { ipAddress: "203.0.113.11" }, visitor);
    const second = await service.submitReport(
      { ...reportBody, description: reportBody.description },
      [],
      { ipAddress: "203.0.113.12" },
      visitor,
    );
    expect(first.duplicateCandidate).toBe(false);
    expect(second.duplicateCandidate).toBe(true);
    const status = await service.getStatusByReference(second.reference);
    if (status.kind === "REPORT") expect(status.duplicateCandidateOfReference).toBe(first.reference);
  });

  it("publishes only the clean evidence to the project after moderator approval", async () => {
    const { prisma, service } = setup();
    const submitted = await service.submitReport(
      reportBody,
      [
        pngFile("clean.png"),
        { originalname: "renamed.png", mimetype: "image/png", size: PDF_BYTES.length, buffer: PDF_BYTES },
      ],
      { ipAddress: "203.0.113.13" },
      visitor,
    );

    const decided = await service.decide(
      principal(),
      submitted.reference,
      { action: "APPROVE" },
      { ipAddress: "198.51.100.5" },
    );
    expect(decided.status).toBe("APPROVED_AND_PUBLISHED");
    if (decided.kind === "REPORT") {
      expect(decided.publishedEvidenceCount).toBe(1);
      expect(decided.flaggedAttachmentCount).toBe(1);
    }
    expect(prisma.evidenceRows).toHaveLength(1);
    expect(prisma.evidenceRows[0].verificationStatus).toBe("COMMUNITY_REPORTED");
    expect(prisma.evidenceRows[0].projectId).toBe("project-1");
    const status = await service.getStatusByReference(submitted.reference);
    expect(status.status).toBe("APPROVED_AND_PUBLISHED");
    expect(status.history.map((h) => h.action)).toContain("APPROVE");
  });

  it("keeps rejection reasons on file and visible on the status page", async () => {
    const { service } = setup();
    const submitted = await service.submitReport(reportBody, [], { ipAddress: "203.0.113.14" }, visitor);
    await service.decide(
      principal(),
      submitted.reference,
      { action: "REJECT", reason: "The described section does not match any published project location." },
      {},
    );
    const status = await service.getStatusByReference(submitted.reference);
    expect(status.status).toBe("REJECTED");
    expect(status.moderationReason).toContain("does not match");
  });

  it("lets the submitter add evidence after a more-information request, under the same reference", async () => {
    const { prisma, service } = setup();
    const submitted = await service.submitReport(reportBody, [], { ipAddress: "203.0.113.15" }, visitor);
    await service.decide(
      principal(),
      submitted.reference,
      { action: "REQUEST_MORE_INFO", reason: "Please add a dated photo showing the workers on the northern section." },
      {},
    );
    let status = await service.getStatusByReference(submitted.reference);
    expect(status.status).toBe("MORE_INFO_REQUESTED");
    expect(status.canAddEvidence).toBe(true);
    expect(status.moderationReason).toContain("dated photo");

    await expect(service.addEvidence(submitted.reference, [], {}, visitor)).rejects.toThrow(/at least one file/);

    const added = await service.addEvidence(
      submitted.reference,
      [{ originalname: "evidence.pdf", mimetype: "application/pdf", size: PDF_BYTES.length, buffer: PDF_BYTES }],
      { ipAddress: "203.0.113.15" },
      visitor,
    );
    expect(added.status).toBe("PENDING_REVIEW");
    status = await service.getStatusByReference(submitted.reference);
    expect(status.status).toBe("PENDING_REVIEW");
    expect(status.attachments).toHaveLength(1);
    expect(status.history.map((h) => h.action)).toContain("SUBMIT_MORE_EVIDENCE");
    expect(prisma.evidenceRows).toHaveLength(0);

    await expect(
      service.addEvidence(submitted.reference, [pngFile()], { ipAddress: "203.0.113.16" }, visitor),
    ).rejects.toThrow(/MORE_INFO_REQUESTED/);
  });

  it("marks confirmed duplicates against the surviving submission and preserves the original", async () => {
    const { service } = setup();
    const first = await service.submitReport(reportBody, [], { ipAddress: "203.0.113.17" }, visitor);
    const second = await service.submitReport(reportBody, [], { ipAddress: "203.0.113.18" }, visitor);
    await service.decide(
      principal(),
      second.reference,
      { action: "MARK_DUPLICATE", duplicateOfReference: first.reference, reason: "Same observation already queued." },
      {},
    );
    const status = await service.getStatusByReference(second.reference);
    expect(status.status).toBe("MARKED_DUPLICATE");
    expect(status.duplicateOfReference).toBe(first.reference);
  });

  it("throttles repeat submissions from one IP hash", async () => {
    const { service } = setup();
    for (let index = 0; index < 5; index += 1) {
      await service.submitReport(
        { ...reportBody, description: `Distinct observation ${index} about works near the market junction today.` },
        [],
        { ipAddress: "203.0.113.99" },
        visitor,
      );
    }
    await expect(
      service.submitReport(
        { ...reportBody, description: "One more distinct observation about works near the school junction today." },
        [],
        { ipAddress: "203.0.113.99" },
        visitor,
      ),
    ).rejects.toThrow(/Too many submissions/);
  });
});

describe("public correction requests", () => {
  const correctionBody = {
    recordType: "CONTRACT" as const,
    recordReference: "example-road-contract",
    fieldName: "awardValue",
    suggestedCorrection: "700000000",
    explanation: "The award letter published by the bureau shows a higher figure than this page.",
    supportingSourceUrl: "https://example.gov.ng/award-letter.pdf",
    contactEmail: "checker@example.org",
    consent: true as const,
  };

  it("looks up the published contract values for the form", async () => {
    const { service } = setup();
    const lookup = await service.lookupCorrection("CONTRACT", "example-road-contract");
    expect(lookup.recordLabel).toBe("Example Road Contract");
    const award = lookup.fields.find((field) => field.fieldName === "awardValue");
    expect(award?.existingValue).toBe("500000000.00");
  });

  it("snapshots the published award value and changes nothing until approval", async () => {
    const { prisma, service } = setup();
    const submitted = await service.submitCorrection(
      correctionBody,
      [{ originalname: "award-letter.pdf", mimetype: "application/pdf", size: PDF_BYTES.length, buffer: PDF_BYTES }],
      { ipAddress: "203.0.113.20" },
      visitor,
    );
    expect(REFERENCE_PATTERN.test(submitted.reference)).toBe(true);
    expect(submitted.existingValue).toBe("500000000.00");
    expect(submitted.suggestedValue).toBe("700000000.00");
    expect(prisma.contracts[0].awardValue).toBe("500000000");
    expect(prisma.correctionAttachments).toHaveLength(1);

    const status = await service.getStatusByReference(submitted.reference);
    expect(status.kind).toBe("CORRECTION");
    if (status.kind === "CORRECTION") {
      expect(status.correction?.existingValue).toBe("500000000.00");
      expect(status.appliedChange).toBeNull();
    }
    expect(JSON.stringify(status)).not.toContain("checker@example.org");
  });

  it("approving a contract amount correction keeps the published source value in history", async () => {
    const { prisma, service } = setup();
    const submitted = await service.submitCorrection(correctionBody, [], { ipAddress: "203.0.113.21" }, visitor);

    const decided = await service.decide(principal(), submitted.reference, { action: "APPROVE" }, {});
    expect(decided.status).toBe("APPROVED_AND_PUBLISHED");
    if (decided.kind === "CORRECTION" && decided.applied) {
      expect(decided.applied.previousValue).toBe("500000000.00");
      expect(decided.applied.preservedSubmittedValue).toBe("500000000.00");
      expect(decided.applied.newValue).toBe("700000000.00");
    }
    expect(prisma.contracts[0].awardValue).toBe("700000000.00");

    const status = await service.getStatusByReference(submitted.reference);
    if (status.kind === "CORRECTION") {
      expect(status.appliedChange?.previousValue).toBe("500000000.00");
      expect(status.appliedChange?.newValue).toBe("700000000.00");
    }
    expect(prisma.verifications).toHaveLength(1);
    expect(prisma.verifications[0].subjectType).toBe("CONTRACT");
    expect(prisma.verifications[0].correctionId).toBe(prisma.corrections[0].id);
    const audit = prisma.auditLogs.find((row) => row.action === "correction.approve");
    expect(audit?.previousValue.value).toBe("500000000.00");
    expect(audit?.previousValue.submittedExistingValue).toBe("500000000.00");
    expect(audit?.newValue.value).toBe("700000000.00");
  });

  it("keeps the rejection reason on file and leaves the record unchanged", async () => {
    const { prisma, service } = setup();
    const submitted = await service.submitCorrection(correctionBody, [], { ipAddress: "203.0.113.22" }, visitor);
    await service.decide(
      principal(),
      submitted.reference,
      { action: "REJECT", reason: "The linked award letter is for a different contract reference." },
      {},
    );
    const status = await service.getStatusByReference(submitted.reference);
    expect(status.status).toBe("REJECTED");
    expect(status.moderationReason).toContain("different contract");
    expect(prisma.contracts[0].awardValue).toBe("500000000");
    expect(prisma.corrections[0].moderationReason).toContain("different contract");
  });

  it("refuses uncorrectable fields, unknown records and no-op corrections", async () => {
    const { service } = setup();
    await expect(
      service.submitCorrection({ ...correctionBody, fieldName: "slug" }, [], {}, visitor),
    ).rejects.toThrow(/cannot be corrected/);
    await expect(
      service.submitCorrection({ ...correctionBody, recordReference: "no-such-contract" }, [], {}, visitor),
    ).rejects.toThrow(/could not be found/);
    await expect(
      service.submitCorrection({ ...correctionBody, suggestedCorrection: "500000000" }, [], {}, visitor),
    ).rejects.toThrow(/same as the published value/);
  });

  it("denies self-approval for a signed-in submitter", async () => {
    const { service } = setup();
    const author = principal();
    const submitted = await service.submitCorrection(correctionBody, [], { ipAddress: "203.0.113.23" }, author);
    await expect(service.decide(author, submitted.reference, { action: "APPROVE" }, {})).rejects.toThrow(
      /cannot approve your own submission/,
    );
  });

  it("shows the queue to a national moderator and hides out-of-scope items from a regional one", async () => {
    const { service } = setup();
    await service.submitReport(reportBody, [], { ipAddress: "203.0.113.24" }, visitor);
    await service.submitCorrection(correctionBody, [], { ipAddress: "203.0.113.25" }, visitor);

    const national = await service.listQueue(principal(), {});
    expect(national.data).toHaveLength(2);

    const regional = principal({
      id: "mod-regional",
      roleKeys: ["REGIONAL_MODERATOR"],
      permissionGrants: [
        { key: "moderation:review", requiresScope: true },
        { key: "moderation:approve", requiresScope: true },
      ],
      scopes: [{ type: "STATE", stateId: "state-abuja" } as never],
    });
    const scoped = await service.listQueue(regional, {});
    expect(scoped.data).toHaveLength(0);
  });
});
