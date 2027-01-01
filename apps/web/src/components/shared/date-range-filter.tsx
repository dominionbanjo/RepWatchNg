"use client";

import { CalendarIcon } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface DateRange {
  from?: Date;
  to?: Date;
}

export interface DateRangeFilterProps {
  value?: DateRange;
  onChange?: (range: DateRange) => void;
  className?: string;
}

function DateButton({
  label,
  date,
  onSelect,
}: {
  label: string;
  date?: Date;
  onSelect: (date: Date | undefined) => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn(
            "w-full justify-start text-left font-normal",
            !date && "text-muted-foreground",
          )}
          aria-label={`${label}: ${date ? formatDate(date) : "not set"}`}
        >
          <CalendarIcon aria-hidden="true" />
          {date ? formatDate(date) : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={date}
          onSelect={(next) => {
            onSelect(next);
            setOpen(false);
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}

/** From/to date picker used inside a FilterBar. */
function DateRangeFilter({ value, onChange, className }: DateRangeFilterProps) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="min-w-36 flex-1">
        <DateButton
          label="From date"
          date={value?.from}
          onSelect={(from) => onChange?.({ ...value, from })}
        />
      </div>
      <span className="text-xs text-muted-foreground">to</span>
      <div className="min-w-36 flex-1">
        <DateButton
          label="To date"
          date={value?.to}
          onSelect={(to) => onChange?.({ ...value, to })}
        />
      </div>
    </div>
  );
}

export { DateRangeFilter };
