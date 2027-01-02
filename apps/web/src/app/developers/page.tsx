import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { apiUrl } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Public API",
  description:
    "Versioned RepWatch NG public API with the shared data/meta envelope, per-caller rate limits and CC BY attribution.",
};

const ENDPOINTS = [
  { path: "/api/v1/states", note: "37 states with LGA counts" },
  { path: "/api/v1/lgas?state=abia", note: "774 LGAs, ?state= filters by state slug" },
  { path: "/api/v1/officials?q=senator", note: "Officials with office, tier and status" },
  { path: "/api/v1/budgets?tier=FEDERAL&year=2026", note: "Budgets with proposed, approved and revised amounts kept separate" },
  { path: "/api/v1/budget-lines?code=...", note: "Budget lines by code, category, institution or year" },
  { path: "/api/v1/allocations?state=abia", note: "FAAC allocations with period and source. An allocation is not a project budget" },
  { path: "/api/v1/contracts?state=abia&lga=aba-north&year=2026", note: "Contracts with contractor, location, verification status and source" },
  { path: "/api/v1/contractors", note: "Contractors with documented award counts and totals" },
  { path: "/api/v1/projects?state=abia", note: "Projects with funding and implementing institutions kept separate" },
  { path: "/api/v1/institutions?q=ministry", note: "Ministries, agencies and councils" },
  { path: "/api/v1/sources", note: "Publishers with licence notes and coverage" },
  { path: "/api/v1/statistics", note: "Platform totals, one named money stage at a time" },
  { path: "/api/v1/search?q=Aba%20North", note: "Grouped global search across every record type" },
  { path: "/api/v1/exports/contracts.csv", note: "CSV and JSON bulk downloads for every dataset" },
];

export default function DevelopersPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Public API"
        description="RepWatch NG data is open. The versioned API at /api/v1 needs no API key for ordinary use, carries source attribution on every record, and is rate limited per caller so it stays available to everyone."
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Start here</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              Full OpenAPI document:{" "}
              <a className="underline underline-offset-2" href={apiUrl("/api/v1/openapi.json")} target="_blank" rel="noreferrer">
                /api/v1/openapi.json
              </a>
            </p>
            <p>
              Every list response uses the same envelope: a <code>data</code> array plus{" "}
              <code>meta</code> with <code>page</code>, <code>limit</code>, <code>total</code> and the licence.
              Use <code>?page=</code> and <code>?limit=</code> (maximum 100) to page, and <code>?sort=</code> with{" "}
              <code>?order=asc|desc</code> to sort.
            </p>
            <p>
              Money always arrives as an object with <code>value</code> and <code>currency</code>, labelled by
              stage (proposed, approved, award, allocation). A null value means the figure is not published yet,
              never zero.
            </p>
            <p>
              Licence: CC BY 4.0 with attribution to RepWatch NG and the original publisher. See{" "}
              <a className="underline underline-offset-2" href={apiUrl("/api/v1/licence")} target="_blank" rel="noreferrer">/api/v1/licence</a>{" "}
              and the <a className="underline underline-offset-2" href={apiUrl("/api/v1/changelog")} target="_blank" rel="noreferrer">changelog</a>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Rate limits and keys</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Public GET access needs no API key. Sensible per-caller limits apply:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Reads and search: 120 requests per minute</li>
              <li>Exports: 30 requests per minute</li>
              <li>Report and correction submissions: 20 requests per minute, then moderator review</li>
            </ul>
            <p>
              When a limit is hit the API answers 429 with a Retry-After header. API keys may come later only
              to raise limits for heavy users, never as an entry gate.
            </p>
            <p>
              Bulk downloads:{" "}
              <a className="underline underline-offset-2" href={apiUrl("/api/v1/exports")} target="_blank" rel="noreferrer">
                /api/v1/exports
              </a>{" "}
              lists every dataset with its record count and CSV plus JSON links.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>Endpoints and examples</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {ENDPOINTS.map((endpoint) => (
            <p key={endpoint.path} className="flex flex-wrap gap-x-3 gap-y-1">
              <a className="font-mono underline underline-offset-2" href={apiUrl(endpoint.path)} target="_blank" rel="noreferrer">
                {endpoint.path}
              </a>
              <span className="text-muted-foreground">{endpoint.note}</span>
            </p>
          ))}
          <p className="pt-2">
            Submissions follow the same moderated flow as the website forms:{" "}
            <code>POST /api/v1/reports</code> and <code>POST /api/v1/corrections</code> accept JSON, return a
            reference such as RW-REP-…, and publish nothing until a moderator approves. Track submissions at{" "}
            <Link href="/submission" className="underline underline-offset-2">Track a report</Link>.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
