import type { Metadata } from "next";
import SourcesPage from "../sources/page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Data sources and licences",
  description:
    "Every publisher RepWatch NG draws from, with licence notes and coverage. Where a licence does not permit redistribution, the site links to the publisher.",
};

/**
 * Section 13 names this route /data-sources; the Stage 6 page lives at
 * /sources. This wrapper serves the same real source register under
 * the blueprint name instead of duplicating the fetch.
 */
export default function DataSourcesPage() {
  return <SourcesPage />;
}
