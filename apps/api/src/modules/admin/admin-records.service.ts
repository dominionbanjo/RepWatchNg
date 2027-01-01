import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AddTenureBody,
  CloseVerificationRequestBody,
  CreateCategoryBody,
  CreateContractBody,
  CreateDataSourceBody,
  CreateInstitutionBody,
  CreateOfficialBody,
  CreateProjectBody,
  CreatePublishedReportBody,
  CreateVerificationRequestBody,
  PublishReportBody,
  UpdateContractBody,
  UpdateDataSourceBody,
} from "@repwatch/shared";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import type { AuthPrincipal, RequestMeta } from "../identity/identity.types";
import { slugify } from "../ingestion/values";
import { rangesOverlap } from "../people/tenure.service";

/**
 * Stage 10 manual record entry (blueprint Section 8.1 to 8.4).
 *
 * Every create or edit runs the three permission layers (guard grant,
 * AuthorizationService scope check here, target rules here), checks for
 * duplicates before writing, and writes its AuditLog row in the same
 * transaction as the change with previous value, new value, reason and
 * IP address. Tenures are always new rows: adding a tenure appends, it
 * never edits an earlier tenure, and a former officeholder keeps
 * resolving by slug after a successor starts. Slugs are generated once
 * at creation and are immutable afterwards, so published URLs never
 * change. DataSource responses expose only whether a credential
 * reference is configured, never a secret (none is stored here).
 */
@Injectable()
export class AdminRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
  ) {}

  private verifiedFields(actor: AuthPrincipal, status?: string) {
    if (status === "INDEPENDENTLY_VERIFIED") {
      return { verificationStatus: status as never, verifiedById: actor.id, verifiedAt: new Date() };
    }
    return { verificationStatus: (status ?? "OFFICIALLY_PUBLISHED") as never };
  }

  private async assertGeoPair(stateId?: string | null, lgaId?: string | null, wardId?: string | null): Promise<void> {
    if (lgaId) {
      const lga = await this.prisma.lga.findUnique({ where: { id: lgaId }, select: { id: true, stateId: true } });
      if (!lga) throw new BadRequestException(`LGA "${lgaId}" does not exist`);
      if (stateId && lga.stateId !== stateId) {
        throw new BadRequestException("the LGA does not belong to the stated state");
      }
    }
    if (wardId) {
      const ward = await this.prisma.ward.findUnique({ where: { id: wardId }, select: { id: true, lgaId: true } });
      if (!ward) throw new BadRequestException(`ward "${wardId}" does not exist`);
      if (lgaId && ward.lgaId !== lgaId) {
        throw new BadRequestException("the ward does not belong to the stated LGA");
      }
    }
    if (stateId) {
      const state = await this.prisma.state.findUnique({ where: { id: stateId }, select: { id: true } });
      if (!state) throw new BadRequestException(`state "${stateId}" does not exist`);
    }
  }

  /** Form option lists: reference data the admin forms pick from. */
  async listOptions(actor: AuthPrincipal) {
    if (
      !this.authorization.hasAnyPermission(actor, ["records:manage_platform", "records:manage_data"])
    ) {
      throw new ForbiddenException("this role may not load admin form options");
    }
    const [institutionTypes, institutions, offices, parties, states, contractors, officials] = await Promise.all([
      this.prisma.institutionType.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true } }),
      this.prisma.institution.findMany({
        orderBy: { name: "asc" },
        take: 500,
        select: { id: true, name: true, slug: true, tier: true, stateId: true, lgaId: true },
      }),
      this.prisma.office.findMany({
        orderBy: { title: "asc" },
        take: 500,
        select: { id: true, title: true, slug: true, tier: true, level: true, institutionId: true, stateId: true, lgaId: true, wardId: true, constituencyId: true },
      }),
      this.prisma.politicalParty.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, abbreviation: true } }),
      this.prisma.state.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, code: true } }),
      this.prisma.contractor.findMany({ orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, slug: true } }),
      this.prisma.official.findMany({ orderBy: { fullName: "asc" }, take: 500, select: { id: true, fullName: true, slug: true } }),
    ]);
    const scopedStates = actor.scopes.length > 0 && actor.roleKeys.includes("REGIONAL_MODERATOR")
      ? states.filter((state) => actor.scopes.some((scope) => scope.type === "NATIONWIDE" || scope.stateId === state.id))
      : states;
    return { institutionTypes, institutions, offices, parties, states: scopedStates, contractors, officials };
  }

  async listLgas(actor: AuthPrincipal, stateId: string) {
    if (!this.authorization.hasAnyPermission(actor, ["records:manage_platform", "records:manage_data"])) {
      throw new ForbiddenException("this role may not load admin form options");
    }
    return this.prisma.lga.findMany({
      where: { stateId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, sourceCode: true, stateId: true },
    });
  }

  // -------------------------------------------------------------- institutions

  async createInstitution(actor: AuthPrincipal, body: CreateInstitutionBody, meta: RequestMeta) {
    const permission = body.tier === "FEDERAL" ? "records:manage_data" : "records:manage_platform";
    this.authorization.assertCanActOn(actor, permission, {
      tier: body.tier,
      stateId: body.stateId ?? null,
      lgaId: body.lgaId ?? null,
    });
    const type = await this.prisma.institutionType.findUnique({ where: { id: body.typeId } });
    if (!type) throw new BadRequestException(`institution type "${body.typeId}" does not exist: pick a seeded institution type`);
    await this.assertGeoPair(body.stateId, body.lgaId);
    if (body.parentId) {
      const parent = await this.prisma.institution.findUnique({ where: { id: body.parentId }, select: { id: true } });
      if (!parent) throw new BadRequestException(`parent institution "${body.parentId}" does not exist`);
    }
    const slug = body.slug ?? slugify(body.name);
    const existing = await this.prisma.institution.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (existing) {
      throw new ConflictException(
        `an institution with slug "${slug}" already exists (${existing.name}). Institutions keep one permanent slug, so this looks like a duplicate: edit the existing record instead of creating a second one.`,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.institution.create({
        data: {
          name: body.name,
          slug,
          acronym: body.acronym ?? null,
          code: body.code ?? null,
          typeId: body.typeId,
          tier: body.tier as never,
          parentId: body.parentId ?? null,
          stateId: body.stateId ?? null,
          lgaId: body.lgaId ?? null,
          primarySourceRecordId: body.primarySourceRecordId ?? null,
          ...this.verifiedFields(actor, body.verificationStatus),
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "institution.create",
          resourceType: "Institution",
          resourceId: row.id,
          newValue: { name: row.name, slug, tier: body.tier, typeId: body.typeId },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, slug, name: row.name, tier: row.tier, href: `/explore` };
    });
  }

  // ---------------------------------------------------------------- officials

  private async assertOfficesExist(officeIds: string[]): Promise<void> {
    const offices = await this.prisma.office.findMany({
      where: { id: { in: officeIds } },
      select: { id: true, stateId: true, lgaId: true, tier: true },
    });
    const missing = officeIds.filter((id) => !offices.some((office) => office.id === id));
    if (missing.length > 0) {
      throw new BadRequestException(`office "${missing[0]}" does not exist: pick an office from the form list`);
    }
  }

  private async assertTenureDoesNotOverlapOffice(
    officeId: string,
    startDate: string,
    endDate: string | null | undefined,
    excludeTenureId?: string,
  ): Promise<void> {
    const existing = await this.prisma.officeTenure.findMany({
      where: { officeId, ...(excludeTenureId ? { id: { not: excludeTenureId } } : {}) },
      select: { id: true, startDate: true, endDate: true, officialId: true },
    });
    const clash = existing.find((tenure) =>
      rangesOverlap(
        { startDate: tenure.startDate, endDate: tenure.endDate },
        { startDate: new Date(`${startDate}T00:00:00.000Z`), endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`) : null },
      ),
    );
    if (clash) {
      throw new ConflictException(
        `office ${officeId} already has a tenure covering part of ${startDate} to ${endDate ?? "present"} (tenure ${clash.id}). Two people cannot hold one office at once: close the earlier tenure with its end date first, without editing its other fields.`,
      );
    }
  }

  async createOfficial(actor: AuthPrincipal, body: CreateOfficialBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "records:manage_platform");
    const officeIds = body.tenures.map((tenure) => tenure.officeId);
    await this.assertOfficesExist(officeIds);
    // Scope check against the first tenure office footprint.
    const firstOffice = await this.prisma.office.findUnique({
      where: { id: body.tenures[0].officeId },
      select: { stateId: true, lgaId: true, tier: true },
    });
    if (firstOffice) {
      this.authorization.assertCanActOn(actor, "records:manage_platform", {
        tier: firstOffice.tier,
        stateId: firstOffice.stateId,
        lgaId: firstOffice.lgaId,
      });
    }
    for (const tenure of body.tenures) {
      if (tenure.partyId) {
        const party = await this.prisma.politicalParty.findUnique({ where: { id: tenure.partyId }, select: { id: true } });
        if (!party) throw new BadRequestException(`political party "${tenure.partyId}" does not exist`);
      }
      await this.assertTenureDoesNotOverlapOffice(tenure.officeId, tenure.startDate, tenure.endDate);
    }
    const slug = body.slug ?? slugify(body.fullName);
    const existing = await this.prisma.official.findUnique({ where: { slug }, select: { id: true, fullName: true } });
    if (existing) {
      throw new ConflictException(
        `an official with slug "${slug}" already exists (${existing.fullName}). This is probably the same person: open that record and add a tenure to it instead of creating a duplicate official.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const official = await tx.official.create({
        data: {
          slug,
          fullName: body.fullName,
          primarySourceRecordId: body.primarySourceRecordId ?? null,
          ...this.verifiedFields(actor, body.verificationStatus),
        },
      });
      const tenureRows = [];
      for (const tenure of body.tenures) {
        const row = await tx.officeTenure.create({
          data: {
            officialId: official.id,
            officeId: tenure.officeId,
            startDate: new Date(`${tenure.startDate}T00:00:00.000Z`),
            endDate: tenure.endDate ? new Date(`${tenure.endDate}T00:00:00.000Z`) : null,
            primarySourceRecordId: body.primarySourceRecordId ?? null,
            ...this.verifiedFields(actor, body.verificationStatus),
          },
        });
        tenureRows.push({ id: row.id, officeId: row.officeId, startDate: tenure.startDate, endDate: tenure.endDate ?? null });
        if (tenure.partyId) {
          await tx.politicalAffiliation.create({
            data: {
              officialId: official.id,
              partyId: tenure.partyId,
              startDate: new Date(`${tenure.startDate}T00:00:00.000Z`),
              endDate: tenure.endDate ? new Date(`${tenure.endDate}T00:00:00.000Z`) : null,
              primarySourceRecordId: body.primarySourceRecordId ?? null,
              ...this.verifiedFields(actor, body.verificationStatus),
            },
          });
        }
        if (tenure.electionYear) {
          await tx.electionEvent.create({
            data: {
              officeId: tenure.officeId,
              tenureId: row.id,
              electionYear: tenure.electionYear,
              primarySourceRecordId: body.primarySourceRecordId ?? null,
              ...this.verifiedFields(actor, body.verificationStatus),
            },
          });
        }
      }
      if (body.biography) {
        await tx.biography.create({
          data: {
            officialId: official.id,
            body: body.biography,
            primarySourceRecordId: body.primarySourceRecordId ?? null,
            ...this.verifiedFields(actor, body.verificationStatus),
          },
        });
      }
      if (body.officialWebsiteUrl) {
        await tx.publicProfile.upsert({
          where: { officialId: official.id },
          create: {
            officialId: official.id,
            officialWebsiteUrl: body.officialWebsiteUrl,
            primarySourceRecordId: body.primarySourceRecordId ?? null,
            ...this.verifiedFields(actor, body.verificationStatus),
          },
          update: { officialWebsiteUrl: body.officialWebsiteUrl },
        });
      }
      if (body.photographUrl || body.photographStorageKey) {
        await tx.photograph.create({
          data: {
            officialId: official.id,
            storageKey: body.photographStorageKey ?? body.photographUrl ?? "",
            url: body.photographUrl ?? null,
            primarySourceRecordId: body.photographSourceRecordId ?? body.primarySourceRecordId ?? null,
            ...this.verifiedFields(actor, body.verificationStatus),
          },
        });
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: "official.create",
          resourceType: "Official",
          resourceId: official.id,
          newValue: { fullName: body.fullName, slug, tenures: tenureRows },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: official.id, slug, fullName: official.fullName, tenures: tenureRows, href: `/officials/${slug}` };
    });
  }

  /**
   * Append a tenure without touching earlier tenure rows. This is how a
   * second term, a later office, or a successor handover is recorded:
   * the former holder row keeps its dates and keeps resolving by slug.
   */
  async addTenure(actor: AuthPrincipal, officialId: string, body: AddTenureBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "records:manage_platform");
    const official = await this.prisma.official.findUnique({
      where: { id: officialId },
      include: { tenures: { orderBy: { startDate: "asc" } } },
    });
    if (!official) throw new NotFoundException("official not found");
    const tenure = body.tenure;
    await this.assertOfficesExist([tenure.officeId]);
    const office = await this.prisma.office.findUnique({
      where: { id: tenure.officeId },
      select: { stateId: true, lgaId: true, tier: true },
    });
    if (office) {
      this.authorization.assertCanActOn(actor, "records:manage_platform", {
        tier: office.tier,
        stateId: office.stateId,
        lgaId: office.lgaId,
      });
    }
    if (tenure.partyId) {
      const party = await this.prisma.politicalParty.findUnique({ where: { id: tenure.partyId }, select: { id: true } });
      if (!party) throw new BadRequestException(`political party "${tenure.partyId}" does not exist`);
    }
    // The new tenure may not overlap this person's own earlier tenures.
    const ownClash = official.tenures.find((row) =>
      rangesOverlap(
        { startDate: row.startDate, endDate: row.endDate },
        {
          startDate: new Date(`${tenure.startDate}T00:00:00.000Z`),
          endDate: tenure.endDate ? new Date(`${tenure.endDate}T00:00:00.000Z`) : null,
        },
      ),
    );
    if (ownClash) {
      throw new ConflictException(
        `this tenure overlaps the official's existing tenure ${ownClash.id} (${row_dates(ownClash)}). Close the earlier tenure with its end date (a new audited change) or pick non-overlapping dates. The earlier row has not been edited.`,
      );
    }
    await this.assertTenureDoesNotOverlapOffice(tenure.officeId, tenure.startDate, tenure.endDate);

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.officeTenure.create({
        data: {
          officialId: official.id,
          officeId: tenure.officeId,
          startDate: new Date(`${tenure.startDate}T00:00:00.000Z`),
          endDate: tenure.endDate ? new Date(`${tenure.endDate}T00:00:00.000Z`) : null,
          primarySourceRecordId: official.primarySourceRecordId,
          verificationStatus: official.verificationStatus,
          verifiedById: official.verifiedById,
          verifiedAt: official.verifiedAt,
        },
      });
      if (tenure.partyId) {
        await tx.politicalAffiliation.create({
          data: {
            officialId: official.id,
            partyId: tenure.partyId,
            startDate: new Date(`${tenure.startDate}T00:00:00.000Z`),
            endDate: tenure.endDate ? new Date(`${tenure.endDate}T00:00:00.000Z`) : null,
            primarySourceRecordId: official.primarySourceRecordId,
            verificationStatus: official.verificationStatus,
            verifiedById: official.verifiedById,
            verifiedAt: official.verifiedAt,
          },
        });
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: "official.tenure_added",
          resourceType: "Official",
          resourceId: official.id,
          previousValue: {
            tenures: official.tenures.map((row) => ({
              id: row.id,
              officeId: row.officeId,
              startDate: row.startDate.toISOString().slice(0, 10),
              endDate: row.endDate?.toISOString().slice(0, 10) ?? null,
            })),
          },
          newValue: {
            addedTenureId: row.id,
            officeId: tenure.officeId,
            startDate: tenure.startDate,
            endDate: tenure.endDate ?? null,
          },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return {
        id: official.id,
        slug: official.slug,
        addedTenure: { id: row.id, officeId: row.officeId },
        unchangedPriorTenureIds: official.tenures.map((row) => row.id),
      };
    });
  }

  // ---------------------------------------------------------------- contracts

  private async resolveContractorForCreate(
    tx: Prisma.TransactionClient,
    actor: AuthPrincipal,
    body: CreateContractBody,
  ): Promise<string | null> {
    if (body.contractorId) {
      const contractor = await tx.contractor.findUnique({ where: { id: body.contractorId }, select: { id: true } });
      if (!contractor) throw new BadRequestException(`contractor "${body.contractorId}" does not exist`);
      return contractor.id;
    }
    if (!body.contractorName) return null;
    const slug = slugify(body.contractorName);
    const existing = await tx.contractor.upsert({
      where: { slug },
      create: {
        slug,
        name: body.contractorName,
        registeredName: body.contractorName,
        registrationIdentifier: body.contractorRegistrationIdentifier ?? null,
        verificationStatus: "OFFICIALLY_PUBLISHED",
      },
      update: {},
      select: { id: true },
    });
    return existing.id;
  }

  async createContract(actor: AuthPrincipal, body: CreateContractBody, meta: RequestMeta) {
    this.authorization.assertCanActOn(actor, "records:manage_data", {
      tier: null,
      stateId: body.stateId ?? null,
      lgaId: body.lgaId ?? null,
    });
    await this.assertGeoPair(body.stateId, body.lgaId, body.wardId);
    const entity = await this.prisma.institution.findUnique({ where: { id: body.procuringEntityId }, select: { id: true } });
    if (!entity) throw new BadRequestException(`procuring entity "${body.procuringEntityId}" does not exist`);
    if (body.ocid) {
      const byOcid = await this.prisma.contract.findUnique({ where: { ocid: body.ocid }, select: { id: true, slug: true } });
      if (byOcid) {
        throw new ConflictException(
          `a contract with OCID "${body.ocid}" already exists (${byOcid.slug}). This looks like a duplicate: edit the existing contract instead.`,
        );
      }
    }
    const slug = body.slug ?? slugify(body.title);
    const bySlug = await this.prisma.contract.findUnique({ where: { slug }, select: { id: true } });
    if (bySlug) {
      throw new ConflictException(`a contract with slug "${slug}" already exists. Pick a more specific slug or edit the existing contract.`);
    }
    if (body.awardValue) {
      const duplicate = await this.prisma.contract.findFirst({
        where: { title: body.title, procuringEntityId: body.procuringEntityId, awardValue: body.awardValue },
        select: { id: true, slug: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `a contract with this title, procuring entity and award amount already exists (${duplicate.slug}). Check whether this is the same contract before creating a second record.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const contractorId = await this.resolveContractorForCreate(tx, actor, body);
      const row = await tx.contract.create({
        data: {
          slug,
          title: body.title,
          ocid: body.ocid ?? null,
          sourceIdentifier: body.sourceIdentifier ?? body.tenderUrl ?? null,
          tenderId: body.tenderId ?? null,
          budgetLineId: body.budgetLineId ?? null,
          projectId: body.projectId ?? null,
          procuringEntityId: body.procuringEntityId,
          contractorId,
          awardValue: body.awardValue ?? null,
          currency: body.currency ?? "NGN",
          awardDate: body.awardDate ? new Date(`${body.awardDate}T00:00:00.000Z`) : null,
          status: body.status ?? "AWARDED",
          method: body.method ?? null,
          category: body.category ?? null,
          stateId: body.stateId ?? null,
          lgaId: body.lgaId ?? null,
          wardId: body.wardId ?? null,
          primarySourceRecordId: body.primarySourceRecordId ?? null,
          ...this.verifiedFields(actor, body.verificationStatus),
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "contract.create",
          resourceType: "CONTRACT",
          resourceId: row.id,
          newValue: {
            title: row.title,
            slug,
            ocid: row.ocid,
            awardValue: row.awardValue?.toString() ?? null,
            awardStageLabel: "award stage",
            currency: row.currency,
          },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, slug, title: row.title, href: `/contracts/${slug}` };
    });
  }

  async updateContract(actor: AuthPrincipal, id: string, body: UpdateContractBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "records:manage_data");
    const existing = await this.prisma.contract.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("contract not found");
    this.authorization.assertCanActOn(actor, "records:manage_data", {
      tier: null,
      stateId: body.stateId ?? existing.stateId,
      lgaId: body.lgaId ?? existing.lgaId,
    });
    if (body.verificationStatus && body.verificationStatus !== existing.verificationStatus) {
      this.authorization.assertPermission(actor, "verification:publish");
    }
    await this.assertGeoPair(body.stateId, body.lgaId, body.wardId);

    const previous = {
      title: existing.title,
      awardValue: existing.awardValue?.toString() ?? null,
      currency: existing.currency,
      status: existing.status,
      method: existing.method,
      category: existing.category,
      contractorId: existing.contractorId,
      verificationStatus: existing.verificationStatus,
    };
    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.awardValue !== undefined) data.awardValue = body.awardValue;
    if (body.currency !== undefined) data.currency = body.currency;
    if (body.awardDate !== undefined) data.awardDate = body.awardDate ? new Date(`${body.awardDate}T00:00:00.000Z`) : null;
    if (body.method !== undefined) data.method = body.method;
    if (body.category !== undefined) data.category = body.category;
    if (body.status !== undefined) data.status = body.status;
    if (body.contractorId !== undefined) data.contractorId = body.contractorId;
    if (body.procuringEntityId !== undefined) data.procuringEntityId = body.procuringEntityId;
    if (body.budgetLineId !== undefined) data.budgetLineId = body.budgetLineId;
    if (body.projectId !== undefined) data.projectId = body.projectId;
    if (body.stateId !== undefined) data.stateId = body.stateId;
    if (body.lgaId !== undefined) data.lgaId = body.lgaId;
    if (body.wardId !== undefined) data.wardId = body.wardId;
    if (body.verificationStatus !== undefined) {
      Object.assign(data, this.verifiedFields(actor, body.verificationStatus));
    }
    if (Object.keys(data).length === 0) throw new BadRequestException("nothing to update: change at least one field");

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.contract.update({ where: { id }, data: data as never });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "contract.update",
          resourceType: "CONTRACT",
          resourceId: id,
          previousValue: previous,
          newValue: {
            title: updated.title,
            awardValue: updated.awardValue?.toString() ?? null,
            currency: updated.currency,
            status: updated.status,
            slugUnchanged: updated.slug,
          },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id, slug: updated.slug, href: `/contracts/${updated.slug}` };
    });
  }

  // ----------------------------------------------------------------- projects

  async createProject(actor: AuthPrincipal, body: CreateProjectBody, meta: RequestMeta) {
    const permission = body.tier === "FEDERAL" ? "records:manage_data" : "records:manage_platform";
    const firstLocation = body.locations[0];
    this.authorization.assertCanActOn(actor, permission, {
      tier: body.tier,
      stateId: firstLocation.stateId,
      lgaId: firstLocation.lgaId ?? null,
    });
    for (const institutionId of [body.fundingInstitutionId, body.implementingInstitutionId]) {
      const institution = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { id: true } });
      if (!institution) throw new BadRequestException(`institution "${institutionId}" does not exist`);
    }
    if (body.sponsoringOfficialId) {
      const official = await this.prisma.official.findUnique({
        where: { id: body.sponsoringOfficialId },
        select: { id: true, fullName: true },
      });
      if (!official) throw new BadRequestException(`sponsoring official "${body.sponsoringOfficialId}" does not exist`);
    }
    for (const location of body.locations) {
      await this.assertGeoPair(location.stateId, location.lgaId, location.wardId);
      if (location.constituencyId) {
        const constituency = await this.prisma.constituency.findUnique({
          where: { id: location.constituencyId },
          select: { id: true, stateId: true },
        });
        if (!constituency) throw new BadRequestException(`constituency "${location.constituencyId}" does not exist`);
        if (constituency.stateId !== location.stateId) {
          throw new BadRequestException("the constituency does not belong to the location state");
        }
      }
    }
    const slug = body.slug ?? slugify(body.title);
    const bySlug = await this.prisma.project.findUnique({ where: { slug }, select: { id: true, title: true } });
    if (bySlug) {
      throw new ConflictException(
        `a project with slug "${slug}" already exists (${bySlug.title}). Project slugs are permanent, so this looks like a duplicate: edit the existing project instead.`,
      );
    }
    const duplicate = await this.prisma.project.findFirst({
      where: {
        title: body.title,
        fundingInstitutionId: body.fundingInstitutionId,
        ...(body.budgetYear ? { budgetYear: body.budgetYear } : {}),
      },
      select: { id: true, slug: true },
    });
    if (duplicate) {
      throw new ConflictException(
        `a project with this title already exists for this funding institution${body.budgetYear ? ` in budget year ${body.budgetYear}` : ""} (${duplicate.slug}). Check whether this is the same project before creating a second record.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const primary = body.locations.find((location) => location.isPrimary) ?? body.locations[0];
      const row = await tx.project.create({
        data: {
          slug,
          title: body.title,
          description: body.description ?? null,
          category: body.category ?? null,
          tier: body.tier as never,
          status: (body.status ?? "UNVERIFIED") as never,
          fundingInstitutionId: body.fundingInstitutionId,
          implementingInstitutionId: body.implementingInstitutionId,
          stateId: primary.stateId,
          lgaId: primary.lgaId ?? null,
          wardId: primary.wardId ?? null,
          budgetLineId: body.budgetLineId ?? null,
          budgetYear: body.budgetYear ?? null,
          budgetAmount: body.budgetAmount ?? null,
          contractAmount: body.contractAmount ?? null,
          startDate: body.startDate ? new Date(`${body.startDate}T00:00:00.000Z`) : null,
          expectedCompletionDate: body.expectedCompletionDate ? new Date(`${body.expectedCompletionDate}T00:00:00.000Z`) : null,
          actualCompletionDate: body.actualCompletionDate ? new Date(`${body.actualCompletionDate}T00:00:00.000Z`) : null,
          primarySourceRecordId: body.primarySourceRecordId ?? null,
          ...this.verifiedFields(actor, body.verificationStatus),
        },
      });
      for (const location of body.locations) {
        await tx.projectLocation.create({
          data: {
            projectId: row.id,
            stateId: location.stateId,
            lgaId: location.lgaId ?? null,
            wardId: location.wardId ?? null,
            constituencyId: location.constituencyId ?? null,
            locationLabel: location.locationLabel,
            isPrimary: location.isPrimary ?? location === primary,
            primarySourceRecordId: body.primarySourceRecordId ?? null,
            verificationStatus: row.verificationStatus,
            verifiedById: row.verifiedById,
            verifiedAt: row.verifiedAt,
          },
        });
      }
      if (body.sponsoringOfficialId) {
        await tx.projectAttribution.create({
          data: {
            projectId: row.id,
            officialId: body.sponsoringOfficialId,
            role: "SPONSOR",
            primarySourceRecordId: body.sponsoringEvidenceSourceRecordId,
            verificationStatus: row.verificationStatus,
            verifiedById: row.verifiedById,
            verifiedAt: row.verifiedAt,
          } as never,
        });
      }
      if (body.contractId) {
        const contract = await tx.contract.findUnique({ where: { id: body.contractId }, select: { id: true } });
        if (!contract) throw new BadRequestException(`contract "${body.contractId}" does not exist`);
        await tx.contract.update({ where: { id: body.contractId }, data: { projectId: row.id } });
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: "project.create",
          resourceType: "PROJECT",
          resourceId: row.id,
          newValue: {
            title: row.title,
            slug,
            tier: body.tier,
            // Stage-labelled amounts, stored separately and never merged.
            budgetAmount: body.budgetAmount ?? null,
            budgetStageLabel: "budget stage",
            contractAmount: body.contractAmount ?? null,
            contractStageLabel: "award stage",
            locationCount: body.locations.length,
          },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, slug, title: row.title, href: `/projects/${slug}` };
    });
  }

  // --------------------------------------------------------------- data sources

  private publicDataSource(row: Record<string, any>) {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      sourceType: row.sourceType,
      sourceUrl: row.baseUrl,
      governmentTier: row.governmentTier ?? null,
      dataCategory: row.dataCategory ?? null,
      collectionFrequency: row.collectionFrequency ?? row.updateSchedule ?? null,
      connectorKey: row.connectorKey ?? null,
      publisherInstitutionId: row.publisherInstitutionId ?? null,
      publisherName: row.publisherName,
      licenceName: row.licenceName ?? null,
      licenceUrl: row.licenceUrl ?? null,
      licenceNote: row.termsNotes ?? null,
      notes: row.coverageNotes ?? null,
      // Write-only credential handling: expose presence, never a value.
      hasCredentialReference: Boolean(row.credentialEnvRef),
      isActive: row.isActive,
    };
  }

  async createDataSource(actor: AuthPrincipal, body: CreateDataSourceBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "sources:configure");
    const slug = body.slug ?? slugify(body.sourceName);
    const bySlug = await this.prisma.dataSource.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (bySlug) {
      throw new ConflictException(`a data source with slug "${slug}" already exists (${bySlug.name}). Edit that source instead of creating a duplicate.`);
    }
    const byUrl = await this.prisma.dataSource.findFirst({
      where: { baseUrl: body.sourceUrl, dataCategory: body.dataCategory },
      select: { id: true, slug: true },
    });
    if (byUrl) {
      throw new ConflictException(
        `this data category is already collected from ${body.sourceUrl} (source ${byUrl.slug}). Check whether this is the same source before adding it again.`,
      );
    }
    if (body.publisherInstitutionId) {
      const publisher = await this.prisma.institution.findUnique({ where: { id: body.publisherInstitutionId }, select: { id: true } });
      if (!publisher) throw new BadRequestException(`publisher institution "${body.publisherInstitutionId}" does not exist`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.dataSource.create({
        data: {
          slug,
          name: body.sourceName,
          publisherInstitutionId: body.publisherInstitutionId ?? null,
          publisherName: body.publisherName ?? body.sourceName,
          sourceType: body.sourceType,
          baseUrl: body.sourceUrl,
          licenceName: body.licenceName ?? null,
          licenceUrl: body.licenceUrl ?? null,
          termsNotes: body.licenceNote ?? null,
          coverageNotes: body.notes ?? null,
          updateSchedule: body.collectionFrequency,
          governmentTier: body.governmentTier as never,
          dataCategory: body.dataCategory,
          collectionFrequency: body.collectionFrequency,
          connectorKey: body.connectorKey ?? null,
          credentialEnvRef: body.credentialEnvRef ?? null,
          isActive: body.isActive ?? true,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "data_source.create",
          resourceType: "DataSource",
          resourceId: row.id,
          newValue: {
            name: row.name,
            slug,
            sourceType: body.sourceType,
            sourceUrl: body.sourceUrl,
            governmentTier: body.governmentTier,
            dataCategory: body.dataCategory,
            collectionFrequency: body.collectionFrequency,
            connectorKey: row.connectorKey,
            hasCredentialReference: Boolean(row.credentialEnvRef),
          },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return this.publicDataSource(row as Record<string, any>);
    });
  }

  async updateDataSource(actor: AuthPrincipal, id: string, body: UpdateDataSourceBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "sources:configure");
    const existing = await this.prisma.dataSource.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("data source not found");
    if (body.isActive && !body.licenceNote && !body.licenceName && !existing.termsNotes && !existing.licenceName) {
      throw new BadRequestException("a licence note (or licence name) is required before a source can be active");
    }
    const data: Record<string, unknown> = {};
    if (body.sourceName !== undefined) data.name = body.sourceName;
    if (body.sourceType !== undefined) data.sourceType = body.sourceType;
    if (body.sourceUrl !== undefined) data.baseUrl = body.sourceUrl;
    if (body.governmentTier !== undefined) data.governmentTier = body.governmentTier;
    if (body.dataCategory !== undefined) data.dataCategory = body.dataCategory;
    if (body.collectionFrequency !== undefined) {
      data.collectionFrequency = body.collectionFrequency;
      data.updateSchedule = body.collectionFrequency;
    }
    if (body.connectorKey !== undefined) data.connectorKey = body.connectorKey;
    if (body.publisherInstitutionId !== undefined) data.publisherInstitutionId = body.publisherInstitutionId;
    if (body.publisherName !== undefined) data.publisherName = body.publisherName;
    if (body.licenceName !== undefined) data.licenceName = body.licenceName;
    if (body.licenceUrl !== undefined) data.licenceUrl = body.licenceUrl;
    if (body.licenceNote !== undefined) data.termsNotes = body.licenceNote;
    if (body.notes !== undefined) data.coverageNotes = body.notes;
    if (body.credentialEnvRef !== undefined) data.credentialEnvRef = body.credentialEnvRef;
    if (body.isActive !== undefined) data.isActive = body.isActive;
    if (Object.keys(data).length === 0) throw new BadRequestException("nothing to update: change at least one field");

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.dataSource.update({ where: { id }, data: data as never });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "data_source.update",
          resourceType: "DataSource",
          resourceId: id,
          previousValue: {
            name: existing.name,
            sourceType: existing.sourceType,
            sourceUrl: existing.baseUrl,
            governmentTier: existing.governmentTier ?? null,
            dataCategory: existing.dataCategory ?? null,
            collectionFrequency: existing.collectionFrequency ?? existing.updateSchedule ?? null,
            hasCredentialReference: Boolean(existing.credentialEnvRef),
          },
          newValue: {
            name: updated.name,
            sourceType: updated.sourceType,
            sourceUrl: updated.baseUrl,
            hasCredentialReference: Boolean(updated.credentialEnvRef),
            credentialRotated: body.credentialEnvRef !== undefined,
          },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return this.publicDataSource(updated as Record<string, any>);
    });
  }

  async listDataSources(actor: AuthPrincipal) {
    this.authorization.assertPermission(actor, "sources:view_health");
    const rows = await this.prisma.dataSource.findMany({ orderBy: { name: "asc" }, take: 200 });
    return rows.map((row) => this.publicDataSource(row as unknown as Record<string, any>));
  }

  // ----------------------------------------------------- categories and reports

  async createCategory(actor: AuthPrincipal, body: CreateCategoryBody, meta: RequestMeta) {
    if (!actor.roleKeys.includes("PLATFORM_ADMINISTRATOR") && !actor.roleKeys.includes("SUPER_ADMINISTRATOR")) {
      throw new ForbiddenException("only a Platform Administrator or Super Administrator may create categories");
    }
    const slug = body.slug ?? slugify(body.name);
    const existing = await this.prisma.category.findUnique({
      where: { family_slug: { family: body.family, slug } },
      select: { id: true, name: true },
    });
    if (existing) {
      throw new ConflictException(`a ${body.family} category with slug "${slug}" already exists (${existing.name})`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.category.create({ data: { name: body.name, slug, family: body.family } });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "category.create",
          resourceType: "Category",
          resourceId: row.id,
          newValue: { name: body.name, slug, family: body.family },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, name: row.name, slug, family: row.family };
    });
  }

  async listCategories(actor: AuthPrincipal, family?: string) {
    if (
      !this.authorization.hasAnyPermission(actor, [
        "records:manage_platform",
        "records:manage_data",
        "content:publish",
      ])
    ) {
      throw new ForbiddenException("this role may not view categories");
    }
    return this.prisma.category.findMany({
      where: family ? { family } : {},
      orderBy: [{ family: "asc" }, { name: "asc" }],
      take: 500,
    });
  }

  async createVerificationRequest(actor: AuthPrincipal, body: CreateVerificationRequestBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "moderation:assign");
    if (body.assigneeId) {
      const assignee = await this.prisma.user.findUnique({ where: { id: body.assigneeId }, select: { id: true } });
      if (!assignee) throw new BadRequestException(`assignee "${body.assigneeId}" is not an existing user`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.verificationRequest.create({
        data: {
          subjectType: body.subjectType,
          subjectId: body.subjectId,
          subjectLabel: body.subjectLabel ?? null,
          assigneeId: body.assigneeId ?? null,
          requestedById: actor.id,
          reason: body.reason,
          dueAt: body.dueAt ? new Date(body.dueAt) : null,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "verification_request.create",
          resourceType: "VerificationRequest",
          resourceId: row.id,
          newValue: { subjectType: body.subjectType, subjectId: body.subjectId, assigneeId: body.assigneeId ?? null },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, status: row.status, subjectType: row.subjectType, subjectId: row.subjectId };
    });
  }

  async listVerificationRequests(actor: AuthPrincipal, status?: string) {
    this.authorization.assertPermission(actor, "moderation:review");
    return this.prisma.verificationRequest.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        assignee: { select: { id: true, name: true } },
        requestedBy: { select: { id: true, name: true } },
      },
    });
  }

  async closeVerificationRequest(actor: AuthPrincipal, id: string, body: CloseVerificationRequestBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "moderation:assign");
    const existing = await this.prisma.verificationRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("verification request not found");
    if (existing.status === "CLOSED") throw new ConflictException("this verification request is already closed");
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.verificationRequest.update({
        where: { id },
        data: { status: "CLOSED", closedAt: new Date(), closedById: actor.id, closeNote: body.note ?? null },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "verification_request.close",
          resourceType: "VerificationRequest",
          resourceId: id,
          previousValue: { status: existing.status },
          newValue: { status: "CLOSED" },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id, status: updated.status };
    });
  }

  async createPublishedReport(actor: AuthPrincipal, body: CreatePublishedReportBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "content:publish");
    const slug = body.slug ?? slugify(body.title);
    const existing = await this.prisma.publishedReport.findUnique({ where: { slug }, select: { id: true, title: true } });
    if (existing) throw new ConflictException(`a published report with slug "${slug}" already exists (${existing.title})`);
    const publishing = body.status === "PUBLISHED";
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.publishedReport.create({
        data: {
          slug,
          title: body.title,
          summary: body.summary,
          body: body.body,
          methodologyNote: body.methodologyNote ?? null,
          coverageStatement: body.coverageStatement ?? null,
          relatedRefs: (body.relatedRecordRefs ?? []) as unknown as Prisma.InputJsonValue,
          status: publishing ? "PUBLISHED" : "DRAFT",
          authorId: actor.id,
          publishedAt: publishing ? new Date() : null,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: publishing ? "report.publish" : "report.create_draft",
          resourceType: "PublishedReport",
          resourceId: row.id,
          newValue: { title: row.title, slug, status: row.status },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, slug, status: row.status, href: `/published-reports/${slug}` };
    });
  }

  async publishReport(actor: AuthPrincipal, id: string, body: PublishReportBody, meta: RequestMeta) {
    this.authorization.assertPermission(actor, "content:publish");
    const existing = await this.prisma.publishedReport.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("published report not found");
    if (!existing.methodologyNote) {
      throw new BadRequestException("a methodology note is required before this report can publish");
    }
    if (!existing.coverageStatement) {
      throw new BadRequestException("a coverage statement is required before this report can publish");
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.publishedReport.update({
        where: { id },
        data: { status: "PUBLISHED", publishedAt: existing.publishedAt ?? new Date() },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "report.publish",
          resourceType: "PublishedReport",
          resourceId: id,
          previousValue: { status: existing.status },
          newValue: { status: "PUBLISHED" },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id, slug: updated.slug, status: updated.status };
    });
  }

  async listPublishedReports(actor: AuthPrincipal) {
    this.authorization.assertPermission(actor, "content:publish");
    return this.prisma.publishedReport.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  }

  /** Public list: published reports only, never drafts. */
  async listPublicReports() {
    const rows = await this.prisma.publishedReport.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: 50,
      select: {
        slug: true,
        title: true,
        summary: true,
        coverageStatement: true,
        publishedAt: true,
        relatedRefs: true,
      },
    });
    return rows.map((row) => ({ ...row, publishedAt: row.publishedAt?.toISOString() ?? null, href: `/published-reports/${row.slug}` }));
  }

  async getPublicReport(slug: string) {
    const row = await this.prisma.publishedReport.findFirst({
      where: { slug, status: "PUBLISHED" },
      select: {
        slug: true,
        title: true,
        summary: true,
        body: true,
        methodologyNote: true,
        coverageStatement: true,
        relatedRefs: true,
        publishedAt: true,
      },
    });
    if (!row) throw new NotFoundException("published report not found");
    return { ...row, publishedAt: row.publishedAt?.toISOString() ?? null };
  }
}

function row_dates(row: { startDate: Date; endDate: Date | null }): string {
  return `${row.startDate.toISOString().slice(0, 10)} to ${row.endDate?.toISOString().slice(0, 10) ?? "present"}`;
}
