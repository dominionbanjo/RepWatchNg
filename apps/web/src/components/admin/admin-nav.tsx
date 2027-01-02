"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Section 13 admin destinations, in staff workflow order. */
const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/moderation", label: "Moderation" },
  { href: "/admin/forms", label: "Data entry forms" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/roles", label: "Roles" },
  { href: "/admin/permissions", label: "Permissions" },
  { href: "/admin/geography", label: "Geography" },
  { href: "/admin/officials", label: "Officials" },
  { href: "/admin/institutions", label: "Institutions" },
  { href: "/admin/budgets", label: "Budgets" },
  { href: "/admin/allocations", label: "Allocations" },
  { href: "/admin/contracts", label: "Contracts" },
  { href: "/admin/contractors", label: "Contractors" },
  { href: "/admin/projects", label: "Projects" },
  { href: "/admin/data-sources", label: "Data sources" },
  { href: "/admin/data-imports", label: "Data imports" },
  { href: "/admin/verification", label: "Verification" },
  { href: "/admin/analytics", label: "Analytics" },
  { href: "/admin/audit-logs", label: "Audit logs" },
  { href: "/admin/settings", label: "Settings" },
];

/**
 * Stage 13 admin section navigation. Client component only so the
 * current section can be marked for assistive technology; every
 * destination is a real page over the staff or public APIs.
 */
function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="border-b border-border bg-surface">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap gap-x-1 gap-y-1 px-6 py-3">
        {ADMIN_NAV_ITEMS.map((item) => {
          const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`rounded-md px-2.5 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export { AdminNav, ADMIN_NAV_ITEMS };
