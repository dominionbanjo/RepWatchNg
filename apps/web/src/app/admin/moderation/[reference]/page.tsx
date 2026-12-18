"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { ModerationDetail } from "@/components/admin/moderator-dashboard";
import { TokenGate } from "@/components/admin/token-gate";

/**
 * Side-by-side review for one submission: the submitted information,
 * the published record, the proposed change, sources and evidence,
 * submitter details, moderation history and any conflict warning.
 */
export default function ModerationDetailPage() {
  const params = useParams();
  const reference = String(params.reference ?? "");
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <p className="text-sm">
        <Link href="/admin" className="font-medium text-primary underline underline-offset-4">
          Back to the verification queue
        </Link>
      </p>
      <div className="mt-6">
        <TokenGate>{() => <ModerationDetail reference={reference} />}</TokenGate>
      </div>
    </main>
  );
}
