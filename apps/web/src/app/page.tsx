import { ScaffoldChart } from "@/components/scaffold-chart";
import { ScaffoldMapLazy } from "@/components/scaffold-map-lazy";

// MapLibre is client-only (SSR disabled in scaffold-map-lazy, a Client Component).

/**
 * Scaffold homepage (proof of wiring, not a feature).
 * Clearly scaffold-only UI: no domain data, no dashboard features.
 * Real public pages belong to the Stage 6 tasks (docs/blueprint/02-ui-spec.md).
 */
export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 py-12">
      <header className="rounded-xl border border-border bg-surface p-6">
        <p className="font-mono text-sm text-muted-foreground">RepWatch NG · scaffold</p>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">
          Where does public money go?
        </h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Scaffold page only. This build proves the Next.js, NestJS, PostgreSQL with
          PostGIS, Redis, Meilisearch and S3 wiring from one Docker Compose command.
          No public records are shown yet.
        </p>
        <p className="mt-4 inline-block rounded-lg bg-accent px-3 py-1 text-sm text-primary">
          Scaffold-only placeholder UI
        </p>
      </header>

      <section className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface p-6">
          <h2 className="text-lg font-semibold text-foreground">Map placeholder</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            MapLibre GL via a client component with SSR disabled. No boundaries yet.
          </p>
          <ScaffoldMapLazy />
        </div>

        <div className="rounded-xl border border-border bg-surface p-6">
          <h2 className="text-lg font-semibold text-foreground">Chart placeholder</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Recharts placeholder series. Period and source rules apply when real
            charts land (docs/blueprint/03-design-tokens.md).
          </p>
          <ScaffoldChart />
        </div>
      </section>

      <footer className="mt-6 text-sm text-muted-foreground">
        Health checks: <span className="font-mono">GET /api/health</span> here, and the
        API <span className="font-mono">GET /health</span> on port 3001 through Docker
        Compose. See the root README. The Stage 3 design system lives at{" "}
        <a href="/style-preview" className="font-medium text-primary underline underline-offset-4">
          /style-preview
        </a>
        .
      </footer>
    </main>
  );
}
