import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * Auth group (Section 13): login, forgot-password and reset-password.
 * Credential pages are never indexed or publicly cached.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
