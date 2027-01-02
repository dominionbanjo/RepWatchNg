import { redirect } from "next/navigation";

/**
 * Section 13 lists /reports among the public routes. Analytical
 * reports are published at /published-reports (Stage 11), so this
 * blueprint name redirects there permanently instead of rendering a
 * second, diverging list.
 */
export default function ReportsPage() {
  redirect("/published-reports");
}
