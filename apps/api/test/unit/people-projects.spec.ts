import {
  createOfficialActivitySchema,
  createPublicLocationSchema,
  isPrivateOfficialFieldKey,
} from "@repwatch/shared";
import { groupRepresentatives } from "../../src/modules/explorer/explorer-shaping";
import {
  appointmentKindForTitle,
  canRecordAbandoned,
  isAppointedOfficeTitle,
  isPublicActivity,
  missingEvidenceForProject,
  projectStatusEvidence,
  representationFromTenures,
  representativeLevels,
  roleSeparationFromAttributions,
} from "../../src/modules/people/people-shaping";

describe("appointed versus elected offices", () => {
  it("classifies appointed offices from their titles", () => {
    expect(isAppointedOfficeTitle("Minister of Works")).toBe(true);
    expect(isAppointedOfficeTitle("Permanent Secretary, Ministry of Health")).toBe(true);
    expect(isAppointedOfficeTitle("Director-General, Agency for Example")).toBe(true);
    expect(isAppointedOfficeTitle("Council Administrator")).toBe(true);
    expect(appointmentKindForTitle("Minister of Works")).toBe("APPOINTED");
  });

  it("keeps elected offices elected, including deputies", () => {
    expect(appointmentKindForTitle("Governor of Lagos State")).toBe("ELECTED");
    expect(appointmentKindForTitle("Deputy Governor")).toBe("ELECTED");
    expect(appointmentKindForTitle("Senator, Lagos West")).toBe("ELECTED");
    expect(appointmentKindForTitle("LGA Chairman")).toBe("ELECTED");
    expect(appointmentKindForTitle("Ward Councillor")).toBe("ELECTED");
  });

  it("shows each tenure of a person with several appointments", () => {
    const titles = ["State Assembly Member", "Minister of Works", "Permanent Secretary"];
    expect(titles.map(appointmentKindForTitle)).toEqual(["ELECTED", "APPOINTED", "APPOINTED"]);
  });
});

describe("representation areas", () => {
  it("separates senatorial district, federal and state constituencies and LGA coverage", () => {
    const representation = representationFromTenures([
      {
        constituency: { name: "Lagos West", slug: "lagos-west", kind: "SENATORIAL_DISTRICT" },
        lga: { name: "Ikeja", slug: "ikeja" },
        state: { name: "Lagos", slug: "lagos", code: "NG001" },
        isCurrent: true,
      },
      {
        constituency: { name: "Ikeja Federal", slug: "ikeja-federal", kind: "FEDERAL" },
        lga: { name: "Ikeja", slug: "ikeja" },
        state: { name: "Lagos", slug: "lagos", code: "NG001" },
        isCurrent: true,
      },
      {
        constituency: { name: "Old State Seat", slug: "old-state-seat", kind: "STATE" },
        lga: null,
        state: { name: "Lagos", slug: "lagos", code: "NG001" },
        isCurrent: false,
      },
    ]);
    expect(representation.senatorialDistricts.map((c) => c.name)).toEqual(["Lagos West"]);
    expect(representation.federalConstituencies.map((c) => c.name)).toEqual(["Ikeja Federal"]);
    expect(representation.lgaCoverage.map((l) => l.name)).toEqual(["Ikeja"]);
  });
});

describe("role separation on a senator profile", () => {
  it("separates legislator sponsorship, budget owner institution and implementing agency", () => {
    const roles = roleSeparationFromAttributions([
      {
        role: "SPONSOR",
        evidenceNote: "Named in the constituency project list published by the National Assembly",
        institution: null,
        project: {
          title: "Example boreholes",
          slug: "example-boreholes",
          fundingInstitution: { id: "fund-1", name: "Federal Ministry of Example", slug: "fund-1" },
          implementingInstitution: { id: "impl-1", name: "Example Rural Water Agency", slug: "impl-1" },
        },
      },
    ]);
    expect(roles.sponsor).toHaveLength(1);
    expect(roles.sponsor[0].evidenceNote).toContain("National Assembly");
    expect(roles.budgetOwnerInstitutions.map((i) => i.name)).toEqual(["Federal Ministry of Example"]);
    expect(roles.implementingAgencies.map((i) => i.name)).toEqual(["Example Rural Water Agency"]);
    // The standing note is the guardrail: associated value is never personal.
    expect(roles.note).toContain("never presented as a personal allocation");
  });
});

describe("representatives finder levels", () => {
  it("returns the eight Section 19.5 levels with every slot in exactly one level", () => {
    const levels = representativeLevels(groupRepresentatives([]));
    expect(levels).toHaveLength(8);
    const slots = levels.flatMap((l) => l.slots.map((s) => s.slot));
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).toContain("PRESIDENT");
    expect(slots).toContain("WARD_COUNCILLOR");
    expect(slots).toContain("ADMINISTRATOR");
    expect(levels[0].slots.map((s) => s.slot)).toEqual(["PRESIDENT", "VICE_PRESIDENT"]);
    expect(levels.map((l) => l.key)).toEqual([
      "FEDERAL_EXECUTIVE",
      "STATE_EXECUTIVE",
      "SENATOR",
      "HOUSE_MEMBER",
      "STATE_ASSEMBLY_MEMBER",
      "LGA_CHAIRMAN",
      "WARD_COUNCILLOR",
      "ADMINISTRATOR",
    ]);
    expect(levels[1].slots.map((s) => s.slot)).toEqual(["GOVERNOR", "DEPUTY_GOVERNOR"]);
  });
});

describe("official activities", () => {
  it("publishes only publicly documented, sourced engagements", () => {
    const base = { verificationStatus: "OFFICIALLY_PUBLISHED", hasSourceRecord: true };
    expect(isPublicActivity({ ...base, publiclyAnnouncedDate: "2026-01-05T00:00:00.000Z" })).toBe(true);
    expect(isPublicActivity({ ...base, publiclyAnnouncedDate: null })).toBe(false);
    expect(isPublicActivity({ ...base, hasSourceRecord: false, publiclyAnnouncedDate: "2026-01-05T00:00:00.000Z" })).toBe(false);
    expect(
      isPublicActivity({ verificationStatus: "COMMUNITY_REPORTED", hasSourceRecord: true, publiclyAnnouncedDate: "2026-01-05T00:00:00.000Z" }),
    ).toBe(false);
  });
});

describe("project tracker status evidence", () => {
  const now = new Date("2026-12-16T00:00:00.000Z");
  const base = {
    status: "UNVERIFIED",
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    expectedCompletionDate: null as Date | null,
    actualCompletionDate: null as Date | null,
    budgetYear: 2026,
    hasBudgetLine: false,
    contractCount: 0,
    evidence: [] as Array<{ evidenceType: string; title: string | null; description: string | null; capturedAt: Date | null; sourceUrl: string | null }>,
    locationCount: 0,
    hasPrimarySource: false,
    attributionCount: 0,
  };

  it("unverified projects state what evidence is missing", () => {
    const view = projectStatusEvidence(base, now);
    expect(view.status).toBe("UNVERIFIED");
    expect(view.missingEvidence.join(" ")).toContain("source document");
    expect(view.missingEvidence.join(" ")).toContain("budget line");
    expect(view.missingEvidence.join(" ")).toContain("Progress evidence");
    expect(missingEvidenceForProject(base).length).toBeGreaterThanOrEqual(5);
  });

  it("delayed cites a documented schedule", () => {
    const view = projectStatusEvidence(
      { ...base, status: "DELAYED", expectedCompletionDate: new Date("2026-06-30T00:00:00.000Z") },
      now,
    );
    expect(view.schedule?.documented).toBe(true);
    expect(view.schedule?.citation).toContain("2026-06-30");
    expect(view.basis.join(" ")).toContain("Documented schedule");
    expect(view.missingEvidence.join(" ")).not.toContain("documented schedule");
  });

  it("delayed without a schedule says the schedule is missing", () => {
    const view = projectStatusEvidence({ ...base, status: "DELAYED" }, now);
    expect(view.schedule?.documented).toBe(false);
    expect(view.missingEvidence.join(" ")).toContain("documented schedule");
  });

  it("abandoned is never inferred from a stale update alone", () => {
    const stale = new Date("2025-01-01T00:00:00.000Z");
    const guard = canRecordAbandoned({ evidenceTypes: [], updatedAt: stale, now });
    expect(guard.allowed).toBe(false);
    expect(guard.reason).toContain("stale update alone never");

    const ongoing = projectStatusEvidence({ ...base, status: "ONGOING", updatedAt: stale }, now);
    expect(ongoing.status).toBe("ONGOING");
    expect(ongoing.staleUpdateNote).toContain("never marks a project abandoned");
    expect(ongoing.abandonedBasis).toContain("Not recorded as abandoned");

    const abandoned = projectStatusEvidence({ ...base, status: "ABANDONED", updatedAt: stale }, now);
    expect(abandoned.missingEvidence.join(" ")).toContain("work stopped");
    expect(abandoned.abandonedBasis).toContain("stale update alone never");
  });

  it("abandoned with published stopping evidence is supported", () => {
    const guard = canRecordAbandoned({
      evidenceTypes: ["INSPECTION_REPORT"],
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      now,
    });
    expect(guard.allowed).toBe(true);
  });

  it("budgeted without a budget line names the missing line", () => {
    const view = projectStatusEvidence({ ...base, status: "BUDGETED" }, now);
    expect(view.missingEvidence.join(" ")).toContain("budget line");
    const funded = projectStatusEvidence({ ...base, status: "BUDGETED", hasBudgetLine: true }, now);
    expect(funded.basis.join(" ")).toContain("budget line");
  });

  it("completed cites a published completion date", () => {
    const view = projectStatusEvidence(
      { ...base, status: "COMPLETED", actualCompletionDate: new Date("2026-03-15T00:00:00.000Z") },
      now,
    );
    expect(view.basis.join(" ")).toContain("2026-03-15");
  });
});

describe("private location fields", () => {
  it("rejects private field keys in the strict schemas", () => {
    expect(isPrivateOfficialFieldKey("residentialAddress")).toBe(true);
    expect(isPrivateOfficialFieldKey("privatePhoneNumber")).toBe(true);
    expect(isPrivateOfficialFieldKey("homeCoordinates")).toBe(true);
    expect(isPrivateOfficialFieldKey("hometown")).toBe(false);

    const valid = createPublicLocationSchema.safeParse({
      kind: "HOMETOWN",
      label: "Example Town",
      stateSlug: "lagos",
      primarySourceRecordId: "source-1",
    });
    expect(valid.success).toBe(true);

    for (const extra of [
      { residentialAddress: "1 Private Street" },
      { homeCoordinates: { lat: 6.5, lng: 3.3 } },
      { privatePhoneNumber: "08000000000" },
      { latitude: 6.5 },
    ]) {
      const parsed = createPublicLocationSchema.safeParse({
        kind: "PLACE_OF_WORK",
        label: "Ministry headquarters",
        primarySourceRecordId: "source-1",
        ...extra,
      });
      expect(parsed.success).toBe(false);
    }

    const activity = createOfficialActivitySchema.safeParse({
      activityType: "Project inspection",
      publiclyAnnouncedDate: "2026-02-01T00:00:00.000Z",
      description: "Inspected the example road works.",
      primarySourceRecordId: "source-1",
      realTimeWhereabouts: "moving now",
    });
    expect(activity.success).toBe(false);
  });

  it("requires a public address for an official office address", () => {
    const parsed = createPublicLocationSchema.safeParse({
      kind: "OFFICIAL_OFFICE_ADDRESS",
      primarySourceRecordId: "source-1",
    });
    expect(parsed.success).toBe(false);
  });
});
