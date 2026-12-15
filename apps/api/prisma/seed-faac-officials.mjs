// FAAC, LGA and officials source seed (Stage 5). Idempotent: upserts the
// data sources the Stage 5 connectors read and the institution types the
// publisher resolves councils, ministries and legislatures against.
// Licence notes stay explicit: live scheduled fetching waits for the per
// source licence and redistribution check (blueprint 07-connectors.md and
// decision D-03). No allocation figures and no officials are seeded here:
// figures and profiles only enter through reviewed imports.

export async function seedFaacOfficials(prisma) {
  const institutionTypes = [
    { code: "MINISTRY", name: "Ministry" },
    { code: "DEPARTMENT", name: "Department" },
    { code: "AGENCY", name: "Agency" },
    { code: "COUNCIL", name: "Local government council" },
    { code: "LEGISLATURE", name: "Legislature" },
    { code: "MDA", name: "Ministry, department or agency" },
  ];
  for (const type of institutionTypes) {
    await prisma.institutionType.upsert({
      where: { code: type.code },
      update: { name: type.name },
      create: type,
    });
  }

  const sources = [
    {
      slug: "nbs-faac",
      name: "National Bureau of Statistics FAAC reports",
      publisherName: "National Bureau of Statistics",
      sourceType: "documents",
      coverageNotes:
        "FAAC allocation publications and state and local government financial statistics (PDF, Excel, CSV; API only after verification, decision D-03). Maps to Allocation rows per tier, state and LGA with reporting period. Licence and redistribution check pending before live scheduled fetching; operator supplied documents run through the same review gated pipeline.",
    },
    {
      slug: "oagf-faac",
      name: "Office of the Accountant-General of the Federation FAAC",
      publisherName: "Office of the Accountant-General of the Federation",
      sourceType: "documents",
      coverageNotes:
        "Federation Account Allocation Committee disbursement reporting used to cross-check NBS FAAC tables (PDF, Excel, CSV). Allocations carry tier, period, amount and source and are never presented as a project budget. Licence and redistribution check pending before live scheduled fetching.",
    },
    {
      slug: "lga-portal",
      name: "Local Governance Accountability Portal",
      publisherName: "Local Governance Accountability Portal",
      sourceType: "structured data",
      coverageNotes:
        "774 LGA profiles, historical FAAC allocations, LGA officials and council information. Secondary aggregator, not the publishing government: its officials import as COMMUNITY_REPORTED until cross-checked against an official source, and LGA matching is by state plus slug or source code against the seeded geography, never by name alone.",
    },
    {
      slug: "inec-nass-officials",
      name: "INEC, National Assembly and state records (elected officials)",
      publisherName: "INEC, National Assembly and state records",
      sourceType: "structured data",
      coverageNotes:
        "Elected officials and institutions from INEC, National Assembly and state assembly records, with a source reference and last verified date stored on every profile. Covers senators, House members, governors, assembly members and local officials. Unverified entries stay out of the public directory.",
    },
  ];

  for (const source of sources) {
    await prisma.dataSource.upsert({
      where: { slug: source.slug },
      update: { name: source.name, publisherName: source.publisherName, sourceType: source.sourceType, coverageNotes: source.coverageNotes },
      create: source,
    });
  }

  const [sourceCount, typeCount] = await Promise.all([
    prisma.dataSource.count({ where: { slug: { in: sources.map((source) => source.slug) } } }),
    prisma.institutionType.count({ where: { code: { in: institutionTypes.map((type) => type.code) } } }),
  ]);
  if (sourceCount !== sources.length) {
    throw new Error(`FAAC and officials seed counts mismatch: expected ${sources.length} sources, found ${sourceCount}`);
  }
  if (typeCount !== institutionTypes.length) {
    throw new Error(`FAAC and officials seed counts mismatch: expected ${institutionTypes.length} institution types, found ${typeCount}`);
  }
  return { institutionTypes: typeCount, dataSources: sourceCount };
}
