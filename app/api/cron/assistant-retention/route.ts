import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { retentionCutoff, ASSISTANT_RETENTION_DAYS } from "@/lib/assistant/retention";

export const runtime = "nodejs";

/**
 * Daily cleanup: deletes menu-assistant questions older than 180 days
 * (AssistantQuery holds only the question text and what it matched, no
 * customer identity). Same CRON_SECRET check as the other cron routes.
 */
export async function GET(request: NextRequest) {
  if (env.CRON_SECRET) {
    const [scheme, token] = (request.headers.get("authorization") ?? "").split(" ");
    if (scheme !== "Bearer" || token !== env.CRON_SECRET) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }
  const { count } = await prisma.assistantQuery.deleteMany({
    where: { createdAt: { lt: retentionCutoff() } },
  });
  return NextResponse.json({ deleted: count, retentionDays: ASSISTANT_RETENTION_DAYS });
}
