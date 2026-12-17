import { NextRequest, NextResponse } from "next/server";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { handleClick } from "@/lib/assistant/click";
import { recordAssistantClick } from "@/lib/assistant/data";
import { createRateLimiter } from "@/lib/assistant/rate-limit";

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

export async function POST(req: NextRequest) {
  const restaurant = await getCurrentRestaurant();
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const out = await handleClick({
    body,
    ip,
    restaurant,
    deps: { recordClick: recordAssistantClick, limiter },
  });
  return NextResponse.json(out.json, { status: out.status });
}
