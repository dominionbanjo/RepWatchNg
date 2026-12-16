import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  CreateOfficialActivityBody,
  CreatePublicLocationBody,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "../identity/audit.service";
import type { AuthPrincipal } from "../identity/identity.types";
import {
  ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
  classifyOfficeKind,
  isPubliclyVisible,
} from "../ingestion/geography-coverage";
import {
  ASSOCIATED_PROJECT_VALUE_NOTE,
  appointmentKindForTitle,
  isPublicActivity,
  representationFromTenures,
  roleSeparationFromAttributions,
} from "./people-shaping";

const PUBLIC_STATUSES = ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] as const;

type SourceRecordLike = {
  dataSource: { name: string; slug: string };
  sourceSnapshot: {
    documentName: string | null;
    sourceUrl: string | null;
    publishingInstitutionName: string | null;
  } | null;
} | null | undefined;

function sourceOf(record: SourceRecordLike) {
  if (!record) return null;
  return {
    name: record.dataSource.name,
    slug: record.dataSource.slug,
    documentName: record.sourceSnapshot?.documentName ?? null,
    sourceUrl: record.sourceSnapshot?.sourceUrl ?? null,
    publisherName: record.sourceSnapshot?.publishingInstitutionName ?? null,
  };
}

export interface OfficialsQuery {
  kind?: string;
  tier?: string;
  level?: string;
  state?: string;
  constituency?: string;
  status?: string;
  current?: string;
  party?: string;
  appointment?: string;
  q?: string;
}

/**
 * Stage 8 officials directory, profiles, activities and the admin writes
 * for public locations and activities. Former officeholders stay listed
 * with their terms (status=former or status=all). Every profile shows its
 * sources. Associated project values are never labelled a personal
 * allocation, and sponsor, budget owner and implementing agency roles are
 * kept separate (see people-shaping).
 */
@Injectable()
export class PeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listOfficials(query: OfficialsQuery) {
    const statusMode = (query.status ?? "").toLowerCase();
    const onlyCurrent =
      statusMode === "current"
        ? true
        : statusMode === "former" || statusMode === "all"
          ? false
          : query.current !== "false";
    const onlyFormer = statusMode === "former";
    const wantedKind = query.kind ? query.kind.toUpperCase().replace(/[\s-]+/g, "_") : null;
    const wantedAppointment = query.appointment
      ? query.appointment.toUpperCase()
      : null;
    const wantedLevel = query.level ? query.level.toUpperCase() : null;

    const rows = await this.prisma.officeTenure.findMany({
      where: {
        ...(onlyFormer
          ? { endDate: { not: null } }
          : onlyCurrent
            ? { endDate: null }
            : {}),
        ...(query.tier ? { office: { tier: query.tier.toUpperCase() as never } } : {}),
        ...(wantedLevel === "EXECUTIVE" || wantedLevel === "LEGISLATURE"
          ? { office: { level: wantedLevel as never } }
          : {}),
        ...(query.state
          ? { office: { state: { OR: [{ slug: query.state }, { code: query.state }] } } }
          : {}),
        ...(query.constituency ? { office: { constituency: { slug: query.constituency } } } : {}),
        ...(query.party
          ? {
              official: {
                affiliations: {
                  some: {
                    party: {
                      OR: [
                        { slug: query.party },
                        { abbreviation: { equals: query.party, mode: "insensitive" as const } },
                        { name: { contains: query.party, mode: "insensitive" as const } },
                      ],
                    },
                  },
                },
              },
            }
          : {}),
        ...(query.q
          ? { official: { fullName: { contains: query.q, mode: "insensitive" as const } } }
          : {}),
      },
      orderBy: { startDate: "desc" },
      take: 500,
      include: {
        official: {
          include: {
            affiliations: {
              include: { party: true },
              orderBy: { startDate: "desc" },
            },
            photographs: { where: { isCurrent: true }, take: 1 },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        office: {
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            constituency: { select: { id: true, name: true, slug: true, kind: true } },
            state: { select: { name: true, slug: true, code: true } },
            lga: { select: { name: true, slug: true, sourceCode: true } },
            ward: { select: { name: true, slug: true } },
          },
        },
      },
    });

    return rows
      .filter((row) =>
        isPubliclyVisible({
          verificationStatus: row.official.verificationStatus,
          hasSourceRecord: Boolean(row.official.primarySourceRecordId),
          verifiedAt: row.official.verifiedAt,
        }),
      )
      .filter((row) => !wantedKind || classifyOfficeKind(row.office.title) === wantedKind)
      .filter(
        (row) =>
          !wantedAppointment ||
          appointmentKindForTitle(row.office.title) === wantedAppointment,
      )
      .map((row) => {
        const party = row.official.affiliations[0]?.party;
        return {
          fullName: row.official.fullName,
          slug: row.official.slug,
          officeTitle: row.office.title,
          officeKind: classifyOfficeKind(row.office.title),
          appointmentKind: appointmentKindForTitle(row.office.title),
          tier: row.office.tier,
          level: row.office.level,
          institution: row.office.institution,
          constituency: row.office.constituency,
          state: row.office.state,
          lga: row.office.lga,
          ward: row.office.ward,
          party: party
            ? { name: party.name, slug: party.slug, abbreviation: party.abbreviation }
            : null,
          portraitUrl: row.official.photographs[0]?.url ?? null,
          tenureStart: row.startDate.toISOString(),
          tenureEnd: row.endDate?.toISOString() ?? null,
          isCurrent: row.endDate === null,
          status: row.endDate === null ? "CURRENT" : "FORMER",
          verificationStatus: row.official.verificationStatus,
          lastVerifiedAt: row.official.verifiedAt?.toISOString() ?? null,
          hasSourceRecord: Boolean(row.official.primarySourceRecordId),
          source: sourceOf(row.official.primarySourceRecord),
        };
      });
  }

  async officialBySlug(slug: string) {
    const official = await this.prisma.official.findUnique({
      where: { slug },
      include: {
        primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
        tenures: {
          orderBy: { startDate: "desc" },
          include: {
            office: {
              include: {
                institution: { select: { id: true, name: true, slug: true } },
                constituency: { select: { id: true, name: true, slug: true, kind: true, stateId: true } },
                state: { select: { name: true, slug: true, code: true } },
                lga: { select: { name: true, slug: true, sourceCode: true } },
                ward: { select: { name: true, slug: true } },
                elections: {
                  include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
                  orderBy: { electionYear: "desc" },
                },
              },
            },
            electionEvents: {
              include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
              orderBy: { electionYear: "desc" },
            },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        affiliations: {
          include: { party: true, primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
          orderBy: { startDate: "desc" },
        },
        publicProfile: { include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } } },
        biographies: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { createdAt: "desc" },
          take: 3,
          include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
        },
        photographs: {
          orderBy: [{ isCurrent: "desc" }, { createdAt: "desc" }],
          take: 5,
          include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
        },
        careerHistory: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { startDate: "desc" },
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        officeContacts: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { contactType: "asc" },
          include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
        },
        publicLocations: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { kind: "asc" },
          include: {
            state: { select: { name: true, slug: true, code: true } },
            lga: { select: { name: true, slug: true, sourceCode: true } },
            ward: { select: { name: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        activities: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { publiclyAnnouncedDate: "desc" },
          take: 100,
          include: {
            project: { select: { slug: true, title: true } },
            institution: { select: { id: true, name: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        legislativeRecords: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { introducedDate: "desc" },
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        attributions: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            project: {
              select: {
                slug: true,
                title: true,
                status: true,
                fundingInstitution: { select: { id: true, name: true, slug: true } },
                implementingInstitution: { select: { id: true, name: true, slug: true } },
              },
            },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        commitments: {
          where: { verificationStatus: { in: [...PUBLIC_STATUSES] } },
          orderBy: { commitmentDate: "desc" },
          include: {
            project: { select: { slug: true, title: true } },
            institution: { select: { id: true, name: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
      },
    });
    if (!official) throw new NotFoundException("official not found");
    if (
      !isPubliclyVisible({
        verificationStatus: official.verificationStatus,
        hasSourceRecord: Boolean(official.primarySourceRecordId),
        verifiedAt: official.verifiedAt,
      })
    ) {
      throw new NotFoundException("official not found");
    }

    const tenures = official.tenures.map((tenure) => ({
      officeTitle: tenure.office.title,
      officeKind: classifyOfficeKind(tenure.office.title),
      appointmentKind: appointmentKindForTitle(tenure.office.title),
      tier: tenure.office.tier,
      level: tenure.office.level,
      institution: tenure.office.institution,
      constituency: tenure.office.constituency,
      state: tenure.office.state,
      lga: tenure.office.lga,
      ward: tenure.office.ward,
      startDate: tenure.startDate.toISOString(),
      endDate: tenure.endDate?.toISOString() ?? null,
      isCurrent: tenure.endDate === null,
      status: tenure.endDate === null ? "CURRENT" : "FORMER",
      verificationStatus: tenure.verificationStatus,
      source: sourceOf(tenure.primarySourceRecord),
    }));

    const currentTenures = official.tenures.filter((t) => t.endDate === null);
    const legislatorTenure =
      currentTenures.find((t) => t.office.level === "LEGISLATURE") ?? null;

    const attributions = official.attributions.map((a) => ({
      role: a.role,
      evidenceNote: a.evidenceNote,
      institution: a.institution,
      project: {
        slug: a.project.slug,
        title: a.project.title,
        status: a.project.status,
        href: `/projects/${a.project.slug}`,
        fundingInstitution: a.project.fundingInstitution,
        implementingInstitution: a.project.implementingInstitution,
      },
      source: sourceOf(a.primarySourceRecord),
    }));
    const roles = roleSeparationFromAttributions(
      attributions.map((a) => ({
        role: a.role,
        evidenceNote: a.evidenceNote,
        institution: a.institution,
        project: {
          title: a.project.title,
          slug: a.project.slug,
          fundingInstitution: a.project.fundingInstitution,
          implementingInstitution: a.project.implementingInstitution,
        },
      })),
    );

    const projectMap = new Map<string, (typeof attributions)[number]["project"] & { roles: string[] }>();
    for (const a of attributions) {
      const existing = projectMap.get(a.project.slug);
      if (existing) existing.roles.push(a.role);
      else projectMap.set(a.project.slug, { ...a.project, roles: [a.role] });
    }

    // Allocations relevant to current representation areas. They belong to
    // the tier and period shown, never to the official personally.
    const stateIds = [
      ...new Set(
        currentTenures
          .map((t) => t.office.stateId ?? t.office.constituency?.stateId ?? null)
          .filter(Boolean) as string[],
      ),
    ];
    const lgaIds = [
      ...new Set(currentTenures.map((t) => t.office.lgaId).filter(Boolean) as string[]),
    ];
    const allocations =
      stateIds.length || lgaIds.length
        ? await this.prisma.allocation.findMany({
            where: {
              verificationStatus: { in: [...PUBLIC_STATUSES] },
              OR: [
                ...(stateIds.length ? [{ stateId: { in: stateIds } }] : []),
                ...(lgaIds.length ? [{ lgaId: { in: lgaIds } }] : []),
              ],
            },
            orderBy: { periodStart: "desc" },
            take: 20,
            include: {
              institution: { select: { id: true, name: true, slug: true } },
              state: { select: { name: true, slug: true } },
              lga: { select: { name: true, slug: true } },
              primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
            },
          })
        : [];

    const sourceRecords = [
      official.primarySourceRecord,
      ...official.tenures.map((t) => t.primarySourceRecord),
      ...official.affiliations.map((a) => a.primarySourceRecord),
      ...(official.publicProfile?.primarySourceRecord ? [official.publicProfile.primarySourceRecord] : []),
      ...official.attributions.map((a) => a.primarySourceRecord),
      ...official.commitments.map((c) => c.primarySourceRecord),
      ...official.activities.map((a) => a.primarySourceRecord),
      ...official.legislativeRecords.map((r) => r.primarySourceRecord),
      ...official.publicLocations.map((l) => l.primarySourceRecord),
    ];
    const sourcesByKey = new Map<string, NonNullable<ReturnType<typeof sourceOf>>>();
    for (const record of sourceRecords) {
      const source = sourceOf(record);
      if (!source) continue;
      sourcesByKey.set(`${source.slug}|${source.documentName ?? ""}|${source.sourceUrl ?? ""}`, source);
    }

    const elections = official.tenures.flatMap((tenure) =>
      tenure.electionEvents.map((e) => ({
        electionYear: e.electionYear,
        electionType: e.electionType,
        officeTitle: tenure.office.title,
        tenureStart: tenure.startDate.toISOString(),
        tenureEnd: tenure.endDate?.toISOString() ?? null,
        source: sourceOf(e.primarySourceRecord),
      })),
    );
    // Dedupe by office title plus year (office.elections mirrors tenure events).
    const electionKeys = new Set<string>();

    const portrait = official.photographs.find((p) => p.isCurrent) ?? official.photographs[0] ?? null;
    const activities = official.activities
      .filter((a) =>
        isPublicActivity({
          publiclyAnnouncedDate: a.publiclyAnnouncedDate,
          hasSourceRecord: Boolean(a.primarySourceRecordId),
          verificationStatus: a.verificationStatus,
        }),
      )
      .map((a) => ({
        id: a.id,
        activityType: a.activityType,
        publiclyAnnouncedDate: a.publiclyAnnouncedDate.toISOString(),
        venueLocality: a.venueLocality,
        description: a.description,
        project: a.project ? { slug: a.project.slug, title: a.project.title, href: `/projects/${a.project.slug}` } : null,
        institution: a.institution,
        verificationStatus: a.verificationStatus,
        source: sourceOf(a.primarySourceRecord),
      }));

    return {
      fullName: official.fullName,
      slug: official.slug,
      verificationStatus: official.verificationStatus,
      lastVerifiedAt: official.verifiedAt?.toISOString() ?? null,
      hasSourceRecord: Boolean(official.primarySourceRecordId),
      portrait: portrait
        ? {
            url: portrait.url,
            storageKey: portrait.storageKey,
            caption: portrait.caption,
            credit: portrait.credit,
            source: sourceOf(portrait.primarySourceRecord),
          }
        : null,
      biography: official.biographies[0]?.body ?? null,
      profession: official.publicProfile?.profession ?? null,
      officialWebsiteUrl: official.publicProfile?.officialWebsiteUrl ?? null,
      verifiedSocials: official.publicProfile?.verifiedSocials ?? null,
      tenures,
      previousOffices: tenures.filter((t) => !t.isCurrent),
      careerHistory: official.careerHistory.map((c) => ({
        title: c.title,
        institution: c.institution,
        startDate: c.startDate?.toISOString() ?? null,
        endDate: c.endDate?.toISOString() ?? null,
        description: c.description,
        source: sourceOf(c.primarySourceRecord),
      })),
      elections: elections.filter((e) => {
        const key = `${e.officeTitle}|${e.electionYear}`;
        if (electionKeys.has(key)) return false;
        electionKeys.add(key);
        return true;
      }),
      affiliations: official.affiliations.map((affiliation) => ({
        party: {
          name: affiliation.party.name,
          slug: affiliation.party.slug,
          abbreviation: affiliation.party.abbreviation,
        },
        startDate: affiliation.startDate.toISOString(),
        endDate: affiliation.endDate?.toISOString() ?? null,
        source: sourceOf(affiliation.primarySourceRecord),
      })),
      representation: representationFromTenures(
        official.tenures.map((t) => ({
          constituency: t.office.constituency,
          lga: t.office.lga,
          state: t.office.state,
          isCurrent: t.endDate === null,
        })),
      ),
      publicLocations: official.publicLocations.map((l) => ({
        kind: l.kind,
        label: l.label,
        publicAddress: l.publicAddress,
        state: l.state,
        lga: l.lga,
        ward: l.ward,
        verificationStatus: l.verificationStatus,
        source: sourceOf(l.primarySourceRecord),
      })),
      officeContacts: official.officeContacts.map((c) => ({
        contactType: c.contactType,
        contactValue: c.contactValue,
        verificationStatus: c.verificationStatus,
        source: sourceOf(c.primarySourceRecord),
      })),
      sources: [...sourcesByKey.values()],
      activities,
      accountability: {
        /** Legislator role, budget owner and implementing agency are separate blocks. */
        legislatorRole: legislatorTenure
          ? {
              officeTitle: legislatorTenure.office.title,
              institution: legislatorTenure.office.institution,
              constituency: legislatorTenure.office.constituency,
              tier: legislatorTenure.office.tier,
              level: legislatorTenure.office.level,
              startDate: legislatorTenure.startDate.toISOString(),
              endDate: legislatorTenure.endDate?.toISOString() ?? null,
            }
          : null,
        roles,
        associatedProjects: [...projectMap.values()],
        allocations: allocations.map((a) => ({
          id: a.id,
          tier: a.tier,
          amount: a.amount.toString(),
          currency: a.currency,
          periodStart: a.periodStart.toISOString(),
          periodEnd: a.periodEnd.toISOString(),
          label: ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
          institution: a.institution,
          state: a.state,
          lga: a.lga,
          verificationStatus: a.verificationStatus,
          source: sourceOf(a.primarySourceRecord),
        })),
        allocationsNote:
          "Allocations shown belong to the tier and period published by the source. They are intergovernmental transfers for that tier, not a personal allocation to this official.",
        bills: official.legislativeRecords
          .filter((r) => r.kind === "BILL")
          .map((r) => ({
            title: r.title,
            status: r.status,
            introducedDate: r.introducedDate?.toISOString() ?? null,
            institution: r.institution,
            source: sourceOf(r.primarySourceRecord),
          })),
        motions: official.legislativeRecords
          .filter((r) => r.kind === "MOTION")
          .map((r) => ({
            title: r.title,
            status: r.status,
            introducedDate: r.introducedDate?.toISOString() ?? null,
            institution: r.institution,
            source: sourceOf(r.primarySourceRecord),
          })),
        commitments: official.commitments.map((c) => ({
          commitmentText: c.commitmentText,
          commitmentDate: c.commitmentDate?.toISOString() ?? null,
          dueDate: c.dueDate?.toISOString() ?? null,
          status: c.status,
          project: c.project
            ? { slug: c.project.slug, title: c.project.title, href: `/projects/${c.project.slug}` }
            : null,
          institution: c.institution,
          source: sourceOf(c.primarySourceRecord),
        })),
        note: ASSOCIATED_PROJECT_VALUE_NOTE,
      },
    };
  }

  async officialActivities(slug: string, limitRaw?: string) {
    const official = await this.prisma.official.findUnique({
      where: { slug },
      select: { id: true, fullName: true, verificationStatus: true, primarySourceRecordId: true, verifiedAt: true },
    });
    if (!official || !isPubliclyVisible({
      verificationStatus: official.verificationStatus,
      hasSourceRecord: Boolean(official.primarySourceRecordId),
      verifiedAt: official.verifiedAt,
    })) {
      throw new NotFoundException("official not found");
    }
    const parsed = Number.parseInt(limitRaw ?? "", 10);
    const limit = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 200) : 100;
    const rows = await this.prisma.officialActivity.findMany({
      where: { officialId: official.id, verificationStatus: { in: [...PUBLIC_STATUSES] } },
      orderBy: { publiclyAnnouncedDate: "desc" },
      take: limit,
      include: {
        project: { select: { slug: true, title: true } },
        institution: { select: { id: true, name: true, slug: true } },
        primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
      },
    });
    return rows
      .filter((a) =>
        isPublicActivity({
          publiclyAnnouncedDate: a.publiclyAnnouncedDate,
          hasSourceRecord: Boolean(a.primarySourceRecordId),
          verificationStatus: a.verificationStatus,
        }),
      )
      .map((a) => ({
        id: a.id,
        activityType: a.activityType,
        publiclyAnnouncedDate: a.publiclyAnnouncedDate.toISOString(),
        venueLocality: a.venueLocality,
        description: a.description,
        project: a.project ? { slug: a.project.slug, title: a.project.title, href: `/projects/${a.project.slug}` } : null,
        institution: a.institution,
        verificationStatus: a.verificationStatus,
        source: sourceOf(a.primarySourceRecord),
      }));
  }

  private async officialByRef(ref: string) {
    const official = await this.prisma.official.findFirst({
      where: { OR: [{ id: ref }, { slug: ref }] },
      select: { id: true, slug: true },
    });
    if (!official) throw new NotFoundException("official not found");
    return official;
  }

  private async requireSourceRecord(id: string) {
    const record = await this.prisma.sourceRecord.findUnique({ where: { id }, select: { id: true } });
    if (!record) {
      throw new BadRequestException(
        "primarySourceRecordId does not match a published source record. Public locations and activities publish only with a source document.",
      );
    }
    return record;
  }

  /**
   * Admin write for a public location association. The body schema is strict
   * (see createPublicLocationSchema), so private fields cannot be entered
   * through this API, and forms built on the same schema cannot offer them.
   */
  async createPublicLocation(
    officialRef: string,
    body: CreatePublicLocationBody,
    user: AuthPrincipal,
  ) {
    const official = await this.officialByRef(officialRef);
    await this.requireSourceRecord(body.primarySourceRecordId);

    const state = body.stateSlug
      ? await this.prisma.state.findFirst({ where: { OR: [{ slug: body.stateSlug }, { code: body.stateSlug }] }, select: { id: true } })
      : null;
    if (body.stateSlug && !state) throw new BadRequestException(`state "${body.stateSlug}" was not found`);
    const lga = body.lgaSlug
      ? await this.prisma.lga.findFirst({
          where: { ...(state ? { stateId: state.id } : {}), OR: [{ slug: body.lgaSlug }, { sourceCode: body.lgaSlug }] },
          select: { id: true },
        })
      : null;
    if (body.lgaSlug && !lga) throw new BadRequestException(`lga "${body.lgaSlug}" was not found`);
    const ward = body.wardSlug
      ? await this.prisma.ward.findFirst({
          where: { ...(lga ? { lgaId: lga.id } : {}), OR: [{ slug: body.wardSlug }, { sourceCode: body.wardSlug }] },
          select: { id: true },
        })
      : null;
    if (body.wardSlug && !ward) throw new BadRequestException(`ward "${body.wardSlug}" was not found`);

    const verificationStatus = body.verificationStatus ?? "OFFICIALLY_PUBLISHED";
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.publicLocationAssociation.create({
        data: {
          officialId: official.id,
          kind: body.kind,
          label: body.label ?? null,
          publicAddress: body.publicAddress ?? null,
          stateId: state?.id ?? null,
          lgaId: lga?.id ?? null,
          wardId: ward?.id ?? null,
          verificationStatus,
          primarySourceRecordId: body.primarySourceRecordId,
          verifiedById: verificationStatus === "COMMUNITY_REPORTED" ? null : (user.id ?? null),
          verifiedAt: verificationStatus === "COMMUNITY_REPORTED" ? null : new Date(),
        },
      });
      await this.audit.record(
        {
          actorId: user.id ?? null,
          action: "official.public_location.create",
          resourceType: "PublicLocationAssociation",
          resourceId: row.id,
          newValue: { officialSlug: official.slug, kind: row.kind, label: row.label },
        },
        tx,
      );
      return row;
    });
    return {
      id: created.id,
      officialSlug: official.slug,
      kind: created.kind,
      label: created.label,
      publicAddress: created.publicAddress,
      stateId: created.stateId,
      lgaId: created.lgaId,
      wardId: created.wardId,
      verificationStatus: created.verificationStatus,
    };
  }

  async createOfficialActivity(
    officialRef: string,
    body: CreateOfficialActivityBody,
    user: AuthPrincipal,
  ) {
    const official = await this.officialByRef(officialRef);
    await this.requireSourceRecord(body.primarySourceRecordId);
    const project = body.projectSlug
      ? await this.prisma.project.findUnique({ where: { slug: body.projectSlug }, select: { id: true } })
      : null;
    if (body.projectSlug && !project) throw new BadRequestException(`project "${body.projectSlug}" was not found`);
    const institution = body.institutionSlug
      ? await this.prisma.institution.findUnique({ where: { slug: body.institutionSlug }, select: { id: true } })
      : null;
    if (body.institutionSlug && !institution) throw new BadRequestException(`institution "${body.institutionSlug}" was not found`);

    const verificationStatus = body.verificationStatus ?? "OFFICIALLY_PUBLISHED";
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.officialActivity.create({
        data: {
          officialId: official.id,
          activityType: body.activityType,
          publiclyAnnouncedDate: new Date(body.publiclyAnnouncedDate),
          venueLocality: body.venueLocality ?? null,
          description: body.description,
          projectId: project?.id ?? null,
          institutionId: institution?.id ?? null,
          verificationStatus,
          primarySourceRecordId: body.primarySourceRecordId,
          verifiedById: verificationStatus === "COMMUNITY_REPORTED" ? null : (user.id ?? null),
          verifiedAt: verificationStatus === "COMMUNITY_REPORTED" ? null : new Date(),
        },
      });
      await this.audit.record(
        {
          actorId: user.id ?? null,
          action: "official.activity.create",
          resourceType: "OfficialActivity",
          resourceId: row.id,
          newValue: { officialSlug: official.slug, activityType: row.activityType },
        },
        tx,
      );
      return row;
    });
    return {
      id: created.id,
      officialSlug: official.slug,
      activityType: created.activityType,
      publiclyAnnouncedDate: created.publiclyAnnouncedDate.toISOString(),
      venueLocality: created.venueLocality,
      verificationStatus: created.verificationStatus,
    };
  }
}
