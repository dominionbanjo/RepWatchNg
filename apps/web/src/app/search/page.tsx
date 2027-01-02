import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { fetchGroupedSearch } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search",
  description:
    "Grouped search across budgets, contracts, projects, officials, institutions and places.",
  alternates: { canonical: "/search" },
  openGraph: {
    title: "Search | RepWatch NG",
    description:
      "Grouped search across budgets, contracts, projects, officials, institutions and places.",
    url: "/search",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const raw = params.q;
  const query = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  const result = query ? await fetchGroupedSearch(query) : null;

  const suggestions = ["Aba North", "Abia", "Senate", "budget code", "ministry of works"];

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Search RepWatch"
        description="One search box across locations, officials, institutions, budgets, contracts, contractors, projects and documents. Try a state, an LGA, a person, a ministry, a contractor, a contract reference or a budget code."
      />
      <form method="get" action="/search" className="mt-6 flex max-w-2xl gap-2" role="search">
        <label className="sr-only" htmlFor="search-q">Search</label>
        <input
          id="search-q"
          name="q"
          defaultValue={query}
          placeholder="Aba North, a senator, a contractor, a budget code…"
          className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit" className="h-11">Search</Button>
      </form>
      {!query ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Popular right now:{" "}
          {suggestions.map((suggestion, index) => (
            <span key={suggestion}>
              {index > 0 ? ", " : ""}
              <Link href={`/search?q=${encodeURIComponent(suggestion)}`} className="underline underline-offset-2 hover:text-foreground">
                {suggestion}
              </Link>
            </span>
          ))}
          . Press Ctrl K anywhere for the search palette.
        </p>
      ) : null}

      {query && !result ? (
        <div className="mt-8">
          <ErrorState
            title="Search unavailable"
            description="The search service did not answer. The explorer pages still work, and you can retry this search in a moment."
          />
        </div>
      ) : null}

      {result ? (
        <div className="mt-8 space-y-6">
          <p className="text-sm text-muted-foreground">
            {result.total} result{result.total === 1 ? "" : "s"} for “{result.query}”, ranked with exact name and code matches first.
          </p>
          {result.groups.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-sm text-muted-foreground">
                Nothing published matches this search yet. RepWatch only shows sourced records, so a gap here
                means the record has not been published, not that it does not exist.
              </CardContent>
            </Card>
          ) : (
            result.groups.map((group) => (
              <section key={group.key} aria-label={group.label}>
                <h2 className="mb-2 text-base font-semibold">{group.label}</h2>
                <Card>
                  <CardContent className="divide-y divide-border p-0">
                    {group.hits.map((hit) => (
                      <Link key={hit.id} href={hit.href} className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-muted/50">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{hit.title}</span>
                          {hit.subtitle ? <span className="block truncate text-sm text-muted-foreground">{hit.subtitle}</span> : null}
                          {hit.sourceName ? <span className="mt-1 block text-xs text-muted-foreground">Source: {hit.sourceName}</span> : null}
                        </span>
                        {hit.verificationStatus ? <VerificationIndicator status={hit.verificationStatus} /> : null}
                      </Link>
                    ))}
                  </CardContent>
                </Card>
              </section>
            ))
          )}
        </div>
      ) : null}
    </main>
  );
}
