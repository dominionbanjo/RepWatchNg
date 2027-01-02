"use client";

import * as React from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { adminFetch, adminErrorMessage } from "@/lib/admin-api";
import { formatNumber } from "@/lib/format";

export interface AdminSectionEndpoint {
  label: string;
  path: string;
}

type Row = Record<string, unknown>;

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "Not published";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "string") return value.length > 140 ? `${value.slice(0, 140)}...` : value;
  const text = JSON.stringify(value);
  return text.length > 140 ? `${text.slice(0, 140)}...` : text;
}

/** Pull row sections out of list payloads, public envelopes, or sectioned objects. */
function sectionsOf(payload: unknown, fallbackLabel: string): Array<{ label: string; rows: Row[] }> {
  if (Array.isArray(payload)) {
    return [{ label: fallbackLabel, rows: payload as Row[] }];
  }
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) {
      return [{ label: fallbackLabel, rows: record.data as Row[] }];
    }
    const sections = Object.entries(record)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, value]) => ({ label: key, rows: value as Row[] }));
    if (sections.length > 0) return sections;
    return [{ label: fallbackLabel, rows: [record] }];
  }
  return [{ label: fallbackLabel, rows: [] }];
}

function RowTable({ rows }: { rows: Row[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No records returned for this section yet.</p>;
  }
  const columns: string[] = [];
  for (const row of rows.slice(0, 20)) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key);
    }
  }
  const shown = columns.slice(0, 8);
  return (
    <div className="table-scroll">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr>
            {shown.map((key) => (
              <th key={key} scope="col" className="border-b border-border px-2 py-1.5 font-medium">
                {key}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 50).map((row, index) => (
            <tr key={index} className="border-b border-border/60 last:border-0">
              {shown.map((key) => (
                <td key={key} className="max-w-[260px] px-2 py-1.5 align-top">
                  {cellText(row[key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Stage 13 admin section reader: fetches the section endpoint(s)
 * through the staff token, then renders each returned collection as
 * an accessible table inside a contained-scroll wrapper (usable at
 * 360px without page-level overflow). Errors and empty sets are
 * stated plainly; counts note when only the first 50 rows render.
 */
function AdminSectionTable({ endpoints }: { endpoints: AdminSectionEndpoint[] }) {
  const [state, setState] = React.useState<{
    loading: boolean;
    sections: Array<{ label: string; rows: Row[] }>;
    error: string | null;
  }>({ loading: true, sections: [], error: null });

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all: Array<{ label: string; rows: Row[] }> = [];
        for (const endpoint of endpoints) {
          const payload = await adminFetch<unknown>(endpoint.path);
          all.push(...sectionsOf(payload, endpoint.label));
        }
        if (!cancelled) setState({ loading: false, sections: all, error: null });
      } catch (error) {
        if (!cancelled) {
          setState({ loading: false, sections: [], error: adminErrorMessage(error) });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [endpoints]);

  if (state.loading) {
    return <p className="text-sm text-muted-foreground">Loading this section from the staff API.</p>;
  }
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error} Your role or geographic scope may not include this section.
      </p>
    );
  }
  return (
    <div className="space-y-6">
      {state.sections.map((section, index) => (
        <Card key={`${section.label}-${index}`}>
          <CardHeader>
            <CardTitle className="text-base">{section.label}</CardTitle>
          </CardHeader>
          <CardContent>
            <RowTable rows={section.rows} />
            {section.rows.length > 50 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Showing the first 50 of {formatNumber(section.rows.length)} rows returned.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export { AdminSectionTable };
