"use client";

import Link from "next/link";

import {
  AddTenureForm,
  CategoryForm,
  ContractEditForm,
  ContractForm,
  DataSourceForm,
  ImportForm,
  InstitutionForm,
  OfficialForm,
  ProjectForm,
  PublishedReportForm,
  UserForm,
  VerificationRequestForm,
  useAdminOptions,
} from "@/components/admin/admin-forms";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

/**
 * Administrative data entry forms (Sections 8.1 to 8.4 and 8.6).
 * Every form validates with the shared Zod schema in the browser and
 * again on the server, keeps its values when validation fails, and
 * autosaves drafts locally. Reference lists (institutions, offices,
 * parties, states) come from /admin/forms/options.
 */
export default function AdminFormsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Admin data entry forms"
        description="Users and scopes, institutions, officials with historical tenures, manual contracts and projects, data sources, imports, verification requests, published reports and categories. Long forms autosave drafts in this browser and warn before you leave with unsaved changes."
      />
      <p className="mt-2 text-sm">
        <Link href="/admin" className="font-medium text-primary underline underline-offset-4">
          Back to the moderator dashboard
        </Link>
      </p>
      <div className="mt-6">
        <TokenGate>
          {() => <AdminFormsHub />}
        </TokenGate>
      </div>
    </main>
  );
}

function AdminFormsHub() {
  const { options, error } = useAdminOptions(true);
  return (
    <div className="space-y-8">
      {error ? (
        <p className="rounded-md border border-destructive p-4 text-sm text-destructive" role="alert">
          Reference lists could not be loaded ({error}). Forms that need a pick list cannot be completed until the API
          answers. Text fields still validate and keep your entries.
        </p>
      ) : null}
      <UserForm />
      <InstitutionForm options={options} />
      <OfficialForm options={options} />
      <AddTenureForm options={options} />
      <ContractForm options={options} />
      <ContractEditForm />
      <ProjectForm options={options} />
      <DataSourceForm options={options} />
      <ImportForm />
      <VerificationRequestForm />
      <PublishedReportForm />
      <CategoryForm />
    </div>
  );
}
