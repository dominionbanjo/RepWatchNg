import Link from "next/link";

import { SearchCommand } from "@/components/shared/search-command";

const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/explore", label: "Explore Nigeria" },
  { href: "/budgets", label: "Budgets" },
  { href: "/allocations", label: "Allocations" },
  { href: "/contracts", label: "Contracts" },
  { href: "/projects", label: "Projects" },
  { href: "/find-representatives", label: "Who represents you" },
  { href: "/officials", label: "Officials" },
  { href: "/analytics", label: "Analytics" },
  { href: "/transparency-index", label: "Transparency Index" },
  { href: "/report-project", label: "Report a project" },
  { href: "/report-correction", label: "Corrections" },
  { href: "/submission", label: "Track a report" },
  { href: "/published-reports", label: "Reports" },
  { href: "/sources", label: "Sources" },
  { href: "/developers", label: "Developers" },
  { href: "/admin", label: "Moderator" },
];

/**
 * Public navigation (Section 4.1). Every destination is a public page
 * that needs no account. The map and explorer pages carry their own
 * keyboard paths, so the header stays a plain list of links.
 */
function PublicHeader() {
  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-4">
        <Link
          href="/"
          className="text-lg font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          RepWatch <span className="text-primary">NG</span>
        </Link>
        <SearchCommand />
        <nav aria-label="Public" className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export { PublicHeader };
