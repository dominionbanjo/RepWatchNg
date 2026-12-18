"use client";

import * as React from "react";
import Link from "next/link";
import { useFieldArray, useForm, type FieldValues, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ADMIN_TIERS,
  COLLECTION_FREQUENCIES,
  CATEGORY_FAMILIES,
  DATA_CATEGORIES,
  addTenureSchema,
  createCategorySchema,
  createContractSchema,
  createDataSourceSchema,
  createInstitutionSchema,
  createOfficialSchema,
  createProjectSchema,
  createPublishedReportSchema,
  createVerificationRequestSchema,
  updateContractSchema,
  VERIFICATION_SUBJECT_TYPES,
  VERIFICATION_STATUSES,
  validateEvidenceFile,
  ROLE_KEYS,
  type AddTenureBody,
  type CreateCategoryBody,
  type CreateContractBody,
  type CreateDataSourceBody,
  type CreateInstitutionBody,
  type CreateOfficialBody,
  type CreateProjectBody,
  type CreatePublishedReportBody,
  type CreateVerificationRequestBody,
  type UpdateContractBody,
} from "@repwatch/shared";
import { CONNECTOR_SOURCE_TYPES, INGESTION_CONNECTOR_KEYS } from "@repwatch/shared";
import {
  adminFetch,
  adminPatch,
  adminPost,
  adminErrorMessage,
  isAdminApiError,
  type AdminApiError,
} from "@/lib/admin-api";
import {
  FieldShell,
  FormErrorSummary,
  ReasonField,
  SelectField,
  TextAreaField,
  TextField,
  adminSelectClass,
  applyServerFieldErrors,
} from "./reusable-fields";
import { useFormAutosave } from "./use-form-autosave";

export interface AdminOptions {
  institutionTypes: Array<{ id: string; code: string; name: string }>;
  institutions: Array<{ id: string; name: string; slug: string; tier: string }>;
  offices: Array<{ id: string; title: string; slug: string; tier: string }>;
  parties: Array<{ id: string; name: string; slug: string; abbreviation: string | null }>;
  states: Array<{ id: string; name: string; slug: string; code: string }>;
  contractors: Array<{ id: string; name: string; slug: string }>;
  officials: Array<{ id: string; fullName: string; slug: string }>;
}

export function useAdminOptions(enabled: boolean) {
  const [options, setOptions] = React.useState<AdminOptions | null>(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    adminFetch<AdminOptions>("/admin/forms/options")
      .then((data) => {
        if (!cancelled) setOptions(data);
      })
      .catch((caught) => {
        if (!cancelled) setError(adminErrorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return { options, error };
}

/** Remove empty strings so optional fields stay omitted, recursively. */
function stripEmpty(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripEmpty);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === "" || entry === undefined) continue;
      out[key] = stripEmpty(entry);
    }
    return out;
  }
  return value;
}

function useAdminForm<TValues extends FieldValues>(schema: Parameters<typeof zodResolver>[0], defaults: TValues) {
  return useForm<TValues>({
    resolver: zodResolver(schema) as unknown as Resolver<TValues>,
    defaultValues: defaults as never,
    mode: "onBlur",
  });
}

function FormShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-md border border-border bg-surface p-5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

interface SubmitOutcome {
  message: string;
  href?: string;
}

function useSubmit<TValues extends FieldValues>(
  form: ReturnType<typeof useForm<TValues>>,
  clearDraft: () => void,
) {
  const [serverMessage, setServerMessage] = React.useState("");
  const [success, setSuccess] = React.useState<SubmitOutcome | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleServerError = React.useCallback(
    (error: unknown) => {
      if (isAdminApiError(error)) {
        const apiError = error as AdminApiError;
        if (Object.keys(apiError.fieldErrors).length > 0) {
          applyServerFieldErrors(form as never, apiError.fieldErrors);
        }
        setServerMessage(apiError.message);
      } else {
        setServerMessage(adminErrorMessage(error));
      }
    },
    [form],
  );

  const run = React.useCallback(
    async (work: () => Promise<SubmitOutcome>) => {
      setSubmitting(true);
      setServerMessage("");
      setSuccess(null);
      try {
        const outcome = await work();
        setSuccess(outcome);
        clearDraft();
        form.reset(form.getValues());
      } catch (error) {
        handleServerError(error);
      } finally {
        setSubmitting(false);
      }
    },
    [form, clearDraft, handleServerError],
  );

  return { serverMessage, success, submitting, run, setServerMessage };
}

function SuccessBox({ success }: { success: SubmitOutcome | null }) {
  if (!success) return null;
  return (
    <div className="rounded-md border border-border bg-background p-3 text-sm" role="status">
      <p className="font-medium text-foreground">{success.message}</p>
      {success.href ? (
        <p className="mt-1">
          <Link href={success.href} className="text-primary underline underline-offset-4">
            Open the new record
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function tierOptions() {
  return ADMIN_TIERS.map((tier) => ({ value: tier, label: tier.charAt(0) + tier.slice(1).toLowerCase() }));
}

function verificationOptions() {
  return VERIFICATION_STATUSES.map((status) => ({
    value: status,
    label: status.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  }));
}

// ------------------------------------------------------------------ institution

export function InstitutionForm({ options }: { options: AdminOptions | null }) {
  type Values = CreateInstitutionBody;
  const form = useAdminForm<Values>(createInstitutionSchema, {
    name: "",
    typeId: "",
    tier: "STATE",
    reason: "",
  } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-institution");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const tier = form.watch("tier");

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ slug: string; name: string }>("/admin/records/institutions", stripEmpty(values));
      return { message: `Institution saved: ${created.name}.`, href: "/admin/forms" };
    }),
  );

  return (
    <FormShell title="Create a government institution" description="State institutions name their state. Local institutions name state and LGA. Federal institutions name neither. The slug is permanent once saved.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="name" label="Institution name" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" hint="Lower case letters, numbers and single hyphens. Never changes after saving." />
          <SelectField
            form={form}
            name="typeId"
            label="Institution type"
            options={(options?.institutionTypes ?? []).map((type) => ({ value: type.id, label: type.name }))}
            emptyLabel="Select an institution type"
          />
          <SelectField form={form} name="tier" label="Government tier" options={tierOptions()} />
          <SelectField
            form={form}
            name="parentId"
            label="Parent institution (optional)"
            options={(options?.institutions ?? []).map((item) => ({ value: item.id, label: item.name }))}
            emptyLabel="No parent"
          />
          <TextField form={form} name="acronym" label="Acronym (optional)" />
          <TextField form={form} name="code" label="Code (optional)" />
          {tier !== "FEDERAL" ? (
            <SelectField
              form={form}
              name="stateId"
              label="State"
              options={(options?.states ?? []).map((s) => ({ value: s.id, label: s.name }))}
              emptyLabel="Select a state"
            />
          ) : null}
          {tier === "LOCAL" ? <TextField form={form} name="lgaId" label="LGA (pick the LGA id from the state list, or paste it)" hint="LGAs load from the options list in a full deployment; paste the seeded LGA id here." /> : null}
          <SelectField form={form} name="verificationStatus" label="Verification status" options={verificationOptions()} emptyLabel="Officially published (default)" />
          <TextField form={form} name="primarySourceRecordId" label="Source record reference (optional)" hint="Links this record to its original source document." />
        </div>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Create institution"}</Button>
      </form>
    </FormShell>
  );
}

// --------------------------------------------------------------------- official

export function OfficialForm({ options }: { options: AdminOptions | null }) {
  type Values = CreateOfficialBody;
  const form = useAdminForm<Values>(createOfficialSchema, {
    fullName: "",
    reason: "",
    tenures: [{ officeId: "", startDate: "" }],
  } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-official");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const tenures = useFieldArray({ control: form.control, name: "tenures" });
  const [photoFile, setPhotoFile] = React.useState<File | null>(null);
  const [photoError, setPhotoError] = React.useState("");

  const onPhoto = (files: FileList | null) => {
    const file = files?.[0] ?? null;
    setPhotoError("");
    if (!file) {
      setPhotoFile(null);
      return;
    }
    const verdict = validateEvidenceFile({ name: file.name, mimeType: file.type, sizeBytes: file.size });
    if (!verdict.ok) {
      setPhotoError(verdict.reason ?? "Photo file problem.");
      setPhotoFile(null);
      return;
    }
    setPhotoFile(file);
  };

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const payload = stripEmpty(values) as Record<string, unknown>;
      if (photoFile) {
        const formData = new FormData();
        formData.append("files", photoFile);
        const uploaded = await adminFetch<{ files: Array<{ storageKey: string; scanStatus: string }> }>("/admin/evidence", {
          method: "POST",
          body: formData,
        });
        const first = uploaded.files[0];
        if (!first || first.scanStatus !== "CLEAN") {
          throw new Error("The photograph file was flagged by the content check, so it was not attached. Pick a different photo file.");
        }
        payload.photographStorageKey = first.storageKey;
      }
      const created = await adminPost<{ slug: string; fullName: string; href: string }>("/admin/records/officials", payload);
      return { message: `Official saved: ${created.fullName}, with ${tenures.fields.length} tenure record(s).`, href: created.href };
    }),
  );

  return (
    <FormShell title="Create an official with office tenures" description="Tenures are separate effective-dated records. Adding a second tenure never edits the first, and a former officeholder keeps resolving after a successor starts. Representation detail lives on the office each tenure points at.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="fullName" label="Full name" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" />
          <SelectField form={form} name="verificationStatus" label="Verification status" options={verificationOptions()} emptyLabel="Officially published (default)" />
          <TextField form={form} name="officialWebsiteUrl" label="Official website URL (optional)" />
          <TextField form={form} name="photographUrl" label="Photograph URL (optional)" hint="Or upload a photo file below. Either way a source record reference is required." />
          <TextField form={form} name="photographSourceRecordId" label="Photograph source record reference" hint="Required when a photograph URL or file is given (decision D-07)." />
          <TextField form={form} name="primarySourceRecordId" label="Source record reference (optional)" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="official-photo" className="text-sm font-medium text-foreground">Photograph file (optional)</label>
          <Input id="official-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => onPhoto(event.target.files)} />
          <p className="text-xs text-muted-foreground">JPG, PNG or WEBP up to 10 MB. The file is content-checked before it is stored and flagged files are never attached. File choices are not part of the autosaved draft.</p>
          {photoError ? <p className="text-xs text-destructive" role="alert">{photoError}</p> : null}
          {photoFile ? <p className="text-xs text-muted-foreground">{photoFile.name} selected.</p> : null}
        </div>
        <TextAreaField form={form} name="biography" label="Biography (optional)" rows={3} />

        <fieldset className="space-y-4 rounded-md border border-border p-4">
          <legend className="px-1 text-sm font-medium text-foreground">Office tenures</legend>
          {tenures.fields.map((field, index) => (
            <div key={field.id} className="grid gap-4 sm:grid-cols-2">
              <SelectField
                form={form}
                name={`tenures.${index}.officeId` as never}
                label={`Tenure ${index + 1}: office`}
                options={(options?.offices ?? []).map((office) => ({ value: office.id, label: `${office.title} (${office.tier})` }))}
                emptyLabel="Select an office"
              />
              <SelectField
                form={form}
                name={`tenures.${index}.partyId` as never}
                label={`Tenure ${index + 1}: political party (optional)`}
                options={(options?.parties ?? []).map((party) => ({ value: party.id, label: party.abbreviation ? `${party.name} (${party.abbreviation})` : party.name }))}
                emptyLabel="No party picked"
              />
              <TextField form={form} name={`tenures.${index}.startDate` as never} label={`Tenure ${index + 1}: start date`} type="date" />
              <TextField form={form} name={`tenures.${index}.endDate` as never} label={`Tenure ${index + 1}: end date (leave empty if current)`} type="date" hint="The end date is the inclusive last day in post." />
              <TextField form={form} name={`tenures.${index}.electionYear` as never} label={`Tenure ${index + 1}: election year (optional)`} type="number" />
              {tenures.fields.length > 1 ? (
                <div className="flex items-end">
                  <Button type="button" variant="outline" size="sm" onClick={() => tenures.remove(index)}>
                    Remove tenure {index + 1} from this form
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => tenures.append({ officeId: "", startDate: "" } as never)}
          >
            Add another tenure (a new record, the first stays unchanged)
          </Button>
        </fieldset>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Create official"}</Button>
      </form>
    </FormShell>
  );
}

const addTenureFormSchema = z.object({
  officialId: z.string().min(1, "official is required"),
  tenure: z.object({
    officeId: z.string().min(1, "office is required"),
    startDate: z.string().min(1, "start date is required"),
    endDate: z.union([z.string(), z.null()]).optional(),
    partyId: z.string().optional(),
    electionYear: z.number().optional(),
  }),
  reason: z.string().trim().min(10, "a reason of at least 10 characters is required"),
});

export function AddTenureForm({ options }: { options: AdminOptions | null }) {
  type Values = AddTenureBody & { officialId: string };
  const activeForm = useForm<Values>({
    resolver: zodResolver(addTenureFormSchema) as unknown as Resolver<Values>,
    defaultValues: { officialId: "", tenure: { officeId: "", startDate: "" }, reason: "" } as Values,
    mode: "onBlur",
  });
  const { clearDraft } = useFormAutosave(activeForm, "admin-draft-add-tenure");
  const { serverMessage, success, submitting, run } = useSubmit(activeForm, clearDraft);
  const officials = options?.officials ?? [];

  const onSubmit = activeForm.handleSubmit((values) =>
    run(async () => {
      const officialId = values.officialId;
      if (!officialId) throw new Error("Select the official first. Your tenure entries are kept.");
      const payload = stripEmpty({ tenure: values.tenure, reason: values.reason });
      await adminPost(`/admin/records/officials/${encodeURIComponent(officialId)}/tenures`, payload);
      return { message: "Tenure added as a new record. Earlier tenures were not edited." };
    }),
  );

  return (
    <FormShell title="Add a tenure to an existing official" description="This appends one new effective-dated tenure row. The official's earlier tenures keep their dates and stay resolvable, including after a successor is appointed to the office.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={activeForm as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField
            form={activeForm}
            name="officialId"
            label="Official"
            options={officials.map((official) => ({ value: official.id, label: official.fullName }))}
            emptyLabel="Select an official"
          />
          <SelectField
            form={activeForm}
            name="tenure.officeId"
            label="Office"
            options={(options?.offices ?? []).map((office) => ({ value: office.id, label: `${office.title} (${office.tier})` }))}
            emptyLabel="Select an office"
          />
          <TextField form={activeForm} name="tenure.startDate" label="Start date" type="date" />
          <TextField form={activeForm} name="tenure.endDate" label="End date (leave empty if current)" type="date" />
          <SelectField
            form={activeForm}
            name="tenure.partyId"
            label="Political party (optional)"
            options={(options?.parties ?? []).map((party) => ({ value: party.id, label: party.name }))}
            emptyLabel="No party picked"
          />
        </div>
        <ReasonField form={activeForm} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Add tenure"}</Button>
      </form>
    </FormShell>
  );
}

// --------------------------------------------------------------------- contract

export function ContractForm({ options }: { options: AdminOptions | null }) {
  type Values = CreateContractBody;
  const form = useAdminForm<Values>(createContractSchema, {
    title: "",
    procuringEntityId: "",
    reason: "",
  } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-contract");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ title: string; href: string }>("/admin/records/contracts", stripEmpty(values));
      return { message: `Contract saved: ${created.title}.`, href: created.href };
    }),
  );

  return (
    <FormShell title="Create a contract manually" description="The award amount is the award stage figure only. It is never a tender estimate, a budget amount or a payment total. Slugs never change after saving.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="title" label="Contract title" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" />
          <SelectField form={form} name="procuringEntityId" label="Procuring entity" options={(options?.institutions ?? []).map((i) => ({ value: i.id, label: i.name }))} emptyLabel="Select the procuring entity" />
          <SelectField form={form} name="contractorId" label="Contractor (existing record, optional)" options={(options?.contractors ?? []).map((c) => ({ value: c.id, label: c.name }))} emptyLabel="Or name a new contractor below" />
          <TextField form={form} name="contractorName" label="Contractor name (only for a new contractor)" />
          <TextField form={form} name="contractorRegistrationIdentifier" label="Contractor registration identifier (optional)" />
          <TextField form={form} name="awardValue" label="Award amount (award stage, NGN)" hint="Separate from any tender estimate and from payments." />
          <TextField form={form} name="currency" label="Currency (optional)" placeholder="NGN" />
          <TextField form={form} name="awardDate" label="Award date (optional)" type="date" />
          <TextField form={form} name="ocid" label="OCID (optional)" hint="Kept as the source identifier when published." />
          <TextField form={form} name="sourceIdentifier" label="Source identifier (optional)" />
          <TextField form={form} name="tenderUrl" label="Tender link (optional)" />
          <TextField form={form} name="method" label="Procurement method (optional)" />
          <TextField form={form} name="category" label="Category (optional)" />
          <TextField form={form} name="status" label="Status (optional)" placeholder="AWARDED" />
          <TextField form={form} name="budgetLineId" label="Linked budget line id (optional)" />
          <TextField form={form} name="projectId" label="Linked project id (optional)" />
          <TextField form={form} name="primarySourceRecordId" label="Source record reference (optional)" />
          <SelectField form={form} name="verificationStatus" label="Verification status" options={verificationOptions()} emptyLabel="Officially published (default)" />
        </div>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Create contract"}</Button>
      </form>
    </FormShell>
  );
}

export function ContractEditForm() {
  type Values = UpdateContractBody & { contractId: string };
  const form = useAdminForm<Values>(updateContractSchema as never, {
    contractId: "",
    reason: "",
  } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-contract-edit");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const { contractId, ...rest } = values as Values;
      if (!contractId) throw new Error("Contract id is required. Your entries are kept.");
      const updated = await adminPatch<{ href: string }>(`/admin/records/contracts/${encodeURIComponent(contractId)}`, stripEmpty(rest));
      return { message: "Contract updated. The slug and earlier award history are unchanged.", href: updated.href };
    }),
  );

  return (
    <FormShell title="Edit a contract manually" description="Only fields you fill in change. The previous and new values, your reason and your IP address land in the audit log. Changing the verification status needs the verification publish permission.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="contractId" label="Contract id" hint="The record id from the contract page or the API." />
          <TextField form={form} name="title" label="Title (optional)" />
          <TextField form={form} name="awardValue" label="Award amount (award stage, NGN, optional)" />
          <TextField form={form} name="awardDate" label="Award date (optional)" type="date" />
          <TextField form={form} name="method" label="Method (optional)" />
          <TextField form={form} name="category" label="Category (optional)" />
          <TextField form={form} name="status" label="Status (optional)" />
          <SelectField form={form} name="verificationStatus" label="Verification status (optional)" options={verificationOptions()} emptyLabel="Keep current status" />
        </div>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Save contract changes"}</Button>
      </form>
    </FormShell>
  );
}

// ---------------------------------------------------------------------- project

export function ProjectForm({ options }: { options: AdminOptions | null }) {
  type Values = CreateProjectBody;
  const form = useAdminForm<Values>(createProjectSchema, {
    title: "",
    tier: "STATE",
    fundingInstitutionId: "",
    implementingInstitutionId: "",
    locations: [{ stateId: "", locationLabel: "", isPrimary: true }],
    reason: "",
  } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-project");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const locations = useFieldArray({ control: form.control, name: "locations" });

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ title: string; href: string }>("/admin/records/projects", stripEmpty(values));
      return { message: `Project saved: ${created.title}.`, href: created.href };
    }),
  );

  return (
    <FormShell title="Create a project" description="Locations are a repeatable list, one row per place. Budget amount and contract amount are separate labelled inputs for two different money stages. A sponsoring official needs an evidence source record.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="title" label="Project title" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" />
          <SelectField form={form} name="tier" label="Government tier" options={tierOptions()} />
          <TextField form={form} name="category" label="Category (optional)" />
          <SelectField form={form} name="fundingInstitutionId" label="Funding institution" options={(options?.institutions ?? []).map((i) => ({ value: i.id, label: i.name }))} emptyLabel="Select the funding institution" />
          <SelectField form={form} name="implementingInstitutionId" label="Implementing institution" options={(options?.institutions ?? []).map((i) => ({ value: i.id, label: i.name }))} emptyLabel="Select the implementing agency" />
          <TextField form={form} name="budgetYear" label="Budget year (optional)" type="number" />
          <TextField form={form} name="budgetAmount" label="Budget amount (budget stage, NGN, optional)" hint="The budget stage figure for this project. Separate from the contract amount below." />
          <TextField form={form} name="contractAmount" label="Contract amount (award stage, NGN, optional)" hint="The award stage figure. Entering the same figure as the budget amount is rejected with an explanation." />
          <TextField form={form} name="budgetLineId" label="Linked budget line id (optional)" />
          <TextField form={form} name="contractId" label="Linked contract id (optional)" />
          <TextField form={form} name="sponsoringOfficialId" label="Sponsoring official id (optional)" />
          <TextField form={form} name="sponsoringEvidenceSourceRecordId" label="Sponsoring evidence source record" hint="Required when a sponsoring official is named." />
          <TextField form={form} name="startDate" label="Start date (optional)" type="date" />
          <TextField form={form} name="expectedCompletionDate" label="Expected completion (optional)" type="date" />
          <TextField form={form} name="actualCompletionDate" label="Actual completion (optional)" type="date" />
          <SelectField form={form} name="verificationStatus" label="Verification status" options={verificationOptions()} emptyLabel="Officially published (default)" />
          <TextField form={form} name="primarySourceRecordId" label="Source record reference (optional)" />
        </div>
        <TextAreaField form={form} name="description" label="Description (optional)" rows={3} />

        <fieldset className="space-y-4 rounded-md border border-border p-4">
          <legend className="px-1 text-sm font-medium text-foreground">Project locations</legend>
          {locations.fields.map((field, index) => (
            <div key={field.id} className="grid gap-4 sm:grid-cols-2">
              <SelectField form={form} name={`locations.${index}.stateId` as never} label={`Location ${index + 1}: state`} options={(options?.states ?? []).map((s) => ({ value: s.id, label: s.name }))} emptyLabel="Select a state" />
              <TextField form={form} name={`locations.${index}.lgaId` as never} label={`Location ${index + 1}: LGA id (optional)`} />
              <TextField form={form} name={`locations.${index}.wardId` as never} label={`Location ${index + 1}: ward id (optional)`} />
              <TextField form={form} name={`locations.${index}.locationLabel` as never} label={`Location ${index + 1}: location label`} hint="As published, for example the town or road name." />
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" {...form.register(`locations.${index}.isPrimary` as never)} />
                Primary location for this project
              </label>
              {locations.fields.length > 1 ? (
                <div>
                  <Button type="button" variant="outline" size="sm" onClick={() => locations.remove(index)}>
                    Remove location {index + 1} from this form
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => locations.append({ stateId: "", locationLabel: "" } as never)}>
            Add another location
          </Button>
        </fieldset>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Create project"}</Button>
      </form>
    </FormShell>
  );
}

// ------------------------------------------------------------------ data source

export function DataSourceForm({ options }: { options: AdminOptions | null }) {
  type Values = CreateDataSourceBody;
  const form = useAdminForm<Values>(createDataSourceSchema, {
    sourceName: "",
    sourceType: "csv",
    sourceUrl: "",
    governmentTier: "FEDERAL",
    dataCategory: "CONTRACTS",
    collectionFrequency: "MONTHLY",
    reason: "",
  } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-data-source");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ name: string; slug: string }>("/admin/sources", stripEmpty(values));
      return { message: `Data source saved: ${created.name} (${created.slug}). Type, URL, tier, category and collection frequency are stored.` };
    }),
  );

  return (
    <FormShell title="Configure a data source and connector" description="Stores the source type, URL, government tier, data category and collection frequency, plus the registered connector key. Credential fields are write-only: name the environment variable that holds the secret, never paste the secret itself. It is never shown back.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="sourceName" label="Source name" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" />
          <SelectField form={form} name="sourceType" label="Source type" options={CONNECTOR_SOURCE_TYPES.map((t) => ({ value: t, label: t.toUpperCase() }))} />
          <TextField form={form} name="sourceUrl" label="Source URL" type="url" />
          <SelectField form={form} name="governmentTier" label="Government tier" options={tierOptions()} />
          <SelectField form={form} name="dataCategory" label="Data category" options={DATA_CATEGORIES.map((c) => ({ value: c, label: c.toLowerCase().replace(/_/g, " ") }))} />
          <SelectField form={form} name="collectionFrequency" label="Collection frequency" options={COLLECTION_FREQUENCIES.map((f) => ({ value: f, label: f.toLowerCase().replace(/_/g, " ") }))} />
          <SelectField form={form} name="connectorKey" label="Connector key (registered list)" options={INGESTION_CONNECTOR_KEYS.map((k) => ({ value: k, label: k }))} emptyLabel="Default for the source type" />
          <SelectField form={form} name="publisherInstitutionId" label="Publisher institution (optional)" options={(options?.institutions ?? []).map((i) => ({ value: i.id, label: i.name }))} emptyLabel="No publisher picked" />
          <TextField form={form} name="publisherName" label="Publisher name as published (optional)" />
          <TextField form={form} name="licenceName" label="Licence name" hint="A licence note or licence name is required before the source can be active." />
          <TextField form={form} name="licenceUrl" label="Licence URL (optional)" type="url" />
          <TextField form={form} name="credentialEnvRef" label="Credential reference (environment variable NAME only)" hint="For example BPP_API_TOKEN. Never enter the secret value here: it is not stored in this form and never rendered back." />
        </div>
        <TextAreaField form={form} name="licenceNote" label="Licence note" rows={3} />
        <TextAreaField form={form} name="notes" label="Notes (optional)" rows={3} />
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" {...form.register("isActive")} />
          Active (requires a licence note or licence name)
        </label>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Save data source"}</Button>
      </form>
    </FormShell>
  );
}

// --------------------------------------------------------------- users and scopes

export function UserForm() {
  interface Values {
    name: string;
    email: string;
    password: string;
    roleKeys: string[];
    scopeType: string;
    stateId: string;
    lgaId: string;
    dataset: string;
    module: string;
    reason: string;
  }
  const form = useForm<Values>({
    defaultValues: { name: "", email: "", password: "", roleKeys: [], scopeType: "", stateId: "", lgaId: "", dataset: "", module: "", reason: "" },
    mode: "onBlur",
  });
  const { clearDraft } = useFormAutosave(form, "admin-draft-user");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ id: string }>("/admin/users", {
        name: values.name,
        email: values.email,
        password: values.password,
        roleKeys: values.roleKeys,
      });
      let scopeNote = "";
      if (values.scopeType) {
        const scope: Record<string, string> = { type: values.scopeType };
        if (values.stateId) scope.stateId = values.stateId;
        if (values.lgaId) scope.lgaId = values.lgaId;
        if (values.dataset) scope.dataset = values.dataset;
        if (values.module) scope.module = values.module;
        await adminPost(`/admin/users/${created.id}/scopes`, { scope, reason: values.reason || undefined });
        scopeNote = " Geographic scope assigned.";
      }
      return { message: `User saved.${scopeNote} Role assignment is audited with your reason and IP address.` };
    }),
  );

  return (
    <FormShell title="Create a user, assign roles and a geographic scope" description="Accounts exist only for staff and verified contributors. Public visitors have no account row. A regional moderator scope limits every queue they see.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="name" label="Full name" />
          <TextField form={form} name="email" label="Email" type="email" autoComplete="email" />
          <TextField form={form} name="password" label="Temporary password" type="password" autoComplete="new-password" hint="At least 10 characters. It is hashed by the API and never shown back." />
        </div>
        <fieldset className="rounded-md border border-border p-4">
          <legend className="px-1 text-sm font-medium text-foreground">Roles</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLE_KEYS.filter((key) => key !== "PUBLIC_VISITOR").map((key) => (
              <label key={key} className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" value={key} {...form.register("roleKeys")} />
                {key.toLowerCase().replace(/_/g, " ")}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Public Visitor is not assignable: visitors have no account row.</p>
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField
            form={form}
            name="scopeType"
            label="Geographic scope (optional)"
            options={["NATIONWIDE", "FEDERAL", "STATE", "LGA", "WARD", "DATASET", "MODULE"].map((t) => ({ value: t, label: t.toLowerCase() }))}
            emptyLabel="No scope assigned in this form"
          />
          <TextField form={form} name="stateId" label="Scope state id" hint="Required for STATE, LGA and WARD scopes." />
          <TextField form={form} name="lgaId" label="Scope LGA id" hint="Required for LGA and WARD scopes." />
          <TextField form={form} name="dataset" label="Scope dataset" hint="Required for a DATASET scope." />
          <TextField form={form} name="module" label="Scope module" hint="Required for a MODULE scope." />
        </div>
        <TextAreaField form={form} name="reason" label="Reason (used for the scope audit row, optional)" rows={2} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Create user"}</Button>
      </form>
    </FormShell>
  );
}

// ---------------------------------------------- categories, verification, reports

export function CategoryForm() {
  type Values = CreateCategoryBody;
  const form = useAdminForm<Values>(createCategorySchema, { name: "", family: "PROJECT_CATEGORY", reason: "" } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-category");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ name: string; family: string }>("/admin/categories", stripEmpty(values));
      return { message: `Category saved: ${created.name} (${created.family}).` };
    }),
  );
  return (
    <FormShell title="Create a category" description="Platform Administrators only. Categories are a managed catalogue by family; existing free-text values on records stay valid.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="name" label="Category name" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" />
          <SelectField form={form} name="family" label="Family" options={CATEGORY_FAMILIES.map((f) => ({ value: f, label: f.toLowerCase().replace(/_/g, " ") }))} />
        </div>
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Create category"}</Button>
      </form>
    </FormShell>
  );
}

export function VerificationRequestForm() {
  type Values = CreateVerificationRequestBody;
  const form = useAdminForm<Values>(createVerificationRequestSchema, { subjectType: "CONTRACT", subjectId: "", reason: "" } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-verification-request");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ id: string }>("/admin/verification-requests", stripEmpty(values));
      return { message: `Verification request opened (${created.id}). It is assignable from the moderation queue.` };
    }),
  );
  return (
    <FormShell title="Request verification of a record" description="Creates a tracked verification work item for a reviewer. Closing it later needs a reason and lands in the audit log.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField form={form} name="subjectType" label="Subject record type" options={VERIFICATION_SUBJECT_TYPES.map((t) => ({ value: t, label: t.toLowerCase().replace(/_/g, " ") }))} />
          <TextField form={form} name="subjectId" label="Subject record id or slug" />
          <TextField form={form} name="subjectLabel" label="Subject label (optional)" />
          <TextField form={form} name="assigneeId" label="Assignee user id (optional)" />
          <TextField form={form} name="dueAt" label="Due date and time (optional)" type="datetime-local" />
        </div>
        <ReasonField form={form} hint="Why this record needs a second check. Saved with the request in the audit log." />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Open verification request"}</Button>
      </form>
    </FormShell>
  );
}

export function PublishedReportForm() {
  type Values = CreatePublishedReportBody;
  const form = useAdminForm<Values>(createPublishedReportSchema, { title: "", summary: "", body: "", status: "DRAFT", reason: "" } as Values);
  const { clearDraft } = useFormAutosave(form, "admin-draft-published-report");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      const created = await adminPost<{ slug: string; status: string; href: string }>("/admin/published-reports", stripEmpty(values));
      return {
        message: created.status === "PUBLISHED" ? "Report published." : "Draft saved. Publish it when the methodology note and coverage statement are complete.",
        href: created.href,
      };
    }),
  );
  return (
    <FormShell title="Publish an analytical report" description="Publishing requires a methodology note and a coverage statement. Drafts are never public.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="title" label="Title" />
          <TextField form={form} name="slug" label="Slug (optional, auto-generated)" />
          <SelectField form={form} name="status" label="Status" options={[{ value: "DRAFT", label: "Draft" }, { value: "PUBLISHED", label: "Published" }]} />
        </div>
        <TextAreaField form={form} name="summary" label="Summary" rows={3} />
        <TextAreaField form={form} name="body" label="Body" rows={10} />
        <TextAreaField form={form} name="methodologyNote" label="Methodology note" hint="Required before publishing." rows={3} />
        <TextAreaField form={form} name="coverageStatement" label="Coverage statement" hint="Required before publishing: what is covered, what is missing." rows={3} />
        <ReasonField form={form} />
        <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Save report"}</Button>
      </form>
    </FormShell>
  );
}

// ------------------------------------------------------------------------ import

export function ImportForm() {
  interface Values {
    connectorKey: string;
    dataSourceSlug: string;
    sourceUrl: string;
    documentTitle: string;
    dryRun: boolean;
    recordsText: string;
    reasonNote: string;
  }
  const form = useForm<Values>({
    defaultValues: { connectorKey: "generic-csv", dataSourceSlug: "", sourceUrl: "", documentTitle: "", dryRun: false, recordsText: "", reasonNote: "" },
  });
  const { clearDraft } = useFormAutosave(form, "admin-draft-import");
  const { serverMessage, success, submitting, run } = useSubmit(form, clearDraft);
  const [fileName, setFileName] = React.useState("");
  const [fileBase64, setFileBase64] = React.useState("");
  const [dryRunResult, setDryRunResult] = React.useState<string | null>(null);

  const onFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      setFileBase64(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.readAsDataURL(file);
  };

  const onSubmit = form.handleSubmit((values) =>
    run(async () => {
      let records: unknown[] | undefined;
      if (values.recordsText.trim()) {
        const parsed = JSON.parse(values.recordsText) as unknown;
        if (!Array.isArray(parsed)) throw new Error("Records must be a JSON array. Your entries are kept.");
        records = parsed;
      }
      const payload: Record<string, unknown> = {
        connectorKey: values.connectorKey,
        dryRun: Boolean(values.dryRun),
      };
      if (values.dataSourceSlug.trim()) payload.dataSourceSlug = values.dataSourceSlug.trim();
      if (values.sourceUrl.trim()) payload.sourceUrl = values.sourceUrl.trim();
      if (values.documentTitle.trim()) payload.documentTitle = values.documentTitle.trim();
      if (fileBase64) payload.contentBase64 = fileBase64;
      if (records) payload.records = records;

      if (values.dryRun) {
        const result = await adminPost<{ fetched: number; valid: number; failed: number; errors: string[] }>("/admin/imports/dry-run", payload);
        setDryRunResult(
          `Dry run finished: ${result.fetched} fetched, ${result.valid} valid, ${result.failed} failed. ${result.errors.slice(0, 5).join(" ")} Nothing was stored.`,
        );
        return { message: "Dry run complete. Nothing was stored or enqueued." };
      }
      const created = await adminPost<{ id: string; status: string }>("/admin/imports", payload);
      return { message: `Import job queued (${created.id}, status ${created.status}). Rows appear in import reviews before anything publishes.` };
    }),
  );

  return (
    <FormShell title="Import a budget or contract dataset" description="The dry-run flag fetches, normalises and validates without storing anything. A real import only stages rows into the review queue: nothing publishes until a moderator approves it, and the approval is audited.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormErrorSummary form={form as never} serverMessage={serverMessage} />
        <SuccessBox success={success} />
        {dryRunResult ? (
          <p className="rounded-md border border-border bg-background p-3 text-sm" role="status">{dryRunResult}</p>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField form={form} name="connectorKey" label="Connector" options={INGESTION_CONNECTOR_KEYS.map((k) => ({ value: k, label: k }))} />
          <TextField form={form} name="dataSourceSlug" label="Data source slug (optional)" />
          <TextField form={form} name="sourceUrl" label="Source URL (optional)" type="url" />
          <TextField form={form} name="documentTitle" label="Document title (optional)" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="import-file" className="text-sm font-medium text-foreground">Dataset file (CSV, Excel or PDF, optional)</label>
          <Input id="import-file" type="file" accept=".csv,.xlsx,.xls,.pdf" onChange={(event) => onFile(event.target.files)} />
          {fileName ? <p className="text-xs text-muted-foreground">{fileName} loaded. File content is not part of the autosaved draft.</p> : null}
        </div>
        <TextAreaField form={form} name="recordsText" label="Or paste records as a JSON array (optional)" hint="For API and inline imports, for example a dry run against copied records." rows={4} />
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" {...form.register("dryRun")} />
          Dry run: validate and report without storing anything
        </label>
        <TextAreaField form={form} name="reasonNote" label="Operator note (optional, kept in this form only)" rows={2} />
        <Button type="submit" disabled={submitting}>{submitting ? "Working..." : "Run import or dry run"}</Button>
      </form>
    </FormShell>
  );
}
