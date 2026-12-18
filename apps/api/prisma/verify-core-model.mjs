// Database-level verification for the Stage 2 core data model.
//
// Run against a migrated, seeded database:
//   DATABASE_URL=... node prisma/verify-core-model.mjs
//
// Proves the constraints Prisma alone cannot express: PostGIS geometry
// columns, tenure non-overlap, geography hierarchy triggers, money and
// verification CHECK constraints, exactly-one-recipient allocations,
// exactly-one-actor attributions, immutable originals, correction history
// append-only behaviour, and that editing a normalised record never alters
// its stored source record. Fixture rows are deleted again at the end
// (immutability triggers are disabled only for cleanup, then re-enabled).

import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const checks = [];
const created = {
  history: [], payments: [], amendments: [], commitments: [], attributions: [],
  evidence: [], locations: [], releases: [], expenditures: [], contracts: [],
  tenders: [], contractors: [], allocations: [], budgetLines: [], budgets: [],
  projects: [], tenures: [], affiliations: [], offices: [], officials: [],
  parties: [], profiles: [], institutions: [], institutionTypes: [],
  sourceRecords: [], snapshots: [], importJobs: [], dataSources: [],
  biographies: [], photographs: [], careerHistory: [], officeContacts: [],
};

function check(name, condition, detail = "") {
  checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
  if (!condition) throw new Error(`check failed: ${name} ${detail}`);
}

async function expectFailure(name, fn) {
  try {
    await fn();
  } catch (error) {
    check(name, true, String(error.message).split("\n")[0].slice(0, 160));
    return;
  }
  check(name, false, "statement unexpectedly succeeded");
}

async function cleanup() {
  const del = async (model, ids) => {
    if (ids.length > 0) await prisma[model].deleteMany({ where: { id: { in: ids } } });
  };
  try {
    await prisma.$executeRawUnsafe("ALTER TABLE source_records DISABLE TRIGGER source_records_immutable");
    await prisma.$executeRawUnsafe("ALTER TABLE source_snapshots DISABLE TRIGGER source_snapshots_immutable");
    await prisma.$executeRawUnsafe("ALTER TABLE transformation_history DISABLE TRIGGER transformation_history_immutable");
    await del("transformationHistory", created.history);
    await del("contractPayment", created.payments);
    await del("contractAmendment", created.amendments);
    await del("officialCommitment", created.commitments);
    await del("projectAttribution", created.attributions);
    await del("projectEvidence", created.evidence);
    await del("projectLocation", created.locations);
    await del("budgetRelease", created.releases);
    await del("expenditure", created.expenditures);
    await del("contract", created.contracts);
    await del("tender", created.tenders);
    await del("contractor", created.contractors);
    await del("allocation", created.allocations);
    await del("budgetLine", created.budgetLines);
    await del("budget", created.budgets);
    await del("project", created.projects);
    await del("officeTenure", created.tenures);
    await del("politicalAffiliation", created.affiliations);
    await del("office", created.offices);
    await del("publicOfficeContact", created.officeContacts);
    await del("publicCareerHistory", created.careerHistory);
    await del("photograph", created.photographs);
    await del("biography", created.biographies);
    await del("publicProfile", created.profiles);
    await del("official", created.officials);
    await del("politicalParty", created.parties);
    await del("institution", created.institutions);
    await del("institutionType", created.institutionTypes);
    await del("sourceRecord", created.sourceRecords);
    await del("sourceSnapshot", created.snapshots);
    await del("importJob", created.importJobs);
    await del("dataSource", created.dataSources);
  } finally {
    await prisma.$executeRawUnsafe("ALTER TABLE transformation_history ENABLE TRIGGER transformation_history_immutable");
    await prisma.$executeRawUnsafe("ALTER TABLE source_snapshots ENABLE TRIGGER source_snapshots_immutable");
    await prisma.$executeRawUnsafe("ALTER TABLE source_records ENABLE TRIGGER source_records_immutable");
  }
}

async function main() {
  // Seeded geography counts (run seed.mjs first).
  const [countries, states, fct, lgas, wards] = await Promise.all([
    prisma.country.count(), prisma.state.count(),
    prisma.state.count({ where: { isFederalCapital: true } }),
    prisma.lga.count(), prisma.ward.count(),
  ]);
  check("seeded geography counts are 1 / 37 (incl. 1 FCT) / 774 / 8799",
    countries === 1 && states === 37 && fct === 1 && lgas === 774 && wards === 8799,
    `${countries}/${states}/${lgas}/${wards}`);

  // PostGIS geometry columns exist with the right type and SRID.
  const geomCols = await prisma.$queryRaw`
    SELECT f_table_name, f_geometry_column, type, srid FROM geometry_columns
    WHERE (f_table_name = 'boundaries' AND f_geometry_column = 'geo')
       OR (f_table_name = 'project_locations' AND f_geometry_column = 'geo')`;
  const boundaryGeom = geomCols.find((row) => row.f_table_name === "boundaries");
  const pointGeom = geomCols.find((row) => row.f_table_name === "project_locations");
  check("boundaries.geo is MultiPolygon SRID 4326",
    boundaryGeom && String(boundaryGeom.type).toUpperCase() === "MULTIPOLYGON" && boundaryGeom.srid === 4326,
    JSON.stringify(boundaryGeom));
  check("project_locations.geo is Point SRID 4326",
    pointGeom && String(pointGeom.type).toUpperCase() === "POINT" && pointGeom.srid === 4326,
    JSON.stringify(pointGeom));
  const gistIndexes = await prisma.$queryRaw`
    SELECT tablename, indexname FROM pg_indexes
    WHERE indexname IN ('boundaries_geo_gist_idx', 'project_locations_geo_gist_idx')`;
  check("GiST indexes exist on both geometry columns", gistIndexes.length === 2,
    JSON.stringify(gistIndexes));
  const enumValues = await prisma.$queryRaw`
    SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'VerificationStatus' ORDER BY enumsortorder`;
  check("VerificationStatus enum has exactly the three reader states",
    enumValues.map((row) => row.enumlabel).join(",")
      === "OFFICIALLY_PUBLISHED,INDEPENDENTLY_VERIFIED,COMMUNITY_REPORTED",
    JSON.stringify(enumValues));

  const abia = await prisma.state.findFirstOrThrow({ where: { slug: "abia" } });
  const lagos = await prisma.state.findFirstOrThrow({ where: { slug: "lagos" } });
  const abaNorth = await prisma.lga.findFirstOrThrow({ where: { stateId: abia.id, slug: "aba-north" } });
  const ikeja = await prisma.lga.findFirstOrThrow({ where: { stateId: lagos.id, slug: "ikeja" } });

  // Provenance fixtures: data source, import job, snapshot, source record.
  const dataSource = await prisma.dataSource.create({
    data: {
      slug: "verify-core-model", name: "Verify Core Model Source",
      publisherName: "Verify Publisher", sourceType: "API",
      baseUrl: "https://example.gov.ng", licenceName: "CC BY 4.0",
      licenceUrl: "https://example.gov.ng/licence", updateSchedule: "daily",
    },
  });
  created.dataSources.push(dataSource.id);
  const importJob = await prisma.importJob.create({
    data: {
      dataSourceId: dataSource.id, connectorKey: "verify", extractionMethod: "api_fetch",
      sourceUrl: "https://example.gov.ng/contract.json", status: "SUCCEEDED",
      counts: { fetched: 1, created: 1 },
      contentHash: createHash("sha256").update("verify-original-document").digest("hex"),
      transformVersion: "verify-1",
    },
  });
  created.importJobs.push(importJob.id);
  const snapshotHash = createHash("sha256").update("verify-original-document").digest("hex");
  const snapshotData = {
    id: "verify-snapshot-1",
    importJobId: importJob.id, dataSourceId: dataSource.id,
    storageKey: `sources/${dataSource.id}/verify-snapshot-1/${snapshotHash}-contract.json`,
    sourceUrl: "https://example.gov.ng/contract.json", documentName: "contract.json",
    mimeType: "application/json", byteSize: 25, contentHash: snapshotHash,
    publishingInstitutionName: "Verify Publisher", extractionMethod: "api_fetch",
    publicationDate: new Date("2026-01-10"), importedAt: new Date("2026-02-01T09:00:00Z"),
  };
  const snapshot = await prisma.sourceSnapshot.upsert({
    where: { dataSourceId_contentHash: { dataSourceId: dataSource.id, contentHash: snapshotHash } },
    update: {}, create: snapshotData,
  });
  created.snapshots.push(snapshot.id);
  const snapshotAgain = await prisma.sourceSnapshot.upsert({
    where: { dataSourceId_contentHash: { dataSourceId: dataSource.id, contentHash: snapshotHash } },
    update: {}, create: snapshotData,
  });
  check("re-importing identical content reuses one snapshot (no duplicate)",
    snapshotAgain.id === snapshot.id);

  const rawPayload = { ocid: "ocds-verify-1", awardValue: "500000000.00" };
  const sourceRecord = await prisma.sourceRecord.create({
    data: {
      dataSourceId: dataSource.id, sourceSnapshotId: snapshot.id, importJobId: importJob.id,
      originalSourceIdentifier: "ocds-verify-1", rawPayload,
      contentHash: createHash("sha256").update(JSON.stringify(rawPayload)).digest("hex"),
      extractionMethod: "api_fetch",
    },
  });
  created.sourceRecords.push(sourceRecord.id);
  const sourceRecordId = sourceRecord.id;
  const OFFICIALLY = "OFFICIALLY_PUBLISHED";

  // Institutions: funding institution differs from implementing agency.
  const type = await prisma.institutionType.create({
    data: { code: "VERIFY_TYPE", name: "Verify Type" },
  });
  created.institutionTypes.push(type.id);
  const mkInstitution = (slug, name) => prisma.institution.create({
    data: {
      slug, name, typeId: type.id, tier: "FEDERAL",
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  const funder = await mkInstitution("verify-funder", "Verify Funder");
  const implementer = await mkInstitution("verify-implementer", "Verify Implementer");
  created.institutions.push(funder.id, implementer.id);

  const officialA = await prisma.official.create({
    data: { slug: "verify-official-a", fullName: "Verify Official A", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  const officialB = await prisma.official.create({
    data: { slug: "verify-official-b", fullName: "Verify Official B", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.officials.push(officialA.id, officialB.id);

  const office = await prisma.office.create({
    data: {
      title: "Verify Governor", slug: "verify-governor", tier: "STATE", level: "EXECUTIVE",
      institutionId: funder.id, stateId: abia.id,
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  created.offices.push(office.id);

  // Two tenures coexist; the newer insert leaves the previous row unchanged.
  const tenure1 = await prisma.officeTenure.create({
    data: {
      officialId: officialA.id, officeId: office.id,
      startDate: new Date("2020-01-01"), endDate: new Date("2023-12-31"),
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  created.tenures.push(tenure1.id);
  const tenure2 = await prisma.officeTenure.create({
    data: {
      officialId: officialB.id, officeId: office.id, startDate: new Date("2024-01-01"),
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  created.tenures.push(tenure2.id);
  const tenure1After = await prisma.officeTenure.findUniqueOrThrow({ where: { id: tenure1.id } });
  check("two tenures for one office coexist and the old row is unchanged",
    tenure1After.officialId === officialA.id && tenure1After.endDate.toISOString().startsWith("2023-12-31"));
  await expectFailure("overlapping tenure for the same office is rejected by the database", () =>
    prisma.officeTenure.create({
      data: {
        officialId: officialA.id, officeId: office.id, startDate: new Date("2022-06-01"),
        verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
      },
    }));

  // The same official may hold the same office in two separate terms.
  const office2 = await prisma.office.create({
    data: {
      title: "Verify Deputy", slug: "verify-deputy", tier: "STATE", level: "EXECUTIVE",
      institutionId: funder.id, stateId: abia.id,
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  created.offices.push(office2.id);
  const term1 = await prisma.officeTenure.create({
    data: { officialId: officialA.id, officeId: office2.id, startDate: new Date("2015-01-01"), endDate: new Date("2018-12-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  const term2 = await prisma.officeTenure.create({
    data: { officialId: officialA.id, officeId: office2.id, startDate: new Date("2020-01-01"), endDate: new Date("2023-12-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.tenures.push(term1.id, term2.id);
  check("same official holds same office in two non-overlapping terms", term1.id !== term2.id);

  // Effective-dated party affiliations coexist per period.
  const party = await prisma.politicalParty.create({
    data: { name: "Verify Party", slug: "verify-party", abbreviation: "VP", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.parties.push(party.id);
  const aff1 = await prisma.politicalAffiliation.create({
    data: { officialId: officialA.id, partyId: party.id, startDate: new Date("2019-01-01"), endDate: new Date("2022-12-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  const aff2 = await prisma.politicalAffiliation.create({
    data: { officialId: officialA.id, partyId: party.id, startDate: new Date("2023-01-01"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.affiliations.push(aff1.id, aff2.id);
  const affiliationRows = await prisma.politicalAffiliation.findMany({ where: { officialId: officialA.id }, orderBy: { startDate: "asc" } });
  check("party history is effective-dated with both periods stored", affiliationRows.length === 2);

  // Project: funding differs from implementing; hierarchy trigger enforced.
  const project = await prisma.project.create({
    data: {
      slug: "verify-project", title: "Verify Project", tier: "STATE", status: "ONGOING",
      fundingInstitutionId: funder.id, implementingInstitutionId: implementer.id,
      stateId: abia.id, lgaId: abaNorth.id,
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  created.projects.push(project.id);
  check("project accepts funding institution different from implementing agency",
    project.fundingInstitutionId === funder.id && project.implementingInstitutionId === implementer.id);
  await expectFailure("project with LGA outside its state is rejected", () =>
    prisma.project.create({
      data: {
        slug: "verify-project-bad-geo", title: "Bad Geo", tier: "STATE",
        fundingInstitutionId: funder.id, implementingInstitutionId: implementer.id,
        stateId: abia.id, lgaId: ikeja.id,
        verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
      },
    }));
  const abaWard = await prisma.ward.findFirstOrThrow({ where: { lgaId: abaNorth.id } });
  const ikejaWard = await prisma.ward.findFirstOrThrow({ where: { lgaId: ikeja.id } });
  await expectFailure("project with ward outside its LGA is rejected", () =>
    prisma.project.create({
      data: {
        slug: "verify-project-bad-ward", title: "Bad Ward", tier: "STATE",
        fundingInstitutionId: funder.id, implementingInstitutionId: implementer.id,
        stateId: abia.id, lgaId: abaNorth.id, wardId: ikejaWard.id,
        verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
      },
    }));
  await expectFailure("project location with ward outside its LGA is rejected", () =>
    prisma.projectLocation.create({
      data: { projectId: project.id, stateId: lagos.id, lgaId: ikeja.id, wardId: abaWard.id, locationLabel: "Bad ward site", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
    }));

  const loc1 = await prisma.projectLocation.create({
    data: { projectId: project.id, stateId: abia.id, lgaId: abaNorth.id, locationLabel: "Site one", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  const loc2 = await prisma.projectLocation.create({
    data: { projectId: project.id, stateId: lagos.id, lgaId: ikeja.id, locationLabel: "Site two", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.locations.push(loc1.id, loc2.id);
  const locations = await prisma.projectLocation.findMany({ where: { projectId: project.id } });
  check("project stores multiple locations across LGAs", locations.length === 2);

  const evidence = await prisma.projectEvidence.create({
    data: { projectId: project.id, evidenceType: "PHOTO", storageKey: "verify/photo-1.jpg", capturedAt: new Date("2026-03-01"), verificationStatus: "COMMUNITY_REPORTED", primarySourceRecordId: sourceRecordId },
  });
  created.evidence.push(evidence.id);
  const projectAfterEvidence = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
  check("inserting evidence does not change project status", projectAfterEvidence.status === "ONGOING");
  const evidence2 = await prisma.projectEvidence.create({
    data: { projectId: project.id, evidenceType: "INSPECTION_REPORT", storageKey: "verify/report-1.pdf", capturedAt: new Date("2026-01-15"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.evidence.push(evidence2.id);
  const evidenceRows = await prisma.projectEvidence.findMany({ where: { projectId: project.id }, orderBy: { capturedAt: "asc" } });
  check("multiple typed evidence rows are stored and ordered by captured_at",
    evidenceRows.length === 2 && evidenceRows[0].evidenceType === "INSPECTION_REPORT" && evidenceRows[1].evidenceType === "PHOTO");

  const attribution = await prisma.projectAttribution.create({
    data: { projectId: project.id, role: "SPONSOR", officialId: officialA.id, officeTenureId: tenure1.id, evidenceNote: "Announced at commissioning", primarySourceRecordId: sourceRecordId, verificationStatus: OFFICIALLY },
  });
  created.attributions.push(attribution.id);
  await expectFailure("attribution naming both official and institution is rejected", () =>
    prisma.projectAttribution.create({
      data: { projectId: project.id, role: "OVERSIGHT", officialId: officialA.id, institutionId: funder.id, primarySourceRecordId: sourceRecordId, verificationStatus: OFFICIALLY },
    }));
  await expectFailure("attribution naming neither official nor institution is rejected", () =>
    prisma.projectAttribution.create({
      data: { projectId: project.id, role: "OVERSIGHT", primarySourceRecordId: sourceRecordId, verificationStatus: OFFICIALLY },
    }));

  const commitment = await prisma.officialCommitment.create({
    data: { officialId: officialB.id, projectId: project.id, commitmentText: "Complete the road by December", commitmentDate: new Date("2026-02-01"), status: "PROMISED", primarySourceRecordId: sourceRecordId, verificationStatus: OFFICIALLY },
  });
  created.commitments.push(commitment.id);
  check("commitment stored against official and project with source record", commitment.officialId === officialB.id);

  // Finance: distinct stage values on one budget line.
  const budget = await prisma.budget.create({
    data: { institutionId: funder.id, tier: "STATE", fiscalYear: 2026, title: "Verify Budget 2026", proposedAmount: "100.00", approvedAmount: "200.00", revisedAmount: "250.00", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.budgets.push(budget.id);
  const line = await prisma.budgetLine.create({
    data: {
      budgetId: budget.id, institutionId: funder.id, budgetCode: "VERIFY-001",
      description: "Verify road line", stateId: abia.id, lgaId: abaNorth.id,
      proposedAmount: "100.00", approvedAmount: "200.00", revisedAmount: "250.00",
      verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId,
    },
  });
  created.budgetLines.push(line.id);
  const release = await prisma.budgetRelease.create({
    data: { budgetLineId: line.id, amount: "50.00", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-06-30"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  const expenditure = await prisma.expenditure.create({
    data: { budgetLineId: line.id, kind: "CAPITAL", amount: "40.00", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-12-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.releases.push(release.id);
  created.expenditures.push(expenditure.id);
  await expectFailure("negative money figure is rejected", () =>
    prisma.budgetLine.create({
      data: { budgetId: budget.id, institutionId: funder.id, budgetCode: "VERIFY-NEG", description: "Negative", proposedAmount: "-1.00", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
    }));
  await expectFailure("duplicate budget code within one budget is rejected", () =>
    prisma.budgetLine.create({
      data: { budgetId: budget.id, institutionId: funder.id, budgetCode: "VERIFY-001", description: "Duplicate code", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
    }));
  await expectFailure("insert without verification_status fails (NOT NULL, no default)", () =>
    prisma.$executeRawUnsafe(
      `INSERT INTO budget_lines (id, budget_id, institution_id, description, currency, created_at, updated_at)
       VALUES ('verify-raw-1', $1, $2, 'No status', 'NGN', now(), now())`,
      budget.id, funder.id,
    ));
  await expectFailure("INDEPENDENTLY_VERIFIED without verifier is rejected", () =>
    prisma.budgetLine.create({
      data: { budgetId: budget.id, institutionId: funder.id, budgetCode: "VERIFY-VER", description: "No verifier", verificationStatus: "INDEPENDENTLY_VERIFIED", primarySourceRecordId: sourceRecordId },
    }));

  const verifiedLine = await prisma.budgetLine.create({
    data: { budgetId: budget.id, institutionId: funder.id, budgetCode: "VERIFY-VEROK", description: "Verified line", verificationStatus: "INDEPENDENTLY_VERIFIED", verifiedById: "verifier-1", verifiedAt: new Date("2026-03-01"), primarySourceRecordId: sourceRecordId },
  });
  created.budgetLines.push(verifiedLine.id);
  check("INDEPENDENTLY_VERIFIED with verifier and date is accepted", verifiedLine.verificationStatus === "INDEPENDENTLY_VERIFIED");

  const allocation = await prisma.allocation.create({
    data: { tier: "STATE", stateId: abia.id, amount: "999.00", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-01-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.allocations.push(allocation.id);
  await expectFailure("allocation with two recipients is rejected", () =>
    prisma.allocation.create({
      data: { tier: "STATE", stateId: abia.id, lgaId: abaNorth.id, amount: "1.00", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-01-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
    }));

  // Procurement: award value separate; amendment never overwrites it.
  const contractor = await prisma.contractor.create({
    data: { slug: "verify-contractor", name: "Verify Contractor Ltd", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.contractors.push(contractor.id);
  const tender = await prisma.tender.create({
    data: { title: "Verify tender", ocid: "ocds-verify-tender-1", procuringEntityId: funder.id, estimatedValue: "600000000.00", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.tenders.push(tender.id);
  const contract = await prisma.contract.create({
    data: {
      slug: "verify-contract", title: "Verify contract", ocid: "ocds-verify-1",
      tenderId: tender.id, budgetLineId: line.id, procuringEntityId: funder.id,
      contractorId: contractor.id, projectId: project.id, awardValue: "500000000.00",
      awardDate: new Date("2026-02-01"), verificationStatus: OFFICIALLY,
      primarySourceRecordId: sourceRecordId,
    },
  });
  created.contracts.push(contract.id);
  const payment = await prisma.contractPayment.create({
    data: { contractId: contract.id, amount: "123.00", paymentDate: new Date("2026-03-01"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.payments.push(payment.id);
  const amendment = await prisma.contractAmendment.create({
    data: { contractId: contract.id, valueDelta: "200000000.00", resultingValue: "700000000.00", reason: "Published variation", amendmentDate: new Date("2026-04-01"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.amendments.push(amendment.id);
  const contractAfter = await prisma.contract.findUniqueOrThrow({ where: { id: contract.id } });
  check("amendment leaves original award_value unchanged",
    contractAfter.awardValue.toString() === "500000000");

  // Editing the normalised contract never alters the source record.
  await prisma.contract.update({ where: { id: contract.id }, data: { awardValue: "700000000.00" } });
  const sourceAfter = await prisma.sourceRecord.findUniqueOrThrow({ where: { id: sourceRecordId } });
  check("editing a normalised value never alters the stored source record",
    sourceAfter.contentHash === sourceRecord.contentHash
      && JSON.stringify(sourceAfter.rawPayload) === JSON.stringify(rawPayload));

  // Originals are immutable through the application role.
  await expectFailure("UPDATE on source_records is rejected by trigger", () =>
    prisma.$executeRawUnsafe(`UPDATE source_records SET extraction_method = 'tampered' WHERE id = $1`, sourceRecordId));
  await expectFailure("DELETE on source_snapshots is rejected by trigger", () =>
    prisma.$executeRawUnsafe(`DELETE FROM source_snapshots WHERE id = $1`, snapshot.id));
  const sourceFinal = await prisma.sourceRecord.findUniqueOrThrow({ where: { id: sourceRecordId } });
  check("source record hash still verifies after rejected writes",
    sourceFinal.contentHash === sourceRecord.contentHash);

  // Bogus provenance FK is rejected.
  await expectFailure("primary_source_record_id FK rejects a non-existent source record", () =>
    prisma.project.create({
      data: {
        slug: "verify-project-bad-source", title: "Bad Source", tier: "STATE",
        fundingInstitutionId: funder.id, implementingInstitutionId: implementer.id,
        verificationStatus: OFFICIALLY, primarySourceRecordId: "no-such-source-record",
      },
    }));

  // Ward hierarchy trigger.
  await expectFailure("ward whose stateId disagrees with its LGA is rejected", () =>
    prisma.ward.create({
      data: { lgaId: abaNorth.id, stateId: lagos.id, name: "Verify Bad Ward", slug: "verify-bad-ward", sourceCode: "VERIFYBADWARD" },
    }));

  // Boundary must belong to exactly one geography level.
  await expectFailure("boundary with two owners is rejected", () =>
    prisma.$executeRawUnsafe(
      `INSERT INTO boundaries (id, kind, state_id, lga_id, created_at, updated_at)
       VALUES ('verify-boundary-bad', 'STATE', $1, $2, now(), now())`,
      abia.id, abaNorth.id,
    ));

  // Correction history is append-only with reason, previous and new values.
  const history = await prisma.transformationHistory.create({
    data: {
      normalisedEntityType: "contract", normalisedEntityId: contract.id,
      sourceRecordId, importJobId: importJob.id, eventType: "CORRECTED",
      fieldName: "awardValue", previousValue: "500000000.00", newValue: "700000000.00",
      reason: "Published corrigendum", actorType: "user", actorId: "moderator-1",
      actorLabel: "Verification Moderator", transformVersion: "verify-1",
    },
  });
  created.history.push(history.id);
  check("correction history records field, previous value, new value, actor and reason",
    history.fieldName === "awardValue" && history.reason === "Published corrigendum");
  await expectFailure("UPDATE on transformation_history is rejected by trigger", () =>
    prisma.$executeRawUnsafe(`UPDATE transformation_history SET reason = 'tampered' WHERE id = $1`, history.id));

  // Section 19.7 public profile modules FK to officials; contacts are public only.
  const profile = await prisma.publicProfile.create({
    data: { officialId: officialA.id, profession: "Verify Profession", officialWebsiteUrl: "https://example.gov.ng/official", verifiedSocials: { x: "@verify" }, verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.profiles.push(profile.id);
  const biography = await prisma.biography.create({
    data: { officialId: officialA.id, body: "Verify biography body.", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.biographies.push(biography.id);
  const photograph = await prisma.photograph.create({
    data: { officialId: officialA.id, storageKey: "verify/official-a.jpg", caption: "Official portrait", credit: "Verify Photographer", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.photographs.push(photograph.id);
  const career = await prisma.publicCareerHistory.create({
    data: { officialId: officialA.id, title: "Verify earlier role", startDate: new Date("2010-01-01"), endDate: new Date("2014-12-31"), verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.careerHistory.push(career.id);
  const contact = await prisma.publicOfficeContact.create({
    data: { officialId: officialA.id, contactType: "OFFICIAL_EMAIL", contactValue: "office@example.gov.ng", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
  });
  created.officeContacts.push(contact.id);
  check("profile modules (profile, biography, photograph, career, public contact) store against an official",
    profile.officialId === officialA.id && contact.contactType === "OFFICIAL_EMAIL");
  await expectFailure("public contact for a non-existent official is rejected by FK", () =>
    prisma.publicOfficeContact.create({
      data: { officialId: "no-such-official", contactType: "WEBSITE", contactValue: "https://example.gov.ng", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
    }));

  // Institution rename keeps id and slug, former name kept as alias.
  const beforeRename = await prisma.institution.findUniqueOrThrow({ where: { id: implementer.id } });
  const renamed = await prisma.institution.update({
    where: { id: implementer.id },
    data: { name: "Verify Implementer Renamed", formerNames: [...beforeRename.formerNames, beforeRename.name] },
  });
  check("institution rename keeps id and slug with former name alias",
    renamed.id === beforeRename.id && renamed.slug === beforeRename.slug
      && renamed.formerNames.includes("Verify Implementer"));
  await expectFailure("duplicate institution slug is rejected", () =>
    prisma.institution.create({
      data: { slug: "verify-funder", name: "Duplicate Slug Institution", typeId: type.id, tier: "FEDERAL", verificationStatus: OFFICIALLY, primarySourceRecordId: sourceRecordId },
    }));

  // Optional object-storage round trip when S3 env vars are configured:
  // the original file comes back byte identical under the snapshot key.
  if (process.env.S3_ENDPOINT) {
    const { S3Client, PutObjectCommand, GetObjectCommand } = await import("@aws-sdk/client-s3");
    const s3 = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION || "us-east-1",
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID || "repwatch_admin",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "repwatch_local_dev_minio",
      },
    });
    const bucket = process.env.S3_SOURCE_DOCUMENTS_BUCKET || "repwatch-source-documents";
    const body = Buffer.from("verify-original-document");
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: snapshot.storageKey, Body: body, ContentType: "application/json" }));
    const fetched = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: snapshot.storageKey }));
    const fetchedBytes = Buffer.from(await fetched.Body.transformToByteArray());
    check("original file retrievable from object storage by snapshot key, hash matches",
      createHash("sha256").update(fetchedBytes).digest("hex") === snapshotHash
        && fetchedBytes.equals(body));
  } else {
    console.log("SKIP object-storage round trip (S3_ENDPOINT not set)");
  }

  console.log(`\nAll ${checks.length} database checks passed.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
      console.log("fixture cleanup done");
    } catch (error) {
      console.error("cleanup failed", error);
      process.exitCode = 1;
    }
    await prisma.$disconnect();
  });
