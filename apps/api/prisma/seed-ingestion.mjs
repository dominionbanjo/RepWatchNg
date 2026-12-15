// Ingestion source seed (Stage 4). Idempotent: upserts the two federal
// data sources the connectors read, plus the MDA institution type the
// publisher resolves procuring entities and MDAs against. Licence notes
// stay explicit: live scheduled fetching waits for the per source
// licence and redistribution check (blueprint 07-connectors.md).

export async function seedIngestion(prisma) {
  const mdaType = await prisma.institutionType.upsert({
    where: { code: "MDA" },
    update: { name: "Ministry, department or agency" },
    create: { code: "MDA", name: "Ministry, department or agency" },
  });

  const sources = [
    {
      slug: "bpp-nocopo",
      name: "Bureau of Public Procurement NOCOPO",
      publisherName: "Bureau of Public Procurement",
      sourceType: "downloads",
      coverageNotes:
        "Federal procurement records in OCDS form (JSON, CSV and Excel downloads). Licence and redistribution check pending before live scheduled fetching; operator supplied downloads run through the same review gated pipeline.",
    },
    {
      slug: "budget-office",
      name: "Budget Office of the Federation",
      publisherName: "Budget Office of the Federation",
      sourceType: "documents",
      coverageNotes:
        "Federal appropriation acts, budget lines and quarterly implementation reports (PDF, Excel and CSV). Licence and redistribution check pending before live scheduled fetching; operator supplied documents run through the same review gated pipeline.",
    },
  ];

  for (const source of sources) {
    await prisma.dataSource.upsert({
      where: { slug: source.slug },
      update: { name: source.name, publisherName: source.publisherName, sourceType: source.sourceType, coverageNotes: source.coverageNotes },
      create: source,
    });
  }

  const [sourceCount] = await Promise.all([
    prisma.dataSource.count({ where: { slug: { in: sources.map((source) => source.slug) } } }),
  ]);
  if (sourceCount !== sources.length) {
    throw new Error(`ingestion seed counts mismatch: expected ${sources.length} federal sources, found ${sourceCount}`);
  }
  return { institutionTypes: 1, dataSources: sourceCount, mdaTypeId: mdaType.id };
}
