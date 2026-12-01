import { NextRequest, NextResponse } from "next/server";
import { authorizedBySecretOrSession } from "@/lib/cron-auth";
import { importSchema, runImport } from "@/lib/import-scan";

export const runtime = "nodejs";

// The monthly insurance scan posts here. No Google login (see deploy/renewals.caddy):
// the bearer secret is the lock.
export async function POST(req: NextRequest) {
  if (!(await authorizedBySecretOrSession(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = importSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      {
        error: "גוף הבקשה לא תקין. צריך JSON בצורה { source, changes: [...] }, ולכל שינוי id ו־name.",
        fields: body.error.issues.map((issue) => issue.path.join(".")),
      },
      { status: 400 },
    );
  }
  return NextResponse.json(runImport(body.data));
}
