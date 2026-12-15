"use client";

import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type { ColumnDef };

export type DataTableDensity = "compact" | "comfortable";

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  /** Loading renders skeleton rows in place of data (Section 7.7 rule 3). */
  loading?: boolean;
  /** Error renders the error state with a retry when onRetry is set. */
  error?: string | Error | null;
  onRetry?: () => void;
  errorTitle?: string;
  errorDescription?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  /** Compact is the default density (Section 7.4); comfortable adds padding. */
  density?: DataTableDensity;
  pageSize?: number;
  /** Accessible name for the table region. */
  caption?: string;
  className?: string;
}

/**
 * Shared data table on TanStack Table with sorting, client pagination
 * and the four locked states: loading, empty, error and populated.
 * Server-paginated tables (Stage 6 explorers) pass manual pagination
 * through their own data layer and reuse the state blocks from this
 * file via the exported EmptyState and ErrorState components.
 */
function DataTable<TData>({
  columns,
  data,
  loading = false,
  error = null,
  onRetry,
  errorTitle,
  errorDescription,
  emptyTitle = "No records found",
  emptyDescription = "No records match the current filters. Try widening the search.",
  emptyAction,
  density = "compact",
  pageSize = 10,
  caption,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize } },
  });

  const padding = density === "compact" ? "px-2 py-1.5" : "px-3 py-3";

  if (error) {
    return (
      <ErrorState
        title={errorTitle}
        description={
          errorDescription ??
          (error instanceof Error ? error.message : String(error))
        }
        onRetry={onRetry}
        className={className}
      />
    );
  }

  if (!loading && data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
        className={className}
      />
    );
  }

  const rows = table.getRowModel().rows;

  return (
    <div className={cn("space-y-3", className)}>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <Table>
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sortDirection = header.column.getIsSorted();
                  return (
                    <TableHead key={header.id} className={padding}>
                      {canSort ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="-ml-2 h-auto px-2 py-1 font-medium text-muted-foreground hover:text-foreground"
                          onClick={() => header.column.toggleSorting(sortDirection === "asc")}
                          aria-label={`Sort by ${header.column.id}`}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sortDirection === "asc" ? (
                            <ArrowUp aria-hidden="true" />
                          ) : sortDirection === "desc" ? (
                            <ArrowDown aria-hidden="true" />
                          ) : (
                            <ArrowUpDown aria-hidden="true" className="opacity-50" />
                          )}
                        </Button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: Math.min(pageSize, 5) }).map((_, rowIndex) => (
                <TableRow key={`loading-${rowIndex}`} aria-hidden="true">
                  {columns.map((_, cellIndex) => (
                    <TableCell key={cellIndex} className={padding}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className={padding}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {!loading ? (
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground" role="status">
            {data.length} record{data.length === 1 ? "" : "s"} · page{" "}
            {table.getState().pagination.pageIndex + 1} of{" "}
            {Math.max(table.getPageCount(), 1)}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              <ChevronLeft aria-hidden="true" />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              Next
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export { DataTable };
