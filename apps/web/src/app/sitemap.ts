import type { MetadataRoute } from "next";
import { fetchJson } from "@/lib/api";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

const STATIC_ROUTES = [
  "/",
  "/explore",
  "/budgets",
  "/allocations",
  "/contracts",
  "/projects",
  "/officials",
  "/analytics",
  "/transparency-index",
  "/published-reports",
  "/sources",
  "/data-sources",
  "/about",
  "/methodology",
  "/developers",
  "/api-docs",
  "/search",
  "/find-representatives",
  "/report-project",
  "/report-correction",
];

interface SlugRow {
  slug?: string;
}

/**
 * Stage 13 sitemap: every public Section 13 route, plus state, LGA,
 * budget and official detail URLs read from the public API. A failed
 * API read degrades to the static routes instead of failing the crawl
 * file; auth and admin routes are never listed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((path) => ({
    url: `${siteUrl}${path}`,
    changeFrequency: path === "/" ? "daily" : "weekly",
    priority: path === "/" ? 1 : 0.7,
  }));

  const [states, budgets, officials] = await Promise.all([
    fetchJson<{ data: SlugRow[] }>("/api/v1/states?limit=100"),
    fetchJson<{ data: Array<{ id?: string }> }>("/api/v1/budgets?limit=100"),
    fetchJson<{ data: SlugRow[] }>("/api/v1/officials?limit=100"),
  ]);

  for (const state of states?.data ?? []) {
    if (!state.slug) continue;
    entries.push({
      url: `${siteUrl}/explore/states/${state.slug}`,
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }
  for (const budget of budgets?.data ?? []) {
    if (!budget.id) continue;
    entries.push({
      url: `${siteUrl}/budgets/${budget.id}`,
      changeFrequency: "weekly",
      priority: 0.6,
    });
  }
  for (const official of officials?.data ?? []) {
    if (!official.slug) continue;
    entries.push({
      url: `${siteUrl}/officials/${official.slug}`,
      changeFrequency: "weekly",
      priority: 0.6,
    });
  }

  return entries;
}
