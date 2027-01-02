import type { Metadata } from "next";
import DevelopersPage from "../developers/page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Public API documentation",
  description:
    "The versioned RepWatch NG public API: endpoints, envelope, pagination, rate limits and licence. OpenAPI document included, no API key needed for ordinary reads.",
};

/**
 * Section 13 names this route /api-docs; the Stage 11 page lives at
 * /developers. This wrapper serves the same documentation under the
 * blueprint name instead of duplicating the endpoint list.
 */
export default function ApiDocsPage() {
  return <DevelopersPage />;
}
