import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertAdminApiRequest } from "@/lib/admin-auth";
import { draftsToFaq } from "@/lib/assistant/faq";

const bodySchema = z.object({
  assistantEnabled: z.boolean(),
  allergenNotice: z.string().trim().max(400).nullable(),
  faq: z
    .array(
      z.object({
        questions: z.array(z.string().trim().min(2).max(80)).min(1).max(8),
        answer: z.string().trim().min(1).max(600),
      }),
    )
    .max(20),
});

/** Owner settings for the menu assistant. Always scoped to the session's restaurant. */
export async function PATCH(req: NextRequest) {
  let restaurantId: string;
  try {
    ({ restaurantId } = await assertAdminApiRequest("MANAGER"));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unauthorized";
    return NextResponse.json({ error: msg }, { status: msg === "Insufficient permissions" ? 403 : 401 });
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the questions and answers (answers up to 600 characters)." }, { status: 400 });
  }
  const { assistantEnabled, allergenNotice, faq } = parsed.data;

  await prisma.restaurant.update({
    where: { id: restaurantId },
    data: {
      assistantEnabled,
      allergenNotice: allergenNotice && allergenNotice.length > 0 ? allergenNotice : null,
      assistantFaq: draftsToFaq(faq) as unknown as Prisma.InputJsonValue,
    },
  });
  return NextResponse.json({ ok: true });
}
