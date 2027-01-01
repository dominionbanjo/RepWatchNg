# RepWatch NG: design tokens and shadcn/ui configuration

Source: Sections 7.2 to 7.7 of the RepWatch source document. This is the buildable token table for the Stage 3 design-system task. Values are fixed here so downstream tasks do not re-decide them.

## 1. Direction

Professional financial intelligence platform feel: trustworthy, neutral, data-dense but readable, modern, professional, accessible, independent of political parties (Section 7.1). Political party colours are never used as primary branding (Section 7.2).

## 2. Colour tokens

| Token | Hex | Usage |
| --- | --- | --- |
| primary | #174C3A | Primary buttons, navigation |
| primary-hover | #103D2E | Hover and active states |
| accent | #DDF2E3 | Highlights |
| background | #F7F9F7 | Main application |
| surface | #FFFFFF | Cards and dialogs |
| foreground | #17231E | Main text |
| muted | #68776F | Secondary text |
| border | #E4EAE5 | Dividers |
| success | #16834A | Verified, completed |
| warning | #B7791F | Pending, attention |
| destructive | #C43D3D | Rejected, error |
| information | #3478B9 | Informational status |

shadcn CSS variable mapping: --background #F7F9F7, --foreground #17231E, --card #FFFFFF, --primary #174C3A, --primary-foreground #FFFFFF, --accent #DDF2E3, --muted #EEF3EF (derived by tinting background toward border), --muted-foreground #68776F, --border #E4EAE5, --ring #174C3A, --destructive #C43D3D. Status tokens success, warning and information have no shadcn equivalent and are added as --success, --warning, --info with matching foregrounds. Dark mode: not specified in the source. Decision D-11 records it as deferred; the design-system task must not invent a dark palette silently.

## 3. Typography

| Token | Value |
| --- | --- |
| font-sans | Inter (primary interface type) |
| font-mono | Geist Mono (contract IDs, reference numbers, financial figures) |
| weights | 400, 500, 600, 700 only |
| financial figures | tabular numerals, consistent currency formatting, full amount on hover or in detail views |

Currency format example from the source: ₦1,250,000,000.00. Amounts stored as Decimal in the database and formatted at render time; API returns numeric value plus currency code, never a preformatted string (see openapi.yaml Money object).

## 4. Spacing and layout

4px spacing scale: 1 = 4px, 2 = 8px, 3 = 12px, 4 = 16px, 5 = 20px, 6 = 24px, 8 = 32px, 10 = 40px, 12 = 48px, 16 = 64px (Section 7.4). Tailwind default spacing matches this scale, so no custom spacing scale is configured.

| Token | Value |
| --- | --- |
| content-max-width | 1440px (public desktop) |
| sidebar-width | 256px (admin dashboard) |
| public-header-height | 68 to 76px |
| radius-card | 10 to 12px |
| radius-input | 8px |
| radius-dialog | 12px |

Tables: compact density by default, optional comfortable density. Mobile: collapsible navigation, horizontally scrollable data tables, complete records still inspectable (Section 7.7).

## 5. shadcn/ui component inventory

Use shadcn/ui primitives as the foundation, not custom replacements (Section 7.5): Button, Input, Textarea, Select, Combobox, Command, Calendar, Popover, Dialog, Sheet, Drawer, Tabs, Table, DataTable, Card, Badge, Alert, Tooltip, Dropdown Menu, Navigation Menu, Breadcrumb, Accordion, Pagination, Skeleton, Sonner, Form, Progress, Chart, Avatar, Separator, Empty. Application mapping is fixed in the source table (for example Badge for verification and status, Tooltip for financial definitions, Command for global search, Progress only where completion is measured).

Supporting packages (Section 7.5): @tanstack/react-table for complex tables, react-hook-form for forms, zod for validation, recharts for financial charts, lucide-react for icons, date-fns for dates, nuqs for URL-synchronised filters, maplibre-gl for geography.

## 6. Shared application components (Section 7.6)

- components/ui/: shadcn primitives (button, input, select, dialog, table, and the rest of the inventory above). Vendor code lives here only.
- components/shared/: page-header, search-command, breadcrumb, stat-card, status-badge, data-source-badge, verification-indicator, empty-state, error-state, loading-state, data-table, filter-bar, date-range-filter, export-menu, source-document-card, audit-timeline, location-selector.
- components/charts/: budget-breakdown, allocation-trend, expenditure-chart, contracts-over-time, project-status-chart. Every chart shows period and source (Section 7.7).
- components/geography/: nigeria-map, state-selector, lga-selector, project-map.
- components/forms/: project-report-form, correction-form, official-form, contract-form, source-form.

Verification badge meanings are locked to the three information states: officially published, independently verified, community reported (Section 2.3), each with an explanation tooltip or popover (Section 7.7).

## 7. Interaction rules (Section 7.7, locked for all pages)

1. Clicking a statistic opens the corresponding filtered records.
2. Filters update the URL so views are shareable.
3. Every table has loading, empty, error and populated states.
4. Every financial chart shows its period and source.
5. Every verification badge has an explanation.
6. Destructive moderator actions require confirmation.
7. Unsaved form changes trigger a warning.
8. Forms preserve entered values when validation fails.
9. Long-running imports run in the background.
10. Mobile users can inspect complete records without losing information.
