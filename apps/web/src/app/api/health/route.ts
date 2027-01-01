import { webHealthResponseSchema } from "@repwatch/shared";
import { NextResponse } from "next/server";

/** Web health: GET /api/health returns 200 { status: "ok" } shaped by the shared schema. */
export function GET() {
  const body = webHealthResponseSchema.parse({ status: "ok" });
  return NextResponse.json(body);
}
