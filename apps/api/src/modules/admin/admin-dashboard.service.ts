import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { QUEUE_TAB_LABELS, QUEUE_TABS, type QueueTab } from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuthorizationService } from "../identity/authorization.service";
import type { AuthPrincipal } from "../identity/identity.types";

/**
 * Moderator dashboard (blueprint Section 6.3, Stage 10).
 *
 * This service only aggregates and scopes work that already exists:
 * citizen reports and corrections (Stage 9 endpoints stay the decision
 * path), import review items (Stage 4 endpoints stay the decision
 * path) and audit-backed moderation activity. A regional moderator
 * only ever receives queue items inside their geographic scope, the
 * same rule the Stage 9 queue and the Stage 4 review approval apply.
 * Counts are computed after that scoping, never before it.
 */

type Row = Record<string, any>;

const ACTIONABLE_SUBMISSION_STATUSES = ["PENDING_REVIEW", "IN_REVIEW", "MORE_INFO_REQUESTED"];

@Injectable()
export class AdminDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
  ) {}

  private assertDashboardAccess(actor: AuthPrincipal): void {
    if (
      !this.authorization.hasAnyPermission(actor, [
        "moderation:review",
        "moderation:approve",
        "imports:manage",
        "sources:view_health",
        "records:manage_data",
        "records:manage_platform",
      ])
    ) {
      throw new ForbiddenException("this role may not view the moderator dashboard");
    }
  }

  private reportResource(report: Row) {
    return { stateId: report.stateId, lgaId: report.lgaId, tier: null };
  }

  /** Minimal footprint resolver for a correction target record. */
  private async correctionResource(correction: Row) {
    const type = correction.recordType;
    const id = correction.recordId;
    try {
      if (type === "CONTRACT") {
        const row = await this.prisma.contract.findUnique({ where: { id }, select: { stateId: true, lgaId: true } });
        return row ? { stateId: row.stateId, lgaId: row.lgaId, tier: null } : { stateId: null, lgaId: null, tier: null };
      }
      if (type === "PROJECT") {
        const row = await this.prisma.project.findUnique({ where: { id }, select: { stateId: true, lgaId: true, tier: true } });
        return row ? { stateId: row.stateId, lgaId: row.lgaId, tier: row.tier } : { stateId: null, lgaId: null, tier: null };
      }
      if (type === "BUDGET_LINE") {
        const row = await this.prisma.budgetLine.findUnique({ where: { id }, select: { stateId: true, lgaId: true } });
        return row ? { stateId: row.stateId, lgaId: row.lgaId, tier: null } : { stateId: null, lgaId: null, tier: null };
      }
      if (type === "OFFICIAL") {
        // An official correction follows the footprint of the person's
        // most recent tenure office, so a regional moderator scoped to
        // that state can work it and nobody outside the scope can.
        const tenures = await this.prisma.officeTenure.findMany({
          where: { officialId: id },
          orderBy: { startDate: "desc" },
          take: 5,
          select: { officeId: true, startDate: true },
        });
        const officeIds = tenures.map((tenure) => tenure.officeId);
        if (officeIds.length === 0) return { stateId: null, lgaId: null, tier: null };
        const offices = await this.prisma.office.findMany({
          where: { id: { in: officeIds } },
          select: { id: true, stateId: true, lgaId: true, tier: true },
        });
        const first = offices.find((office) => office.id === officeIds[0]) ?? offices[0];
        return first
          ? { stateId: first.stateId, lgaId: first.lgaId, tier: first.tier }
          : { stateId: null, lgaId: null, tier: null };
      }
      return { stateId: null, lgaId: null, tier: null };
    } catch {
      return { stateId: null, lgaId: null, tier: null };
    }
  }

  /**
   * Footprint for an import review item, mirroring ReviewService:
   * federal Stage 4 types stay federal, later records resolve their
   * published geo codes or slugs to seeded state and LGA rows.
   */
  private async importReviewResource(item: Row) {
    const entityType = item.entityType as string;
    if (entityType === "CONTRACT" || entityType === "BUDGET_LINE" || entityType === "GENERIC") {
      return { tier: "FEDERAL", dataset: "federal-imports", stateId: null, lgaId: null };
    }
    const payload = (item.importRow?.normalisedPayload ?? {}) as Row;
    const record = (payload.record ?? {}) as Row;
    const connectorKey = item.importJob?.connectorKey ?? null;
    const tier =
      entityType === "OFFICIAL"
        ? (record.officeTier ?? "LOCAL")
        : entityType === "LGA_PROFILE"
          ? "LOCAL"
          : record.tier ?? null;
    const geo = record as Row;
    const state = geo.stateCode || geo.stateSlug || geo.stateName
      ? await this.prisma.state.findFirst({
          where: {
            OR: [
              ...(geo.stateCode ? [{ code: geo.stateCode }] : []),
              ...(geo.stateSlug ? [{ slug: geo.stateSlug }] : []),
              ...(geo.stateName ? [{ name: geo.stateName }] : []),
            ],
          },
          select: { id: true },
        })
      : null;
    const lga = geo.lgaCode || geo.lgaSlug
      ? await this.prisma.lga.findFirst({
          where: {
            OR: [
              ...(geo.lgaCode ? [{ sourceCode: geo.lgaCode }] : []),
              ...(geo.lgaSlug && state ? [{ slug: geo.lgaSlug, stateId: state.id }] : []),
            ],
          },
          select: { id: true },
        })
      : null;
    return { tier, dataset: connectorKey, stateId: state?.id ?? null, lgaId: lga?.id ?? null };
  }

  private canSeeSubmission(actor: AuthPrincipal, resource: Row): boolean {
    // National staff with an unscoped review grant see everything a
    // state-scoped regional moderator correctly never sees.
    return this.authorization.canActOn(actor, "moderation:review", resource as never);
  }

  private canSeeImportItem(actor: AuthPrincipal, resource: Row): boolean {
    if (this.authorization.canActOn(actor, "moderation:approve", resource as never)) return true;
    return this.authorization.canActOn(actor, "moderation:review", resource as never);
  }

  // ------------------------------------------------------------ queue loading

  private async scopedReports(actor: AuthPrincipal): Promise<Row[]> {
    const reports = await this.prisma.publicReport.findMany({
      where: { status: { in: ACTIONABLE_SUBMISSION_STATUSES as never[] } },
      orderBy: { createdAt: "asc" },
      take: 500,
      include: {
        state: { select: { name: true } },
        lga: { select: { name: true } },
        attachments: { select: { scanStatus: true } },
      },
    });
    return reports.filter((report) => this.canSeeSubmission(actor, this.reportResource(report)));
  }

  private async scopedCorrections(actor: AuthPrincipal): Promise<Row[]> {
    const corrections = await this.prisma.correction.findMany({
      where: { status: { in: ACTIONABLE_SUBMISSION_STATUSES as never[] } },
      orderBy: { createdAt: "asc" },
      take: 500,
      include: { attachments: { select: { scanStatus: true } } },
    });
    const visible: Row[] = [];
    for (const correction of corrections) {
      const resource = await this.correctionResource(correction);
      if (this.canSeeSubmission(actor, resource)) visible.push(correction);
    }
    return visible;
  }

  private async scopedImportItems(actor: AuthPrincipal, statuses: string[] = ["PENDING"]): Promise<Row[]> {
    const items = await this.prisma.reviewQueueItem.findMany({
      where: { status: { in: statuses as never[] } },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: 500,
      include: {
        importRow: { select: { id: true, status: true, errors: true, normalisedPayload: true } },
        importJob: { select: { id: true, connectorKey: true, status: true } },
      },
    });
    const visible: Row[] = [];
    for (const item of items) {
      const resource = await this.importReviewResource(item);
      if (this.canSeeImportItem(actor, resource)) visible.push(item);
    }
    return visible;
  }

  private submissionQueueItem(kind: "REPORT" | "CORRECTION", row: Row, tab: QueueTab): Row {
    const attachments = row.attachments ?? [];
    return {
      tab,
      tabLabel: QUEUE_TAB_LABELS[tab],
      kind,
      reference: row.reference,
      status: row.status,
      title:
        kind === "REPORT"
          ? row.projectName
          : `${row.recordLabel ?? row.recordId} (${row.fieldName})`,
      detail:
        kind === "REPORT"
          ? row.observationKind
          : `${row.recordType} correction proposed`,
      state: row.state?.name ?? null,
      lga: row.lga?.name ?? null,
      spamFlagged: row.spamFlagged,
      escalated: row.escalated,
      duplicateCandidate: Boolean(row.duplicateCandidateOfId),
      attachmentCount: attachments.length,
      flaggedAttachmentCount: attachments.filter((file: Row) => file.scanStatus === "FLAGGED").length,
      selfSubmitted: row.submitterId ? undefined : undefined,
      createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,
      href: `/admin/moderation/${row.reference}`,
    };
  }

  private importQueueItem(row: Row): Row {
    return {
      tab: "IMPORT_REVIEWS" as QueueTab,
      tabLabel: QUEUE_TAB_LABELS.IMPORT_REVIEWS,
      kind: "IMPORT_REVIEW",
      id: row.id,
      status: row.status,
      title: row.entityType,
      detail: row.naturalKey ?? row.reason,
      reason: row.reason,
      priority: row.priority,
      connectorKey: row.importJob?.connectorKey ?? null,
      importJobId: row.importJobId,
      importStatus: row.importJob?.status ?? null,
      rowStatus: row.importRow?.status ?? null,
      errors: row.importRow?.errors ?? null,
      duplicateOf: row.duplicateOf ?? null,
      createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,
      href: `/admin/moderation/import/${row.id}`,
    };
  }

  /** Map a tab to its scoped items (before pagination). */
  async queueForTab(actor: AuthPrincipal, tab: QueueTab): Promise<Row[]> {
    this.assertDashboardAccess(actor);
    if (tab === "IMPORT_REVIEWS") {
      const items = await this.scopedImportItems(actor);
      return items.map((item) => this.importQueueItem(item));
    }
    if (tab === "EVIDENCE_UPLOADS") {
      const [reports, corrections] = await Promise.all([this.scopedReports(actor), this.scopedCorrections(actor)]);
      const items: Row[] = [];
      for (const report of reports) {
        if ((report.attachments ?? []).length > 0) items.push(this.submissionQueueItem("REPORT", report, tab));
      }
      for (const correction of corrections) {
        if ((correction.attachments ?? []).length > 0) items.push(this.submissionQueueItem("CORRECTION", correction, tab));
      }
      return items.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    }
    if (tab === "FLAGGED_CONTENT") {
      const [reports, corrections] = await Promise.all([this.scopedReports(actor), this.scopedCorrections(actor)]);
      const flagged = (kind: "REPORT" | "CORRECTION", row: Row) =>
        row.spamFlagged ||
        row.escalated ||
        Boolean(row.duplicateCandidateOfId) ||
        (row.attachments ?? []).some((file: Row) => file.scanStatus === "FLAGGED");
      const items: Row[] = [];
      for (const report of reports) if (flagged("REPORT", report)) items.push(this.submissionQueueItem("REPORT", report, tab));
      for (const correction of corrections) if (flagged("CORRECTION", correction)) items.push(this.submissionQueueItem("CORRECTION", correction, tab));
      return items.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    }
    if (tab === "PROJECT_REPORTS") {
      const reports = await this.scopedReports(actor);
      return reports.map((report) => this.submissionQueueItem("REPORT", report, tab));
    }
    const recordType =
      tab === "CONTRACT_CORRECTIONS"
        ? "CONTRACT"
        : tab === "BUDGET_CORRECTIONS"
          ? "BUDGET_LINE"
          : "OFFICIAL";
    const corrections = await this.scopedCorrections(actor);
    return corrections
      .filter((correction) => correction.recordType === recordType)
      .map((correction) => this.submissionQueueItem("CORRECTION", correction, tab));
  }

  async getQueue(actor: AuthPrincipal, tab: string, limit?: number, offset?: number) {
    if (!(QUEUE_TABS as readonly string[]).includes(tab)) {
      throw new ForbiddenException(`tab must be one of ${QUEUE_TABS.join(", ")}`);
    }
    const items = await this.queueForTab(actor, tab as QueueTab);
    const safeLimit = Math.min(Math.max(limit ?? 50, 1), 100);
    const safeOffset = Math.max(offset ?? 0, 0);
    return {
      tab,
      tabLabel: QUEUE_TAB_LABELS[tab as QueueTab],
      data: items.slice(safeOffset, safeOffset + safeLimit),
      meta: { limit: safeLimit, offset: safeOffset, total: items.length },
    };
  }

  // ---------------------------------------------------------------- dashboard

  async getDashboard(actor: AuthPrincipal) {
    this.assertDashboardAccess(actor);
    const [reports, corrections, importItems] = await Promise.all([
      this.scopedReports(actor),
      this.scopedCorrections(actor),
      this.scopedImportItems(actor),
    ]);

    // Failed imports are scoped too: for a regional moderator only
    // failed rows attached to review items inside their scope count,
    // and only those jobs appear. National staff see the full counts.
    const allImportItems = this.authorization.isScoped(actor)
      ? await this.scopedImportItems(actor, ["PENDING", "APPROVED", "REJECTED"])
      : null;
    const failedImportRows = this.authorization.isScoped(actor)
      ? (allImportItems ?? []).filter((item) => item.importRow?.status === "FAILED").length
      : await this.prisma.importRow.count({ where: { status: "FAILED" } }).catch(() => 0);
    const allFailedJobs = await this.prisma.importJob.findMany({
      where: { status: { in: ["FAILED", "PARTIAL"] } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, dataSourceId: true, status: true, createdAt: true },
    });
    const visibleJobIds = allImportItems ? new Set(allImportItems.map((item) => item.importJobId)) : null;
    const failedJobs = visibleJobIds ? allFailedJobs.filter((job) => visibleJobIds.has(job.id)) : allFailedJobs;
    const sources = await this.prisma.dataSource.findMany({
      select: { id: true, name: true, slug: true, isActive: true },
      take: 500,
    });
    const failedSourceIds = new Set(failedJobs.map((job) => job.dataSourceId));
    const sourcesNeedingAttention = sources.filter((source) => !source.isActive || failedSourceIds.has(source.id));

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const recentlyApprovedReports = await this.prisma.publicReport.findMany({
      where: { status: "APPROVED_AND_PUBLISHED", publishedAt: { gte: since } },
      orderBy: { publishedAt: "desc" },
      take: 10,
      select: { reference: true, projectName: true, publishedAt: true },
    });
    const recentlyApprovedCorrections = await this.prisma.correction.findMany({
      where: { status: "APPROVED_AND_PUBLISHED", appliedAt: { gte: since } },
      orderBy: { appliedAt: "desc" },
      take: 10,
      select: { reference: true, recordType: true, recordLabel: true, fieldName: true, appliedAt: true },
    });
    const moderatorActivity = await this.prisma.moderationAction.findMany({
      // A scoped regional moderator sees only their own activity here;
      // national moderators see the shared recent activity feed.
      where: this.authorization.isScoped(actor) ? { actorId: actor.id ?? undefined } : {},
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { actor: { select: { name: true } }, assignee: { select: { name: true } } },
    });

    const unresolvedDuplicates =
      reports.filter((report) => report.duplicateCandidateOfId).length +
      corrections.filter((correction) => correction.duplicateOfId).length +
      importItems.filter((item) => item.duplicateOf).length;

    return {
      scope: {
        roleKeys: actor.roleKeys,
        scoped: this.authorization.isScoped(actor),
        scopes: actor.scopes,
        note: this.authorization.isScoped(actor)
          ? "Regional moderator view: queue items outside your geographic scope are not shown."
          : "National view: all queue items your roles cover are shown.",
      },
      counts: {
        pendingSubmissions: reports.length + corrections.length,
        reportsAwaitingVerification: reports.length,
        correctionsAwaitingReview: corrections.length,
        contractsAwaitingReview:
          corrections.filter((correction) => correction.recordType === "CONTRACT").length +
          importItems.filter((item) => item.entityType === "CONTRACT").length,
        failedImports: failedImportRows,
        failedImportJobs: failedJobs.length,
        sourcesNeedingAttention: sourcesNeedingAttention.length,
        unresolvedDuplicates,
        escalated: reports.filter((r) => r.escalated).length + corrections.filter((c) => c.escalated).length,
        spamFlagged: reports.filter((r) => r.spamFlagged).length + corrections.filter((c) => c.spamFlagged).length,
        importReviewsPending: importItems.length,
      },
      tabs: Object.fromEntries(
        QUEUE_TABS.map((tab) => [
          tab,
          {
            label: QUEUE_TAB_LABELS[tab],
            count:
              tab === "PROJECT_REPORTS"
                ? reports.length
                : tab === "CONTRACT_CORRECTIONS"
                  ? corrections.filter((c) => c.recordType === "CONTRACT").length
                  : tab === "BUDGET_CORRECTIONS"
                    ? corrections.filter((c) => c.recordType === "BUDGET_LINE").length
                    : tab === "OFFICIAL_CORRECTIONS"
                      ? corrections.filter((c) => c.recordType === "OFFICIAL").length
                      : tab === "EVIDENCE_UPLOADS"
                        ? [...reports, ...corrections].filter((row) => (row.attachments ?? []).length > 0).length
                        : tab === "IMPORT_REVIEWS"
                          ? importItems.length
                          : [...reports, ...corrections].filter(
                              (row) =>
                                row.spamFlagged ||
                                row.escalated ||
                                Boolean(row.duplicateCandidateOfId) ||
                                (row.attachments ?? []).some((file: Row) => file.scanStatus === "FLAGGED"),
                            ).length,
          },
        ]),
      ),
      sourcesNeedingAttention: sourcesNeedingAttention.slice(0, 20).map((source) => ({
        id: source.id,
        name: source.name,
        slug: source.slug,
        isActive: source.isActive,
        reason: !source.isActive ? "source is inactive" : "latest import job failed or partially failed",
      })),
      failedImportJobs: failedJobs.slice(0, 10).map((job) => ({
        id: job.id,
        status: job.status,
        createdAt: job.createdAt?.toISOString?.() ?? job.createdAt,
      })),
      recentlyApproved: [
        ...recentlyApprovedReports.map((row) => ({
          kind: "REPORT",
          reference: row.reference,
          title: row.projectName,
          at: row.publishedAt?.toISOString?.() ?? null,
        })),
        ...recentlyApprovedCorrections.map((row) => ({
          kind: "CORRECTION",
          reference: row.reference,
          title: `${row.recordLabel ?? ""} (${row.fieldName})`,
          recordType: row.recordType,
          at: row.appliedAt?.toISOString?.() ?? null,
        })),
      ].sort((a, b) => String(b.at).localeCompare(String(a.at))),
      moderatorActivity: moderatorActivity.map((action) => ({
        action: action.action,
        subjectType: action.subjectType,
        subjectId: action.subjectId,
        actorName: action.actor?.name ?? null,
        assigneeName: action.assignee?.name ?? null,
        reason: action.reason,
        createdAt: action.createdAt?.toISOString?.() ?? action.createdAt,
      })),
    };
  }

  /** Conflict-of-interest and self-approval facts for one queue item. */
  conflictFor(actor: AuthPrincipal, submitterId: string | null, submitterName?: string | null) {
    const reasons: string[] = [];
    if (submitterId && actor.id && submitterId === actor.id) {
      reasons.push(
        "You submitted this item, so you cannot approve it. Another moderator must decide it (no self-approval).",
      );
    }
    if (submitterName && actor.name && submitterName.toLowerCase() === actor.name.toLowerCase()) {
      reasons.push("The submitter name matches your account name. Check for a conflict of interest before deciding.");
    }
    const canApprove = !reasons.some((reason) => reason.startsWith("You submitted"));
    return { hasConflict: reasons.length > 0, reasons, canApproveByYou: canApprove };
  }

  async getImportItemForReview(actor: AuthPrincipal, id: string) {
    this.assertDashboardAccess(actor);
    const item = await this.prisma.reviewQueueItem.findUnique({
      where: { id },
      include: { importRow: true, importJob: true },
    });
    if (!item) throw new NotFoundException("review queue item not found");
    const resource = await this.importReviewResource(item);
    if (!this.canSeeImportItem(actor, resource)) {
      throw new ForbiddenException("this import review item is outside the geographic scope assigned to this account");
    }
    return {
      ...this.importQueueItem(item),
      reason: item.reason,
      importRow: item.importRow,
      normaliseNote:
        "Approve or reject through POST /admin/review-queue/:id/approve or /reject. The decision, its reason and your IP address land in the audit log in the same transaction as the publish.",
    };
  }
}
