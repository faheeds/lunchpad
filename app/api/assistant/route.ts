import { NextRequest, NextResponse } from "next/server";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { handleAssistant } from "@/lib/assistant/handler";
import { loadTenantData, logAssistantQuery } from "@/lib/assistant/data";
import { createRateLimiter } from "@/lib/assistant/rate-limit";

// 30 questions a minute per client. The IP is only a key in memory.
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function POST(req: NextRequest) {
  // The tenant always comes from the host (middleware), never the body.
  const restaurant = await getCurrentRestaurant();

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

  const out = await handleAssistant({
    body,
    ip,
    restaurant,
    deps: { loadData: loadTenantData, logQuery: logAssistantQuery, limiter },
  });
  return NextResponse.json(out.json, { status: out.status, headers: out.headers });
}
