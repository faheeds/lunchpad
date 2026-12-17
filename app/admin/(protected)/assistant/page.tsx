import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { requireRestaurant } from "@/lib/restaurant";
import { requireAdminRole } from "@/lib/admin-auth";
import { parseFaq } from "@/lib/assistant/map";
import { faqToDrafts } from "@/lib/assistant/faq";
import { AssistantInsightsCard } from "@/components/admin/assistant-insights-card";
import { AssistantSettingsForm } from "@/components/admin/assistant-settings-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Menu assistant",
};

export default async function AdminAssistantPage() {
  const tenant = await requireRestaurant();
  await requireAdminRole("MANAGER");

  const row = await prisma.restaurant.findUnique({
    where: { id: tenant.id },
    select: { assistantEnabled: true, assistantFaq: true, allergenNotice: true },
  });

  return (
    <div className="bg-editorial-paper min-h-screen space-y-5 pb-10">
      <div>
        <h1 className="text-2xl font-bold font-editorial text-editorial-ink">Menu assistant</h1>
        <p className="text-[13px] text-editorial-ink-soft">
          Helps customers find dishes by what they want or can&rsquo;t eat. Uses your menu only; nothing is sent to an AI service.
        </p>
      </div>
      <AssistantInsightsCard restaurantId={tenant.id} manageLink={false} />
      <AssistantSettingsForm
        initial={{
          enabled: row?.assistantEnabled ?? true,
          allergenNotice: row?.allergenNotice ?? "",
          faq: faqToDrafts(parseFaq(row?.assistantFaq)),
        }}
      />
    </div>
  );
}
