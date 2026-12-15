"use client";

import { Download, FileJson, FileSpreadsheet } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ExportMenuProps {
  onExportCsv?: () => void;
  onExportJson?: () => void;
  hrefCsv?: string;
  hrefJson?: string;
  disabled?: boolean;
  className?: string;
}

/** Export dropdown for datasets (CSV and JSON). Public downloads need no account. */
function ExportMenu({ onExportCsv, onExportJson, hrefCsv, hrefJson, disabled, className }: ExportMenuProps) {
  const hasAction = Boolean(onExportCsv || onExportJson || hrefCsv || hrefJson);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled || !hasAction} className={className}>
          <Download aria-hidden="true" />
          Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {hrefCsv ? (
          <DropdownMenuItem asChild>
            <a href={hrefCsv}>
              <FileSpreadsheet aria-hidden="true" />
              Download CSV
            </a>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onExportCsv} disabled={!onExportCsv}>
            <FileSpreadsheet aria-hidden="true" />
            Download CSV
          </DropdownMenuItem>
        )}
        {hrefJson ? (
          <DropdownMenuItem asChild>
            <a href={hrefJson}>
              <FileJson aria-hidden="true" />
              Download JSON
            </a>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onExportJson} disabled={!onExportJson}>
            <FileJson aria-hidden="true" />
            Download JSON
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export { ExportMenu };
