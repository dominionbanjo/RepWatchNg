"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarDays, FileText, Landmark, MapPin, Search, TrendingUp } from "lucide-react";
import * as React from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import * as z from "zod";

import { AllocationTrendChart } from "@/components/charts/allocation-trend-chart";
import { BudgetBreakdownChart } from "@/components/charts/budget-breakdown-chart";
import { ContractsOverTimeChart } from "@/components/charts/contracts-over-time-chart";
import { ExpenditureChart } from "@/components/charts/expenditure-chart";
import { ProjectStatusChart } from "@/components/charts/project-status-chart";
import { ProjectMap } from "@/components/geography/project-map";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Combobox } from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  AuditTimeline,
  type AuditTimelineEntry,
} from "@/components/shared/audit-timeline";
import { DataSourceBadge } from "@/components/shared/data-source-badge";
import { DataTable, type DataTableProps } from "@/components/shared/data-table";
import { DateRangeFilter } from "@/components/shared/date-range-filter";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { ExportMenu } from "@/components/shared/export-menu";
import { FilterBar, FilterField } from "@/components/shared/filter-bar";
import { LoadingState } from "@/components/shared/loading-state";
import { LocationSelector } from "@/components/shared/location-selector";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { SearchCommand } from "@/components/shared/search-command";
import { SourceDocumentCard } from "@/components/shared/source-document-card";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { formatDate } from "@/lib/format";

/**
 * Style preview for the Stage 3 design system (docs/blueprint/03-design-tokens.md).
 * Shows every token and the shared patterns in use with sample data only.
 * Real records arrive with the explorer stages.
 */

const COLOR_TOKENS = [
  { name: "primary", token: "bg-primary", hex: "#174C3A", usage: "Primary buttons, navigation" },
  { name: "primary-hover", token: "bg-primary-hover", hex: "#103D2E", usage: "Hover and active states" },
  { name: "accent", token: "bg-accent", hex: "#DDF2E3", usage: "Highlights, selected rows" },
  { name: "background", token: "bg-background", hex: "#F7F9F7", usage: "Main application background" },
  { name: "surface / card", token: "bg-card", hex: "#FFFFFF", usage: "Cards and dialogs" },
  { name: "foreground", token: "bg-foreground", hex: "#17231E", usage: "Main text" },
  { name: "muted-foreground", token: "bg-muted-foreground", hex: "#68776F", usage: "Secondary text" },
  { name: "muted (tint)", token: "bg-muted", hex: "#EEF3EF", usage: "Tab tracks, subtle fills" },
  { name: "border", token: "bg-border", hex: "#E4EAE5", usage: "Dividers and borders" },
  { name: "success", token: "bg-success", hex: "#16834A", usage: "Verified, completed" },
  { name: "warning", token: "bg-warning", hex: "#B7791F", usage: "Pending, attention" },
  { name: "destructive", token: "bg-destructive", hex: "#C43D3D", usage: "Rejected, error" },
  { name: "info", token: "bg-info", hex: "#3478B9", usage: "Informational status" },
] as const;

interface ContractRow {
  contract: string;
  entity: string;
  awardValue: string | null;
  status: string;
  verification: "OFFICIALLY_PUBLISHED" | "INDEPENDENTLY_VERIFIED" | "COMMUNITY_REPORTED";
  source: string;
}

const CONTRACTS: ContractRow[] = [
  {
    contract: "Rehabilitation of Aba-Owerri Road, Aba North",
    entity: "Abia State Ministry of Works",
    awardValue: "1250000000",
    status: "ONGOING",
    verification: "INDEPENDENTLY_VERIFIED",
    source: "Abia State budget book 2026",
  },
  {
    contract: "Supply of textbooks to public primary schools",
    entity: "State Universal Basic Education Board",
    awardValue: "482500000.75",
    status: "COMPLETED",
    verification: "OFFICIALLY_PUBLISHED",
    source: "BPP awards portal",
  },
  {
    contract: "Rural water scheme, Umuahia North (community report)",
    entity: "Local Government Council",
    awardValue: null,
    status: "PENDING_REVIEW",
    verification: "COMMUNITY_REPORTED",
    source: "Citizen report RW-2026-0114",
  },
];

const contractColumns: DataTableProps<ContractRow>["columns"] = [
  { accessorKey: "contract", header: "Contract" },
  { accessorKey: "entity", header: "Procuring entity" },
  {
    accessorKey: "awardValue",
    header: "Award value",
    cell: ({ row }) => <Money value={row.original.awardValue} className="text-right" />,
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    accessorKey: "verification",
    header: "Verification",
    cell: ({ row }) => <VerificationIndicator status={row.original.verification} />,
  },
  {
    accessorKey: "source",
    header: "Source",
    cell: ({ row }) => <DataSourceBadge sourceName={row.original.source} />,
  },
];

const MANY_CONTRACTS: ContractRow[] = Array.from({ length: 12 }, (_, index) => ({
  contract: `Contract ${index + 1}: community project batch ${index + 1}`,
  entity: index % 2 === 0 ? "Abia State Ministry of Works" : "Lagos State Public Works",
  awardValue: String(150_000_000 + index * 27_500_000),
  status: index % 3 === 0 ? "COMPLETED" : index % 3 === 1 ? "ONGOING" : "AWARDED",
  verification: index % 2 === 0 ? "INDEPENDENTLY_VERIFIED" : "OFFICIALLY_PUBLISHED",
  source: "Sample preview data",
}));

const STATES = [
  { id: "state-abia", name: "Abia" },
  { id: "state-lagos", name: "Lagos" },
  { id: "state-kano", name: "Kano" },
];
const LGAS = [
  { id: "lga-aba-north", name: "Aba North", stateId: "state-abia" },
  { id: "lga-aba-south", name: "Aba South", stateId: "state-abia" },
  { id: "lga-osisioma", name: "Osisioma", stateId: "state-abia" },
  { id: "lga-ikeja", name: "Ikeja", stateId: "state-lagos" },
  { id: "lga-eti-osa", name: "Eti-Osa", stateId: "state-lagos" },
  { id: "lga-kano-municipal", name: "Kano Municipal", stateId: "state-kano" },
];

const AUDIT_ENTRIES: AuditTimelineEntry[] = [
  {
    id: "audit-2",
    action: "moderation.approve",
    actorLabel: "Regional Moderator (Abia)",
    createdAt: "2026-12-15T10:30:00.000Z",
    previousValue: { status: "PENDING_REVIEW" },
    newValue: { status: "APPROVED_AND_PUBLISHED" },
    reason: "Evidence photograph and budget line match",
  },
  {
    id: "audit-1",
    action: "verification.publish",
    actorLabel: "Verification Moderator",
    createdAt: "2026-12-14T15:05:00.000Z",
    previousValue: { verificationStatus: "OFFICIALLY_PUBLISHED" },
    newValue: { verificationStatus: "INDEPENDENTLY_VERIFIED" },
  },
];

const formSchema = z.object({
  reporterName: z.string().min(2, "Please give your full name"),
  email: z.string().email("Enter a valid email address"),
});
type FormValues = z.infer<typeof formSchema>;

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export default function StylePreviewPage() {
  const [tableState, setTableState] = React.useState<"populated" | "loading" | "empty" | "error">(
    "populated",
  );
  const [retries, setRetries] = React.useState(0);
  const [calendarDate, setCalendarDate] = React.useState<Date | undefined>(new Date(2026, 11, 15));
  const [range, setRange] = React.useState<{ from?: Date; to?: Date }>({});
  const [comboboxValue, setComboboxValue] = React.useState<string | undefined>(undefined);
  const [selectValue, setSelectValue] = React.useState<string | undefined>(undefined);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { reporterName: "", email: "" },
  });

  return (
    <main className="mx-auto w-full max-w-content space-y-14 px-6 py-10">
      <Toaster />
      <PageHeader
        title="RepWatch NG design system"
        description="Stage 3 style preview: every token from docs/blueprint/03-design-tokens.md and the shared patterns with sample data. Real records arrive with the explorer stages."
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="/">Home</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Style preview</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        actions={
          <SearchCommand
            items={[
              { id: "s1", label: "Aba North contracts", group: "Samples" },
              { id: "s2", label: "FAAC allocations 2026", group: "Samples" },
            ]}
          />
        }
      />

      <Section title="Colour tokens" description="The restrained green palette (Section 7.2). Party colours are never used as branding.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {COLOR_TOKENS.map((token) => (
            <Card key={token.name} className="overflow-hidden">
              <div className={`h-14 border-b border-border ${token.token}`} aria-hidden="true" />
              <CardContent className="space-y-0.5 pt-3">
                <p className="text-sm font-medium">{token.name}</p>
                <p className="font-mono text-xs tabular-nums text-muted-foreground">{token.hex}</p>
                <p className="text-xs text-muted-foreground">{token.usage}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Typography" description="Inter for interface text, Geist Mono for figures and contract references, weights 400 to 700.">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Inter regular 400</CardTitle>
              <CardDescription>The quick brown fox jumps over the lazy dog.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="font-medium">Inter medium 500: Aba North allocations</p>
              <p className="font-semibold">Inter semibold 600: Aba North allocations</p>
              <p className="font-bold">Inter bold 700: Aba North allocations</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Geist Mono figures</CardTitle>
              <CardDescription>Contract references and money stay aligned.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 font-mono text-sm tabular-nums">
              <p>OCDS-63d matching columns</p>
              <p>BPP-2026-AB-0114</p>
              <p>₦1,250,000,000.00</p>
              <p>₦482,500,000.75</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tabular numerals</CardTitle>
              <CardDescription>Digits take equal width in tables and stats.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="font-mono tabular-nums">111,111,111.11</p>
              <p className="font-mono tabular-nums">999,999,999.99</p>
              <p className="text-sm text-muted-foreground">
                Formatted by Money from packages/shared, never preformatted by the API.
              </p>
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section title="Layout limits" description="1440px content width, 256px dashboard sidebar, 72px header inside the 68 to 76px band, 4px spacing scale (Tailwind defaults).">
        <div className="space-y-3">
          <div className="flex h-header items-center justify-between rounded-lg border border-border bg-card px-4">
            <span className="text-sm font-medium">Header bar (h-header = 72px)</span>
            <NavigationMenu>
              <NavigationMenuList>
                <NavigationMenuItem>
                  <NavigationMenuTrigger>Explorers</NavigationMenuTrigger>
                  <NavigationMenuContent>
                    <ul className="grid w-56 gap-1 p-2">
                      <li>
                        <NavigationMenuLink href="#tables" className="block rounded-md px-3 py-2 text-sm hover:bg-accent">
                          Budgets and contracts
                        </NavigationMenuLink>
                      </li>
                      <li>
                        <NavigationMenuLink href="#charts" className="block rounded-md px-3 py-2 text-sm hover:bg-accent">
                          Charts
                        </NavigationMenuLink>
                      </li>
                    </ul>
                  </NavigationMenuContent>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink href="#geography" className="px-4 py-2 text-sm font-medium hover:text-primary">
                    Geography
                  </NavigationMenuLink>
                </NavigationMenuItem>
              </NavigationMenuList>
            </NavigationMenu>
          </div>
          <div className="flex gap-3">
            <div className="flex w-sidebar shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-accent py-6 text-center">
              <p className="text-sm font-medium text-primary">Sidebar</p>
              <p className="font-mono text-xs tabular-nums text-muted-foreground">w-sidebar = 256px</p>
            </div>
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-background px-4 py-6 text-center">
              <p className="text-sm text-muted-foreground">
                Content column capped at <span className="font-mono tabular-nums">max-w-content = 1440px</span> (this page).
                Cards use radius 10 to 12px, inputs 8px, dialogs 12px.
              </p>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Statistics" description="Rule 1: clicking a statistic opens the corresponding filtered records.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="Contract awards tracked"
            value={1284}
            icon={FileText}
            description="Across federal and state portals"
            href="#tables"
          />
          <StatCard
            title="Tracked award value"
            value={<Money value="38450000000" />}
            icon={Landmark}
            description="Sample figure for the preview"
          />
          <StatCard
            title="Needs verification"
            value={37}
            icon={TrendingUp}
            description="Awaiting a moderator decision"
            href="#tables"
          />
          <StatCard
            title="States covered"
            value="37"
            icon={MapPin}
            description="36 states plus the FCT"
          />
        </div>
      </Section>

      <Section title="Buttons and badges">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-wrap items-center gap-3">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="link">Link</Button>
              <Button variant="destructive">Destructive</Button>
              <Button disabled>Disabled</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">Small</Button>
              <Button size="lg">Large</Button>
              <Button size="icon" aria-label="Search sample">
                <Search aria-hidden="true" />
              </Button>
              <Button asChild variant="outline">
                <a href="#tables">As link</a>
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Default</Badge>
              <Badge variant="secondary">Secondary</Badge>
              <Badge variant="success">Success</Badge>
              <Badge variant="warning">Warning</Badge>
              <Badge variant="info">Information</Badge>
              <Badge variant="destructive">Destructive</Badge>
              <Badge variant="outline">Outline</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status="PENDING_REVIEW" />
              <StatusBadge status="IN_REVIEW" />
              <StatusBadge status="APPROVED_AND_PUBLISHED" />
              <StatusBadge status="REJECTED" />
              <StatusBadge status="ONGOING" />
              <StatusBadge status="FAILED" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <VerificationIndicator status="OFFICIALLY_PUBLISHED" />
              <VerificationIndicator status="INDEPENDENTLY_VERIFIED" />
              <VerificationIndicator status="COMMUNITY_REPORTED" />
              <VerificationIndicator status="INDEPENDENTLY_VERIFIED" iconOnly />
            </div>
          </CardContent>
        </Card>
      </Section>

      <Section title="Forms and inputs" description="React Hook Form with Zod. Values stay in the fields when validation fails (rule 8).">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Sample form</CardTitle>
              <CardDescription>Try submitting empty to see inline errors.</CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...form}>
                <form
                  className="space-y-4"
                  onSubmit={form.handleSubmit((values) => {
                    toast.success(`Thanks, ${values.reporterName}. Sample submission accepted.`);
                  })}
                >
                  <FormField
                    control={form.control}
                    name="reporterName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Full name</FormLabel>
                        <FormControl>
                          <Input placeholder="Adaeze Okafor" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input type="email" placeholder="you@example.ng" {...field} />
                        </FormControl>
                        <FormDescription>Only used to follow up on this report.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button type="submit">Submit sample</Button>
                </form>
              </Form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Controls</CardTitle>
              <CardDescription>Select, combobox, textarea and calendar.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="preview-select" className="text-xs font-medium text-muted-foreground">
                    Verification filter
                  </label>
                  <Select value={selectValue} onValueChange={setSelectValue}>
                    <SelectTrigger id="preview-select">
                      <SelectValue placeholder="Any status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="OFFICIALLY_PUBLISHED">Officially published</SelectItem>
                      <SelectItem value="INDEPENDENTLY_VERIFIED">Independently verified</SelectItem>
                      <SelectItem value="COMMUNITY_REPORTED">Community reported</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Combobox (ministry)</span>
                  <Combobox
                    options={[
                      { value: "works", label: "Ministry of Works" },
                      { value: "education", label: "Ministry of Education" },
                      { value: "health", label: "Ministry of Health" },
                    ]}
                    value={comboboxValue}
                    onValueChange={setComboboxValue}
                    placeholder="Pick a ministry"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="preview-textarea" className="text-xs font-medium text-muted-foreground">
                  Observation
                </label>
                <Textarea id="preview-textarea" placeholder="What did you observe at this location?" />
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" className="justify-start font-normal">
                    <CalendarDays aria-hidden="true" />
                    {calendarDate ? formatDate(calendarDate) : "Pick a date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar mode="single" selected={calendarDate} onSelect={setCalendarDate} initialFocus />
                </PopoverContent>
              </Popover>
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section title="Filters" description="LocationSelector syncs stateId and lgaId into the URL (check the address bar).">
        <FilterBar activeFilterCount={range.from || range.to ? 1 : 0} onClear={() => setRange({})}>
          <FilterField label="Location">
            <LocationSelector states={STATES} lgas={LGAS} syncUrl />
          </FilterField>
          <FilterField label="Reporting period" className="min-w-72 flex-1">
            <DateRangeFilter value={range} onChange={setRange} />
          </FilterField>
          <ExportMenu
            onExportCsv={() => toast.success("Sample CSV export started")}
            onExportJson={() => toast.success("Sample JSON export started")}
          />
        </FilterBar>
      </Section>

      <div id="tables" className="scroll-mt-24 space-y-14">
        <Section title="Plain table" description="ui/Table with money, status, verification and source columns. Null money reads as not published, never zero.">
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <Table>
              <TableCaption>Sample contract records (preview data only)</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Contract</TableHead>
                  <TableHead>Procuring entity</TableHead>
                  <TableHead className="text-right">Award value</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Verification</TableHead>
                  <TableHead>Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {CONTRACTS.map((row) => (
                  <TableRow key={row.contract}>
                    <TableCell className="font-medium">{row.contract}</TableCell>
                    <TableCell>{row.entity}</TableCell>
                    <TableCell className="text-right">
                      <Money value={row.awardValue} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      <VerificationIndicator status={row.verification} />
                    </TableCell>
                    <TableCell>
                      <DataSourceBadge sourceName={row.source} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Section>

        <Section title="DataTable states" description="One component, four states: populated with sorting and pagination, loading, empty and error.">
          <div className="space-y-3">
            <Tabs
              value={tableState}
              onValueChange={(value) => setTableState(value as typeof tableState)}
            >
              <TabsList aria-label="DataTable state">
                <TabsTrigger value="populated">Populated</TabsTrigger>
                <TabsTrigger value="loading">Loading</TabsTrigger>
                <TabsTrigger value="empty">Empty</TabsTrigger>
                <TabsTrigger value="error">Error</TabsTrigger>
              </TabsList>
              <TabsContent value={tableState} className="pt-3">
                <DataTable<ContractRow>
                  columns={contractColumns}
                  data={tableState === "populated" ? MANY_CONTRACTS : []}
                  loading={tableState === "loading"}
                  error={tableState === "error" ? new Error("Sample load failure") : null}
                  onRetry={() => {
                    setRetries((count) => count + 1);
                    toast.success(`Retry attempted (${retries + 1})`);
                  }}
                  emptyTitle="No contracts match"
                  emptyDescription="Try another state or a wider date range."
                  emptyAction={<Button size="sm" variant="outline" onClick={() => setTableState("populated")}>Show sample rows</Button>}
                  caption="Sample contracts with sorting and pagination"
                />
              </TabsContent>
            </Tabs>
            <div className="grid gap-4 md:grid-cols-2">
              <LoadingState rows={3} />
              <ErrorState
                title="Could not load records"
                description="This is the standalone error state used outside tables."
                onRetry={() => toast.success("Sample retry")}
              />
            </div>
          </div>
        </Section>
      </div>

      <Section title="Overlays" description="Dialog, sheet and drawer patterns, plus a confirmation for destructive moderator actions (rule 6).">
        <div className="flex flex-wrap gap-3">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Contract detail</DialogTitle>
                <DialogDescription>Sample dialog with record summary.</DialogDescription>
              </DialogHeader>
              <div className="space-y-2 text-sm">
                <p>
                  Award value: <Money value="1250000000" />
                </p>
                <p className="flex items-center gap-2">
                  Verification: <VerificationIndicator status="INDEPENDENTLY_VERIFIED" />
                </p>
              </div>
              <DialogFooter>
                <Button type="button" onClick={() => toast.success("Sample dialog confirmed")}>
                  Confirm
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Open sheet</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Record details</SheetTitle>
                <SheetDescription>Side panel for complete records on mobile (rule 10).</SheetDescription>
              </SheetHeader>
              <div className="space-y-3 py-4 text-sm">
                <p>
                  Award value: <Money value="482500000.75" />
                </p>
                <StatusBadge status="COMPLETED" />
              </div>
              <SheetFooter>
                <Button type="button" variant="outline" onClick={() => toast.success("Sample sheet action")}>
                  Close sample
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>

          <Drawer>
            <DrawerTrigger asChild>
              <Button variant="outline">Open drawer</Button>
            </DrawerTrigger>
            <DrawerContent>
              <DrawerHeader>
                <DrawerTitle>Quick filters</DrawerTitle>
                <DrawerDescription>Bottom drawer pattern for mobile filters.</DrawerDescription>
              </DrawerHeader>
              <div className="px-4 pb-2 text-sm text-muted-foreground">
                Filter controls would stack here on small screens.
              </div>
              <DrawerFooter>
                <Button type="button" onClick={() => toast.success("Sample drawer action")}>
                  Apply sample filters
                </Button>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">Reject submission</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reject this submission?</AlertDialogTitle>
                <AlertDialogDescription>
                  Destructive moderator actions always ask first. The decision is written to the audit log with a reason.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep submission</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => toast.success("Sample rejection recorded")}
                >
                  Reject
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <Button type="button" variant="outline" onClick={() => toast.success("Sample toast from Sonner")}>
            Show toast
          </Button>
        </div>
      </Section>

      <Section title="Command and pagination" description="Inline Command for search surfaces and the shared Pagination pattern.">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border">
            <Command>
              <CommandInput placeholder="Search sample records…" />
              <CommandList>
                <CommandEmpty>No matches in the preview set.</CommandEmpty>
                <CommandGroup heading="Contracts">
                  <CommandItem value="aba road contract" onSelect={() => toast.success("Sample command selection")}>
                    <FileText aria-hidden="true" className="text-muted-foreground" />
                    Aba-Owerri Road rehabilitation
                  </CommandItem>
                  <CommandItem value="textbook supply" onSelect={() => toast.success("Sample command selection")}>
                    <FileText aria-hidden="true" className="text-muted-foreground" />
                    Textbook supply contract
                  </CommandItem>
                </CommandGroup>
              </CommandList>
            </Command>
          </div>
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback>AO</AvatarFallback>
                </Avatar>
                <Avatar>
                  <AvatarFallback className="bg-accent text-accent-foreground">BO</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium">Adaeze Okafor</p>
                  <p className="text-xs text-muted-foreground">Moderator avatar fallback</p>
                </div>
              </div>
              <Separator />
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Verification progress (sample)</span>
                  <span className="font-mono tabular-nums">72%</span>
                </div>
                <Progress value={72} aria-label="Verification progress sample" />
              </div>
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious href="#tables" />
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationLink href="#tables">1</PaginationLink>
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationLink href="#tables" isActive>
                      2
                    </PaginationLink>
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationLink href="#tables">3</PaginationLink>
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationEllipsis />
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationNext href="#tables" />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-16" />
                <span className="text-xs text-muted-foreground">Skeleton pieces</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section title="Provenance and audit patterns">
        <div className="grid gap-4 lg:grid-cols-2">
          <SourceDocumentCard
            title="Abia State Approved Budget 2026 (PDF)"
            publisherName="Abia State Budget Office"
            sourceType="PDF budget book"
            capturedAt="2026-12-01"
            href="https://example.invalid/source-document"
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Audit timeline</CardTitle>
              <CardDescription>Previous to new values per action, append-only.</CardDescription>
            </CardHeader>
            <CardContent>
              <AuditTimeline entries={AUDIT_ENTRIES} />
            </CardContent>
          </Card>
        </div>
        <Accordion type="single" collapsible className="rounded-xl border border-border px-4">
          <AccordionItem value="faq">
            <AccordionTrigger>How does motorisation of this preview work?</AccordionTrigger>
            <AccordionContent className="text-muted-foreground">
              It does not. Every control here is a pattern sample with toast feedback so reviewers can
              judge the design system before domain pages wire real data in Stage 6 and beyond.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Section>

      <div id="charts" className="scroll-mt-24 space-y-6">
        <Section title="Charts" description="Every chart shows its reporting period and source in the footer (rule 4).">
          <div className="grid gap-4 xl:grid-cols-2">
            <BudgetBreakdownChart
              period="FY2026 approved budget"
              source="Sample preview data"
              data={[
                { name: "Works and infrastructure", value: 12_500_000_000 },
                { name: "Education", value: 4_825_000_000 },
                { name: "Health", value: 3_100_000_000 },
                { name: "Water and sanitation", value: 980_000_000 },
              ]}
            />
            <AllocationTrendChart
              period="Jan to Jun 2026"
              source="Sample preview data"
              data={[
                { period: "Jan", amount: 8_200_000_000 },
                { period: "Feb", amount: 7_900_000_000 },
                { period: "Mar", amount: 9_400_000_000 },
                { period: "Apr", amount: 9_050_000_000 },
                { period: "May", amount: 10_100_000_000 },
                { period: "Jun", amount: 9_700_000_000 },
              ]}
            />
            <ExpenditureChart
              period="FY2025 outturn"
              source="Sample preview data"
              data={[
                { label: "Works", proposed: 12_500_000_000, actual: 9_800_000_000 },
                { label: "Education", proposed: 4_825_000_000, actual: 5_100_000_000 },
                { label: "Health", proposed: 3_100_000_000, actual: 2_450_000_000 },
              ]}
            />
            <ContractsOverTimeChart
              period="2024 to 2026"
              source="Sample preview data"
              data={[
                { period: "2024", awardValue: 21_000_000_000 },
                { period: "2025", awardValue: 26_500_000_000 },
                { period: "2026", awardValue: 31_200_000_000 },
              ]}
            />
            <ProjectStatusChart
              period="Snapshot, Dec 2026"
              source="Sample preview data"
              data={[
                { status: "COMPLETED", count: 42 },
                { status: "ONGOING", count: 27 },
                { status: "AWARDED", count: 15 },
                { status: "DELAYED", count: 9 },
                { status: "ABANDONED", count: 4 },
              ]}
            />
          </div>
        </Section>
      </div>

      <div id="geography" className="scroll-mt-24">
        <Section title="Geography" description="MapLibre baseline centred on Nigeria. Boundary layers and tiles arrive with the Stage 6 maps task.">
          <ProjectMap
            points={[
              { id: "p1", lng: 7.367, lat: 5.117, title: "Aba road rehabilitation (sample pin)" },
              { id: "p2", lng: 3.379, lat: 6.465, title: "Lagos sample pin" },
              { id: "p3", lng: 8.516, lat: 12.002, title: "Kano sample pin" },
            ]}
          />
        </Section>
      </div>

      <footer className="border-t border-border pt-6 text-sm text-muted-foreground">
        Tokens locked in docs/blueprint/03-design-tokens.md. Money renders through packages/shared
        formatNaira with tabular numerals. Tables cover loading, empty, error and populated states.
      </footer>
    </main>
  );
}
