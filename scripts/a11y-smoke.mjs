#!/usr/bin/env node
/**
 * Stage 13 basic accessibility smoke check over the prerendered Next
 * build output (apps/web/.next/server/app). It is a static floor, not
 * a WCAG audit: every prerendered public and auth page must carry the
 * en-NG html lang, a skip-to-content link, a title and a viewport
 * meta. Run after `next build`:
 *   node scripts/a11y-smoke.mjs [path-to-prerendered-app-dir]
 * Exits non-zero when a checked page misses a requirement.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? join(process.cwd(), "apps/web/.next/server/app");
const pages = [
  "index.html",
  "about.html",
  "methodology.html",
  "login.html",
  "forgot-password.html",
  "reset-password.html",
  "data-sources.html",
  "api-docs.html",
  "sources.html",
  "developers.html",
];

let failures = 0;
for (const page of pages) {
  const path = join(dir, page);
  if (!existsSync(path)) {
    console.log(`SKIP ${page} (not prerendered in this build)`);
    continue;
  }
  const html = readFileSync(path, "utf8");
  const checks = {
    lang: /lang="en-NG"/.test(html),
    skipLink: html.includes("Skip to main content"),
    title: /<title>[^<]+<\/title>/.test(html),
    viewport: /name="viewport"/.test(html),
  };
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length > 0) {
    failures += 1;
    console.log(`FAIL ${page}: missing ${failed.join(", ")}`);
  } else {
    console.log(`PASS ${page}`);
  }
}

if (failures > 0) {
  console.error(`a11y smoke: ${failures} page(s) failed`);
  process.exit(1);
}
console.log("a11y smoke: all checked pages pass (lang, skip link, title, viewport)");
