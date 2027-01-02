import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AdminNav } from "@/components/admin/admin-nav";

/**
 * Admin segment shell (Stage 13): section navigation plus a standing
 * noindex directive. Staff pages are never publicly cached by the
 * application; every data call still carries the bearer token and the
 * server enforces role, scope and MFA per request.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AdminNav />
      {children}
    </>
  );
}
