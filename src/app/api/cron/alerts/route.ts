import { NextRequest, NextResponse } from "next/server";
import { runAlertCheck } from "@/lib/alerts";
import { authorizedBySecretOrSession } from "@/lib/cron-auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!(await authorizedBySecretOrSession(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runAlertCheck({ force: true });
  return NextResponse.json(result);
}

export async function GET(req: NextRequest) {
  return POST(req);
}
