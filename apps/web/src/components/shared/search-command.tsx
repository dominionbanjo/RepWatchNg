"use client";

import { Search } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

export interface SearchCommandItem {
  id: string;
  label: string;
  group?: string;
  onSelect?: () => void;
  href?: string;
}

export interface SearchCommandProps {
  items?: SearchCommandItem[];
  placeholder?: string;
  /** Listen for the Cmd-K / Ctrl-K shortcut. Defaults to true. */
  shortcut?: boolean;
  className?: string;
}

/**
 * Global search entry point (Section 7.5 application mapping: Command
 * for global search). Renders a search-shaped button that opens the
 * command dialog; Cmd-K or Ctrl-K opens it from anywhere. Pages pass
 * their own result items; the full-text search service lands in Stage 11.
 */
function SearchCommand({
  items = [],
  placeholder = "Search records, contracts, officials…",
  shortcut = true,
  className,
}: SearchCommandProps) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!shortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shortcut]);

  const groups = React.useMemo(() => {
    const byGroup = new Map<string, SearchCommandItem[]>();
    for (const item of items) {
      const group = item.group ?? "Results";
      const list = byGroup.get(group) ?? [];
      list.push(item);
      byGroup.set(group, list);
    }
    return Array.from(byGroup.entries());
  }, [items]);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={`w-full justify-start gap-2 font-normal text-muted-foreground sm:w-64 ${className ?? ""}`}
        onClick={() => setOpen(true)}
        aria-label="Open search"
      >
        <Search aria-hidden="true" />
        <span className="flex-1 text-left">Search</span>
        <kbd className="pointer-events-none hidden h-5 select-none items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground sm:flex">
          Ctrl K
        </kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description={placeholder}>
        <CommandInput placeholder={placeholder} />
        <CommandList>
          <CommandEmpty>No results found. Try a different search.</CommandEmpty>
          {groups.map(([group, groupItems]) => (
            <CommandGroup key={group} heading={group}>
              {groupItems.map((item) => (
                <CommandItem
                  key={item.id}
                  value={item.label}
                  onSelect={() => {
                    setOpen(false);
                    if (item.href) {
                      window.location.href = item.href;
                    } else {
                      item.onSelect?.();
                    }
                  }}
                >
                  <Search aria-hidden="true" className="text-muted-foreground" />
                  {item.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
          {items.length === 0 ? (
            <CommandGroup heading="Search">
              <CommandItem value="search help" disabled>
                Full-text search arrives with the public API and search stage.
              </CommandItem>
            </CommandGroup>
          ) : null}
        </CommandList>
      </CommandDialog>
    </>
  );
}

export { SearchCommand };
