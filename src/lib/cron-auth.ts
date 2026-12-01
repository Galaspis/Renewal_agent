import { jwtVerify } from "jose";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "./session-cookie";

// For routes that machines call: `Authorization: Bearer <CRON_SECRET>`, or a logged-in session.

export async function authorizedBySecretOrSession(req: NextRequest): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (cronSecret && header === `Bearer ${cronSecret}`) return true;

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const sessionSecret = process.env.SESSION_SECRET;
  if (!token || !sessionSecret) return false;
  try {
    await jwtVerify(token, new TextEncoder().encode(sessionSecret));
    return true;
  } catch {
    return false;
  }
}
