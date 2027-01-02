"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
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
import { apiBase } from "@/lib/api";

export interface SearchCommandItem {
  id: string;
  label: string;
  sublabel?: string;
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

interface LiveHit {
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}
interface LiveGroup {
  key: string;
  label: string;
  hits: LiveHit[];
}

/**
 * Global search entry point (blueprint Sections 7.6 and 11, FR-20).
 * With no items prop it queries the Stage 11 grouped search endpoint
 * (Meilisearch with a database fallback behind /api/v1/search) as the
 * user types and renders one CommandGroup per result group, each hit
 * linking to its own detail page type. Pages that pass static items
 * (the style preview) keep the original behaviour. Cmd-K toggles.
 */
function SearchCommand({
  items,
  placeholder = "Search states, LGAs, officials, budgets, contracts…",
  shortcut = true,
  className,
}: SearchCommandProps) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [liveGroups, setLiveGroups] = React.useState<LiveGroup[]>([]);
  const live = items === undefined;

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

  React.useEffect(() => {
    if (!live || !open) return;
    const text = query.trim();
    if (!text) {
      setLiveGroups([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${apiBase()}/api/v1/search?q=${encodeURIComponent(text)}`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body = (await response.json()) as { groups?: LiveGroup[] };
        setLiveGroups(body.groups ?? []);
      } catch {
        // Search degrades to the empty state; the /search page still works.
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [live, open, query]);

  const staticGroups = React.useMemo(() => {
    const byGroup = new Map<string, SearchCommandItem[]>();
    for (const item of items ?? []) {
      const group = item.group ?? "Results";
      const list = byGroup.get(group) ?? [];
      list.push(item);
      byGroup.set(group, list);
    }
    return Array.from(byGroup.entries());
  }, [items]);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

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
        <CommandInput placeholder={placeholder} onValueChange={setQuery} />
        <CommandList>
          <CommandEmpty>
            {query.trim()
              ? "No results found. Try a state, an LGA, a name, a contract reference or a budget code."
              : "Type to search locations, officials, institutions, budgets, contracts, contractors, projects and documents."}
          </CommandEmpty>
          {live
            ? liveGroups.map((group) => (
                <CommandGroup key={group.key} heading={group.label}>
                  {group.hits.map((hit) => (
                    <CommandItem
                      key={`${group.key}:${hit.id}`}
                      value={`${hit.title} ${hit.subtitle ?? ""} ${group.label} ${hit.href}`}
                      onSelect={() => go(hit.href)}
                    >
                      <Search aria-hidden="true" className="text-muted-foreground" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{hit.title}</span>
                        {hit.subtitle ? <span className="truncate text-xs text-muted-foreground">{hit.subtitle}</span> : null}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))
            : staticGroups.map(([group, groupItems]) => (
                <CommandGroup key={group} heading={group}>
                  {groupItems.map((item) => (
                    <CommandItem
                      key={item.id}
                      value={item.label}
                      onSelect={() => {
                        setOpen(false);
                        if (item.href) {
                          router.push(item.href);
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
          {!live && (items?.length ?? 0) === 0 ? (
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
