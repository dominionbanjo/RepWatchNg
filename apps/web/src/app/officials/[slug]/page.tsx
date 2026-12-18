import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { RecordTimelineCard } from "@/components/shared/record-timeline";
import { fetchResult, type SourceView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Ref = { id: string; name: string; slug: string } | null;

interface OfficialProfile {
  fullName: string;
  slug: string;
  verificationStatus: string;
  lastVerifiedAt: string | null;
  hasSourceRecord: boolean;
  portrait: { url: string | null; caption: string | null; credit: string | null; source: SourceView | null } | null;
  biography: string | null;
  profession: string | null;
  officialWebsiteUrl: string | null;
  tenures: Array<{
    officeTitle: string;
    officeKind: string;
    appointmentKind: "ELECTED" | "APPOINTED";
    tier: string;
    level: string;
    institution: Ref;
    constituency: { id: string; name: string; slug: string; kind: string } | null;
    state: { name: string; slug: string; code: string } | null;
    lga: { name: string; slug: string; sourceCode: string } | null;
    ward: { name: string; slug: string } | null;
    startDate: string;
    endDate: string | null;
    isCurrent: boolean;
    status: string;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  previousOffices: OfficialProfile["tenures"];
  careerHistory: Array<{
    title: string;
    institution: Ref;
    startDate: string | null;
    endDate: string | null;
    description: string | null;
    source: SourceView | null;
  }>;
  elections: Array<{
    electionYear: number;
    electionType: string | null;
    officeTitle: string;
    tenureStart: string;
    tenureEnd: string | null;
    source: SourceView | null;
  }>;
  affiliations: Array<{
    party: { name: string; slug?: string; abbreviation: string | null };
    startDate: string;
    endDate: string | null;
    source: SourceView | null;
  }>;
  representation: {
    senatorialDistricts: Array<{ name: string; slug: string }>;
    federalConstituencies: Array<{ name: string; slug: string }>;
    stateConstituencies: Array<{ name: string; slug: string }>;
    lgaCoverage: Array<{ name: string; slug: string }>;
  };
  publicLocations: Array<{
    kind: string;
    label: string | null;
    publicAddress: string | null;
    state: { name: string; slug: string; code: string } | null;
    lga: { name: string; slug: string; sourceCode: string } | null;
    ward: { name: string; slug: string } | null;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  officeContacts: Array<{
    contactType: string;
    contactValue: string;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  sources: SourceView[];
  activities: Array<{
    id: string;
    activityType: string;
    publiclyAnnouncedDate: string;
    venueLocality: string | null;
    description: string;
    project: { slug: string; title: string; href: string } | null;
    institution: Ref;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  accountability: {
    legislatorRole: {
      officeTitle: string;
      institution: Ref;
      constituency: { name: string; slug: string } | null;
      tier: string;
      level: string;
      startDate: string;
      endDate: string | null;
    } | null;
    roles: {
      sponsor: Array<{ title: string; slug: string; href: string; evidenceNote: string | null; institution: Ref }>;
      nominator: Array<{ title: string; slug: string; href: string; evidenceNote: string | null; institution: Ref }>;
      oversight: Array<{ title: string; slug: string; href: string; evidenceNote: string | null; institution: Ref }>;
      budgetOwnerInstitutions: Array<{ id: string; name: string; slug: string }>;
      implementingAgencies: Array<{ id: string; name: string; slug: string }>;
      note: string;
    };
    associatedProjects: Array<{
      slug: string;
      title: string;
      status: string;
      href: string;
      roles: string[];
      fundingInstitution: Ref;
      implementingInstitution: Ref;
    }>;
    allocations: Array<{
      id: string;
      tier: string;
      amount: string | null;
      currency: string;
      periodStart: string;
      periodEnd: string;
      label: string;
      institution: Ref;
      state: { name: string; slug: string } | null;
      lga: { name: string; slug: string } | null;
      verificationStatus: string;
      source: SourceView | null;
    }>;
    allocationsNote: string;
    bills: Array<{ title: string; status: string | null; introducedDate: string | null; institution: Ref; source: SourceView | null }>;
    motions: Array<{ title: string; status: string | null; introducedDate: string | null; institution: Ref; source: SourceView | null }>;
    commitments: Array<{
      commitmentText: string;
      commitmentDate: string | null;
      dueDate: string | null;
      status: string;
      project: { slug: string; title: string; href: string } | null;
      institution: Ref;
      source: SourceView | null;
    }>;
    note: string;
  };
}

const LOCATION_KIND_LABELS: Record<string, string> = {
  HOMETOWN: "Hometown",
  CONSTITUENCY: "Constituency",
  REPRESENTED_AREA: "Represented area",
  PLACE_OF_WORK: "Place of work",
  OFFICIAL_OFFICE_ADDRESS: "Official office address",
  CONSTITUENCY_OFFICE: "Constituency office",
  GOVERNMENT_OFFICE: "Government office",
  PUBLIC_VENUE: "Public venue",
};

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm text-muted-foreground" role="status">
      {children}
    </p>
  );
}

function SourceLine({ source }: { source: SourceView | null }) {
  if (!source) return null;
  return (
    <span className="block text-xs text-muted-foreground">
      Source: {source.name}
      {source.documentName ? ` · ${source.documentName}` : ""}
      {source.sourceUrl ? (
        <>
          {" · "}
          <a href={source.sourceUrl} className="underline underline-offset-4" rel="noreferrer">
            original document
          </a>
        </>
      ) : null}
    </span>
  );
}

export default async function OfficialProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data: official } = await fetchResult<OfficialProfile>(`/officials/${encodeURIComponent(slug)}`);
  if (status === 404) notFound();
  if (!official) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Profile unavailable" description="This official profile could not be loaded. Reload to try again." />
      </main>
    );
  }

  const current = official.tenures.find((t) => t.isCurrent);
  const party = official.affiliations[0]?.party;
  const account = official.accountability;

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={official.fullName}
        description={
          current
            ? `${current.officeTitle}${party ? ` · ${party.name}` : ""}. Currently in post.`
            : "Former officeholder. Tenures below keep current and former service separate, and former officeholders stay listed with their terms."
        }
      />
      <div className="mt-4 flex flex-wrap items-start gap-4">
        {official.portrait?.url ? (
          // Portrait comes from a published source record; alt text names the person.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={official.portrait.url}
            alt={`Portrait of ${official.fullName}`}
            className="h-28 w-24 rounded-md border border-border object-cover"
          />
        ) : (
          <p className="text-sm text-muted-foreground" role="status">
            No portrait has been published for this person yet.
          </p>
        )}
        <div>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <VerificationIndicator status={official.verificationStatus} />
            <span>Last verified {formatDate(official.lastVerifiedAt)}</span>
            <span>· Source record {official.hasSourceRecord ? "published" : "not published"}</span>
            {official.profession ? <span>· {official.profession}</span> : null}
          </p>
          {official.officialWebsiteUrl ? (
            <p className="mt-2 text-sm">
              <a href={official.officialWebsiteUrl} className="font-medium text-primary underline underline-offset-4" rel="noreferrer">
                Official website
              </a>
            </p>
          ) : null}
          {official.portrait?.credit ? (
            <p className="mt-1 text-xs text-muted-foreground">Portrait credit: {official.portrait.credit}</p>
          ) : null}
        </div>
      </div>

      {official.biography ? (
        <Section title="Biography">
          <p className="whitespace-pre-wrap text-sm leading-6">{official.biography}</p>
        </Section>
      ) : null}

      <Section title="Offices and terms">
        {official.tenures.length === 0 ? (
          <EmptyLine>No tenure records have been published for this person yet.</EmptyLine>
        ) : (
          <ul className="space-y-4">
            {official.tenures.map((tenure) => (
              <li
                key={`${tenure.officeTitle}-${tenure.startDate}`}
                className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0"
              >
                <div>
                  <p className="font-medium text-foreground">{tenure.officeTitle}</p>
                  <p className="text-sm text-muted-foreground">
                    {tenure.institution?.name ?? "Institution not published"}
                    {tenure.constituency ? ` · ${tenure.constituency.name}` : ""}
                    {tenure.lga ? ` · ${tenure.lga.name} LGA` : tenure.state ? ` · ${tenure.state.name}` : ""}
                    {tenure.ward ? ` · ${tenure.ward.name} ward` : ""}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(tenure.startDate)} to {tenure.endDate ? formatDate(tenure.endDate) : "present"}
                  </p>
                  <SourceLine source={tenure.source} />
                </div>
                <span className="flex gap-2">
                  <Badge variant={tenure.appointmentKind === "APPOINTED" ? "outline" : "secondary"}>
                    {tenure.appointmentKind === "APPOINTED" ? "Appointed" : "Elected"}
                  </Badge>
                  <Badge variant={tenure.isCurrent ? "success" : "outline"}>{tenure.isCurrent ? "Current" : "Former"}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Previous offices and career history">
        {official.previousOffices.length === 0 && official.careerHistory.length === 0 ? (
          <EmptyLine>No previous offices or career history have been published for this person yet.</EmptyLine>
        ) : (
          <>
            {official.previousOffices.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {official.previousOffices.map((tenure) => (
                  <li key={`prev-${tenure.officeTitle}-${tenure.startDate}`}>
                    <span className="font-medium">{tenure.officeTitle}</span> ·{" "}
                    {formatDate(tenure.startDate)} to {tenure.endDate ? formatDate(tenure.endDate) : "present"} · Former
                  </li>
                ))}
              </ul>
            ) : null}
            {official.careerHistory.length > 0 ? (
              <ul className="mt-3 space-y-2 text-sm">
                {official.careerHistory.map((job, index) => (
                  <li key={`career-${job.title}-${index}`}>
                    <span className="font-medium">{job.title}</span>
                    {job.institution ? ` · ${job.institution.name}` : ""}
                    {job.startDate ? ` · ${formatDate(job.startDate)}` : ""}
                    {job.endDate ? ` to ${formatDate(job.endDate)}` : ""}
                    {job.description ? <span className="block text-muted-foreground">{job.description}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </Section>

      <Section title="Election information">
        {official.elections.length === 0 ? (
          <EmptyLine>
            No election events have been published for the offices this person has held yet. Term dates above come
            from the tenure records and their sources.
          </EmptyLine>
        ) : (
          <ul className="space-y-2 text-sm">
            {official.elections.map((election, index) => (
              <li key={`election-${election.electionYear}-${index}`}>
                <span className="font-medium">{election.electionYear}</span>
                {election.electionType ? ` · ${election.electionType}` : ""} · {election.officeTitle} · Term{" "}
                {formatDate(election.tenureStart)} to {election.tenureEnd ? formatDate(election.tenureEnd) : "present"}
                <SourceLine source={election.source} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Party affiliations">
        {official.affiliations.length === 0 ? (
          <EmptyLine>No party affiliation has been published for this person.</EmptyLine>
        ) : (
          <ul className="space-y-2 text-sm">
            {official.affiliations.map((a) => (
              <li key={`${a.party.name}-${a.startDate}`}>
                {a.party.name}
                {a.party.abbreviation ? ` (${a.party.abbreviation})` : ""} · {formatDate(a.startDate)} to{" "}
                {a.endDate ? formatDate(a.endDate) : "present"}
                <SourceLine source={a.source} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Representation areas">
        <dl className="grid gap-4 sm:grid-cols-2">
          {(
            [
              ["Senatorial districts", official.representation.senatorialDistricts],
              ["Federal constituencies", official.representation.federalConstituencies],
              ["State constituencies", official.representation.stateConstituencies],
              ["LGA coverage", official.representation.lgaCoverage],
            ] as const
          ).map(([label, values]) => (
            <div key={label}>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-sm">
                {values.length > 0 ? values.map((v) => v.name).join(", ") : "Not published"}
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title="Public locations and office contacts">
        {official.publicLocations.length === 0 && official.officeContacts.length === 0 ? (
          <EmptyLine>
            No public location or office contact records have been published for this person yet. Hometown,
            constituency, place of work and official office address are kept as separate public fields.
            Residential addresses, home coordinates, private phone numbers and real-time whereabouts are never
            collected or shown.
          </EmptyLine>
        ) : (
          <>
            <ul className="space-y-2 text-sm">
              {official.publicLocations.map((loc, index) => (
                <li key={`loc-${loc.kind}-${index}`}>
                  <span className="font-medium">{LOCATION_KIND_LABELS[loc.kind] ?? loc.kind}:</span>{" "}
                  {loc.label ?? loc.publicAddress ?? [loc.ward?.name, loc.lga?.name, loc.state?.name].filter(Boolean).join(", ")}
                  {loc.publicAddress && loc.label ? ` · ${loc.publicAddress}` : ""}
                  <SourceLine source={loc.source} />
                </li>
              ))}
            </ul>
            {official.officeContacts.length > 0 ? (
              <ul className="mt-3 space-y-1 text-sm">
                {official.officeContacts.map((contact, index) => (
                  <li key={`contact-${contact.contactType}-${index}`}>
                    <span className="font-medium">{contact.contactType.replace(/_/g, " ").toLowerCase()}:</span>{" "}
                    {contact.contactValue}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </Section>

      <Section title="Accountability">
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <h3 className="text-sm font-semibold">Legislator role</h3>
            {account.legislatorRole ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {account.legislatorRole.officeTitle} at {account.legislatorRole.institution?.name ?? "institution not published"}
                {account.legislatorRole.constituency ? `, representing ${account.legislatorRole.constituency.name}` : ""}.{" "}
                {formatDate(account.legislatorRole.startDate)} to{" "}
                {account.legislatorRole.endDate ? formatDate(account.legislatorRole.endDate) : "present"}.
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No current legislature office is published for this person.</p>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold">Budget owner</h3>
            {account.roles.budgetOwnerInstitutions.length > 0 ? (
              <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
                {account.roles.budgetOwnerInstitutions.map((inst) => (
                  <li key={inst.id}>{inst.name} (funding institution for associated projects)</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No budget owner institution is linked through published attributions yet.</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Budget ownership sits with the institution, not with the legislator personally.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Implementing agency</h3>
            {account.roles.implementingAgencies.length > 0 ? (
              <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
                {account.roles.implementingAgencies.map((inst) => (
                  <li key={inst.id}>{inst.name}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No implementing agency is linked through published attributions yet.</p>
            )}
          </div>
        </div>

        <h3 className="mt-6 text-sm font-semibold">Associated projects</h3>
        {account.associatedProjects.length === 0 ? (
          <EmptyLine>No projects have been attributed to this person with published evidence yet.</EmptyLine>
        ) : (
          <ul className="mt-2 space-y-3 text-sm">
            {account.associatedProjects.map((project) => (
              <li key={project.slug} className="border-b border-border pb-2 last:border-0">
                <Link href={project.href} className="font-medium text-primary underline underline-offset-4">
                  {project.title}
                </Link>{" "}
                <span className="text-muted-foreground">
                  · {project.roles.map((r) => r.toLowerCase().replace(/_/g, " ")).join(", ")} · Status{" "}
                  {project.status.toLowerCase().replace(/_/g, " ")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  Funding institution: {project.fundingInstitution?.name ?? "not published"} · Implementing agency:{" "}
                  {project.implementingInstitution?.name ?? "not published"}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-muted-foreground" role="note">
          {account.note}
        </p>

        <h3 className="mt-6 text-sm font-semibold">Attribution evidence</h3>
        {(["sponsor", "nominator", "oversight"] as const).map((role) =>
          account.roles[role].length > 0 ? (
            <ul key={role} className="mt-1 space-y-1 text-sm">
              {account.roles[role].map((item) => (
                <li key={`${role}-${item.slug}`}>
                  <span className="font-medium capitalize">{role}:</span>{" "}
                  <Link href={item.href} className="text-primary underline underline-offset-4">
                    {item.title}
                  </Link>
                  {item.evidenceNote ? <span className="text-muted-foreground"> · {item.evidenceNote}</span> : null}
                </li>
              ))}
            </ul>
          ) : null,
        )}

        <h3 className="mt-6 text-sm font-semibold">Allocations for represented areas</h3>
        {account.allocations.length === 0 ? (
          <EmptyLine>No FAAC allocations have been published for the represented state or LGA yet.</EmptyLine>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {account.allocations.slice(0, 10).map((allocation) => (
              <li key={allocation.id}>
                <Money value={allocation.amount} currency={allocation.currency} /> · {allocation.tier.toLowerCase()} tier ·{" "}
                {formatDate(allocation.periodStart)} to {formatDate(allocation.periodEnd)}
                {allocation.lga ? ` · ${allocation.lga.name} LGA` : allocation.state ? ` · ${allocation.state.name}` : ""}
                <span className="block text-xs text-muted-foreground">{allocation.label}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted-foreground">{account.allocationsNote}</p>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold">Bills</h3>
            {account.bills.length === 0 ? (
              <EmptyLine>No bills sponsored by this person have been published yet.</EmptyLine>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {account.bills.map((bill, index) => (
                  <li key={`bill-${index}`}>
                    {bill.title}
                    {bill.status ? ` · ${bill.status}` : ""}
                    {bill.introducedDate ? ` · ${formatDate(bill.introducedDate)}` : ""}
                    <SourceLine source={bill.source} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold">Motions</h3>
            {account.motions.length === 0 ? (
              <EmptyLine>No motions by this person have been published yet.</EmptyLine>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {account.motions.map((motion, index) => (
                  <li key={`motion-${index}`}>
                    {motion.title}
                    {motion.status ? ` · ${motion.status}` : ""}
                    {motion.introducedDate ? ` · ${formatDate(motion.introducedDate)}` : ""}
                    <SourceLine source={motion.source} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <h3 className="mt-6 text-sm font-semibold">Commitments and documented progress</h3>
        {account.commitments.length === 0 ? (
          <EmptyLine>No public commitments have been published for this person yet.</EmptyLine>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {account.commitments.map((commitment, index) => (
              <li key={`commitment-${index}`}>
                {commitment.commitmentText}
                <span className="block text-xs text-muted-foreground">
                  Status: {commitment.status.toLowerCase().replace(/_/g, " ")}
                  {commitment.commitmentDate ? ` · Made ${formatDate(commitment.commitmentDate)}` : ""}
                  {commitment.dueDate ? ` · Due ${formatDate(commitment.dueDate)}` : ""}
                  {commitment.project ? (
                    <>
                      {" · "}
                      <Link href={commitment.project.href} className="underline underline-offset-4">
                        {commitment.project.title}
                      </Link>
                    </>
                  ) : null}
                </span>
                <SourceLine source={commitment.source} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Official activities">
        {official.activities.length === 0 ? (
          <EmptyLine>
            No publicly documented engagements have been published for this person yet. Activities here are limited
            to publicly announced engagements with a source document; there is no live tracking.
          </EmptyLine>
        ) : (
          <ol className="space-y-3 text-sm">
            {official.activities.map((activity) => (
              <li key={activity.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                <span className="font-medium">{activity.activityType}</span> · {formatDate(activity.publiclyAnnouncedDate)}
                {activity.venueLocality ? ` · ${activity.venueLocality}` : ""}
                <span className="block text-muted-foreground">
                  {activity.description}
                  {activity.project ? (
                    <>
                      {" · "}
                      <Link href={activity.project.href} className="underline underline-offset-4">
                        {activity.project.title}
                      </Link>
                    </>
                  ) : null}
                  {activity.institution ? ` · ${activity.institution.name}` : ""}
                </span>
                <SourceLine source={activity.source} />
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title="Sources">
        {official.sources.length === 0 ? (
          <EmptyLine>No source documents have been published for this profile yet.</EmptyLine>
        ) : (
          <ul className="space-y-2 text-sm">
            {official.sources.map((source, index) => (
              <li key={`source-${index}`}>
                {source.name}
                {source.documentName ? ` · ${source.documentName}` : ""}
                {source.publisherName ? ` · ${source.publisherName}` : ""}
                {source.sourceUrl ? (
                  <>
                    {" · "}
                    <a href={source.sourceUrl} className="text-primary underline underline-offset-4" rel="noreferrer">
                      original document
                    </a>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-sm">
          <Link href="/find-representatives" className="font-medium text-primary underline underline-offset-4">
            Find who represents you by state and LGA
          </Link>
        </p>
      </Section>

      <RecordTimelineCard recordType="OFFICIAL" recordRef={official.slug} title="Change history" />
    </main>
  );
}
