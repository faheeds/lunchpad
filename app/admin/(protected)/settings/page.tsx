import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireRestaurant } from "@/lib/restaurant";
import { requireAdminRole } from "@/lib/admin-auth";
import { auth } from "@/lib/auth";
import { env } from "@/lib/env";
import { stripe } from "@/lib/payments/stripe";
import { ThemePicker } from "@/components/admin/theme-picker";
import { CopyUrlButton } from "@/components/admin/copy-url-button";
import { ImageUpload } from "@/components/admin/image-upload";
import { SettingsTabs, type SettingsTabId } from "@/components/admin/settings-tabs";
import { LiveBrandingPreview } from "@/components/admin/live-branding-preview";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { parseLandingContent } from "@/lib/landing-content";
import Link from "next/link";

export const dynamic = "force-dynamic";

// ─── Server actions ─────────────────────────────────────────────────────────

async function updateGeneral(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");

    const name         = String(formData.get("name") || "").trim();
    const contactEmail = String(formData.get("contactEmail") || "").trim() || null;
    const contactPhone = String(formData.get("contactPhone") || "").trim() || null;
    const timezone     = String(formData.get("timezone") || "America/Los_Angeles");

    if (!name) throw new Error("Restaurant name is required");

    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: { name, contactEmail, contactPhone, timezone },
    });
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=general&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=general&saved=1");
}

async function updateBranding(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");

    const logoUrl         = String(formData.get("logoUrl") || "").trim() || null;
    const heroImageUrl    = String(formData.get("heroImageUrl") || "").trim() || null;
    const primaryColor    = String(formData.get("primaryColor") || "#c41230").trim();
    const accentColor     = String(formData.get("accentColor") || "#f59e0b").trim();
    const darkColor       = String(formData.get("darkColor") || "#1c0505").trim();
    const heroTitleColor  = String(formData.get("heroTitleColor") || "#ffffff").trim();
    const heroAccentColor = String(formData.get("heroAccentColor") || "#fbbf24").trim();
    const bodyTextColor   = String(formData.get("bodyTextColor") || "#1c0505").trim();
    const displayFont     = String(formData.get("displayFont") || "Oswald").trim();
    const bodyFont        = String(formData.get("bodyFont") || "Inter").trim();

    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: {
        logoUrl, heroImageUrl,
        primaryColor, accentColor, darkColor,
        heroTitleColor, heroAccentColor, bodyTextColor,
        displayFont, bodyFont,
      },
    });
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=branding&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=branding&saved=1");
}

async function updateLanding(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");
    const clean = (k: string, max: number) => String(formData.get(k) || "").trim().slice(0, max);
    const content = parseLandingContent({
      eyebrow: clean("eyebrow", 80),
      tagline: clean("tagline", 90),
      subtitle: clean("subtitle", 240),
      storyHeadline: clean("storyHeadline", 120),
      storyBody: clean("storyBody", 1200),
      storyImageUrl: clean("storyImageUrl", 500),
      address: clean("address", 200),
      hours: clean("hours", 300),
      instagramUrl: clean("instagramUrl", 500),
      facebookUrl: clean("facebookUrl", 500),
    });
    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: { landingContent: content },
    });
    revalidatePath("/");
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=landing&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=landing&saved=1");
}

async function updateOfflineSettings(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");
    const acceptCash = formData.get("acceptCash") === "on";
    const acceptZelle = formData.get("acceptZelle") === "on";
    const zelleHandle = String(formData.get("zelleHandle") || "").trim().slice(0, 120) || null;
    if (acceptZelle && !zelleHandle) {
      throw new Error("Enter the phone number or email customers should send Zelle to.");
    }
    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: {
        acceptCash,
        acceptZelle,
        zelleHandle,
        offlinePaymentInstructions:
          String(formData.get("offlinePaymentInstructions") || "").trim().slice(0, 500) || null,
        deliveryEnabled: formData.get("deliveryEnabled") === "on",
        weeklyPlanningEnabled: formData.get("weeklyPlanningEnabled") === "on",
        pickupInstructions: String(formData.get("pickupInstructions") || "").trim().slice(0, 500) || null,
      },
    });
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=offline&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=offline&saved=1");
}

async function updateKitchenSheetSettings(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");
    const raw = formData.get("kitchenSheetSendHour");
    const kitchenSheetSendHour = raw === "" || raw === null ? null : Number(raw);
    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: { kitchenSheetSendHour },
    });
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=notifications&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=notifications&saved=1");
}

async function setStripeTax(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");
    const enable = formData.get("enabled") === "1";

    if (enable) {
      if (!restaurant.stripeAccountId || !restaurant.stripeOnboardingComplete) {
        throw new Error("Connect and finish your Stripe account before turning on sales tax.");
      }
      if (!stripe) throw new Error("Stripe is not configured.");
      // Payments are direct charges on the restaurant's own account, so Stripe
      // Tax must be set up there (head office address and tax registrations).
      // Turning tax on without it would make every checkout fail.
      const settings = await stripe.tax.settings.retrieve({ stripeAccount: restaurant.stripeAccountId });
      if (settings.status !== "active") {
        throw new Error(
          "Stripe Tax isn't set up on your Stripe account yet. Contact LunchPad support and we'll help you add your tax registrations first.",
        );
      }
    }

    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: { stripeTaxEnabled: enable },
    });
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=payments&error=${encodeURIComponent(errorMsg)}`);
  revalidatePath("/admin/settings");
  redirect("/admin/settings?tab=payments&saved=1");
}

async function disconnectStripeAccount() {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");

    // Unlink only -- we deliberately do NOT call stripe.accounts.del() here.
    // Refunds/adjustments for past orders (lib/orders.ts) look up
    // restaurant.stripeAccountId live rather than storing a per-order
    // snapshot, so they'd start failing for old orders regardless of
    // whether we unlink or fully delete the old account. Leaving the old
    // Express account intact in Stripe (just unlinked from this restaurant)
    // means its transaction history stays visible in the Stripe dashboard
    // if it's ever needed, even though this app can no longer act on it.
    // stripeAccountId is @unique in the schema, so it must be cleared
    // before a new account can be connected.
    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: { stripeAccountId: null, stripeOnboardingComplete: false },
    });
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=payments&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=payments&disconnected=1");
}

async function resetSampleData() {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");

    // Delete sample menu items
    await prisma.menuItem.deleteMany({
      where: {
        restaurantId: restaurant.id,
        name: { startsWith: "[Sample]" },
      },
    });

    // Delete sample delivery dates (via their schools)
    const sampleSchools = await prisma.school.findMany({
      where: {
        restaurantId: restaurant.id,
        name: { startsWith: "[Sample]" },
      },
      select: { id: true },
    });

    for (const school of sampleSchools) {
      await prisma.deliveryDate.deleteMany({
        where: { schoolId: school.id },
      });
    }

    // Delete sample schools
    await prisma.school.deleteMany({
      where: {
        restaurantId: restaurant.id,
        name: { startsWith: "[Sample]" },
      },
    });

    revalidatePath("/admin/dashboard");
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=danger&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=danger&reset_success=1");
}

async function updateCustomDomain(formData: FormData) {
  "use server";
  let errorMsg: string | null = null;
  try {
    const restaurant = await requireRestaurant();
    await requireAdminRole("OWNER");
    const raw = String(formData.get("customDomain") || "").trim().toLowerCase();
    const customDomain = raw.replace(/^https?:\/\//i, "").split("/")[0] || null;
    if (customDomain && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(customDomain)) {
      throw new Error("Invalid domain format. Use something like lunch.yourdomain.com");
    }

    // Read the previous value so we can deregister the old domain if changed.
    const prev = await prisma.restaurant.findUnique({
      where: { id: restaurant.id },
      select: { customDomain: true },
    });
    const previousDomain = prev?.customDomain ?? null;

    await prisma.restaurant.update({
      where: { id: restaurant.id },
      data: { customDomain },
    });

    // Auto-register / deregister the domain in Vercel if the API token is set.
    // Silently skip if the operator hasn't set up the token (still works in dev,
    // they'd just need to add the domain manually as before).
    if (process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID) {
      const { addDomainToProject, removeDomainFromProject } = await import("@/lib/vercel-domains");
      if (previousDomain && previousDomain !== customDomain) {
        await removeDomainFromProject(previousDomain);
      }
      if (customDomain && customDomain !== previousDomain) {
        const result = await addDomainToProject(customDomain);
        if (!result.ok) {
          throw new Error(`Couldn't register domain in Vercel: ${result.error}`);
        }
      }
    }

    revalidatePath("/admin/settings");
  } catch (e: unknown) {
    errorMsg = e instanceof Error ? e.message : "Something went wrong";
  }
  if (errorMsg) redirect(`/admin/settings?tab=domain&error=${encodeURIComponent(errorMsg)}`);
  redirect("/admin/settings?tab=domain&saved=1");
}

const TIMEZONES = [
  { value: "America/New_York",    label: "Eastern (ET)" },
  { value: "America/Chicago",     label: "Central (CT)" },
  { value: "America/Denver",      label: "Mountain (MT)" },
  { value: "America/Los_Angeles", label: "Pacific (PT)" },
  { value: "America/Anchorage",   label: "Alaska (AKT)" },
  { value: "Pacific/Honolulu",    label: "Hawaii (HT)"  },
];

// ─── Page ────────────────────────────────────────────────────────────────────


export const metadata: Metadata = {
  title: "Settings",
};
export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    saved?: string;
    error?: string;
    connect_success?: string;
    connect_error?: string;
    reset_success?: string;
    disconnected?: string;
  }>;
}) {
  const [params, restaurant, session] = await Promise.all([
    searchParams,
    requireRestaurant(),
    auth(),
  ]);
  await requireAdminRole("OWNER");

  // Look up the current admin's MFA state so we can show an "Enabled /
  // Not enabled" badge on the danger-zone MFA row. Tenant-scoped
  // lookup: id + restaurantId both from the session, never from client
  // input. See lib/MULTI_TENANT_RULES.md.
  const currentAdminId = session?.user?.adminUserId;
  const currentAdmin = currentAdminId
    ? await prisma.adminUser.findFirst({
        where: { id: currentAdminId, restaurantId: restaurant.id },
        select: { mfaEnabledAt: true },
      })
    : null;
  const mfaEnabled = currentAdmin?.mfaEnabledAt != null;

  // Plan details now live exclusively on /admin/subscription. Redirect any
  // legacy ?tab=plan visit there so old bookmarks don't dead-end.
  if (params.tab === "plan") {
    redirect("/admin/subscription");
  }

  const tab = (params.tab as SettingsTabId | undefined) ?? "general";
  const saved = params.saved === "1";
  const connectSuccess = params.connect_success === "1";
  const connectError = params.connect_error ?? null;
  const error = params.error ?? null;
  const resetSuccess = params.reset_success === "1";
  const disconnected = params.disconnected === "1";

  // Check if sample data exists
  const hasSampleData = await Promise.all([
    prisma.school.count({
      where: { restaurantId: restaurant.id, name: { startsWith: "[Sample]" } },
    }),
    prisma.menuItem.count({
      where: { restaurantId: restaurant.id, name: { startsWith: "[Sample]" } },
    }),
  ]).then(([schools, items]) => schools > 0 || items > 0);

  return (
    <div className="space-y-5 pb-10 bg-editorial-paper min-h-screen">
      <div className="flex items-center justify-between">
        <h1 className="text-[17px] font-editorial font-semibold text-editorial-ink">Settings</h1>
      </div>

      <SettingsTabs adminRole="OWNER" />

      {/* Banners */}
      {saved && (
        <div className="rounded-[12px] bg-editorial-sage border border-editorial-green px-4 py-3 flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2C4031" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6L9 17l-5-5"/>
          </svg>
          <p className="text-[13px] font-medium text-editorial-green">Saved.</p>
        </div>
      )}

      {resetSuccess && (
        <div className="rounded-[12px] bg-editorial-sage border border-editorial-green px-4 py-3 flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2C4031" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6L9 17l-5-5"/>
          </svg>
          <p className="text-[13px] font-medium text-editorial-green">Sample data reset.</p>
        </div>
      )}
      {error && (
        <div className="rounded-[12px] bg-[#F4E3DB] border border-[#E2C3B3] px-4 py-3 flex items-center gap-2">
          <p className="text-[13px] font-medium text-[#7C3D24]">{error}</p>
        </div>
      )}
      {connectSuccess && (
        <div className="rounded-[12px] bg-editorial-sage border border-editorial-green px-4 py-3 flex items-center gap-2">
          <p className="text-[13px] font-medium text-editorial-green">Stripe account connected — parents can now check out.</p>
        </div>
      )}
      {connectError && (
        <div className="rounded-[12px] bg-[#F4E3DB] border border-[#E2C3B3] px-4 py-3 flex items-center gap-2">
          <p className="text-[13px] font-medium text-[#7C3D24]">Stripe Connect failed: {connectError}</p>
        </div>
      )}
      {disconnected && (
        <div className="rounded-[12px] bg-editorial-sage border border-editorial-green px-4 py-3 flex items-center gap-2">
          <p className="text-[13px] font-medium text-editorial-green">
            Stripe account disconnected. Connect a different account below to resume taking orders.
          </p>
        </div>
      )}

      {/* ── GENERAL ─────────────────────────────────────────────────── */}
      {tab === "general" && (
        <form action={updateGeneral} className="rounded-[16px] border border-editorial-line bg-white overflow-hidden max-w-2xl shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
          <div className="px-4 py-3 border-b border-editorial-line bg-white">
            <p className="text-[13px] font-semibold text-editorial-ink">Restaurant profile</p>
            <p className="text-[11px] text-editorial-ink-faint mt-0.5">Basics that show up on your ordering page and in customer emails.</p>
          </div>
          <div className="px-4 py-4 space-y-4">
            <div>
              <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Restaurant name</label>
              <input type="text" name="name" required defaultValue={restaurant.name}
                className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Contact email</label>
                <input type="email" name="contactEmail" defaultValue={restaurant.contactEmail ?? ""}
                  placeholder="hello@..."
                  className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
              </div>
              <div>
                <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Contact phone</label>
                <input type="tel" name="contactPhone" defaultValue={restaurant.contactPhone ?? ""}
                  placeholder="+1 (555)..."
                  className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Timezone</label>
              <select name="timezone" defaultValue={restaurant.timezone}
                className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
                {TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>{tz.label}</option>
                ))}
              </select>
              <p className="text-[10px] text-editorial-ink-faint mt-1">Used as the default for new locations and for cutoff time displays.</p>
            </div>
          </div>
          <div className="px-4 pb-4">
            <button type="submit"
              className="px-4 py-2 rounded-full bg-editorial-green text-editorial-paper text-[13px] font-semibold hover:bg-editorial-green-deep transition">
              Save
            </button>
          </div>
        </form>
      )}

      {/* ── BRANDING ────────────────────────────────────────────────── */}
      {tab === "branding" && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5">
          <form id="branding-form" action={updateBranding} className="rounded-[16px] border border-editorial-line bg-white overflow-hidden shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
            <div className="px-4 py-3 border-b border-editorial-line">
              <p className="text-[13px] font-semibold text-editorial-ink">Branding</p>
              <p className="text-[11px] text-editorial-ink-faint mt-0.5">Logo, hero photo, colors, and fonts. Live preview on the right.</p>
            </div>
            <div className="px-4 py-4 space-y-4">
              <input type="hidden" name="name" value={restaurant.name} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="max-w-[180px]">
                  <ImageUpload
                    name="logoUrl"
                    defaultValue={restaurant.logoUrl}
                    label="Logo"
                    aspect="square"
                    hint="Square works best — shown in your site header."
                  />
                </div>
                <div>
                  <ImageUpload
                    name="heroImageUrl"
                    defaultValue={restaurant.heroImageUrl}
                    label="Hero image"
                    aspect="wide"
                    hint="Wide, appetizing — sets the tone of the ordering page."
                  />
                </div>
              </div>

              <div className="border-t border-editorial-line pt-4">
                <p className="text-[12px] font-semibold text-editorial-ink mb-1">Theme</p>
                <p className="text-[11px] text-editorial-ink-faint mb-3">Click a preset or pick each color. Watch the preview update.</p>
                <ThemePicker
                  currentPrimary={restaurant.primaryColor     ?? "#c41230"}
                  currentAccent={restaurant.accentColor       ?? "#f59e0b"}
                  currentDark={restaurant.darkColor           ?? "#1c0505"}
                  currentHeroTitle={restaurant.heroTitleColor  ?? "#ffffff"}
                  currentHeroAccent={restaurant.heroAccentColor ?? "#fbbf24"}
                  currentBodyText={restaurant.bodyTextColor    ?? "#1c0505"}
                  currentDisplayFont={restaurant.displayFont   ?? "Oswald"}
                  currentBodyFont={restaurant.bodyFont         ?? "Inter"}
                />
              </div>
            </div>
            <div className="px-4 pb-4">
              <button type="submit"
                className="px-4 py-2 rounded-full bg-editorial-green text-editorial-paper text-[13px] font-semibold hover:bg-editorial-green-deep transition">
                Save branding
              </button>
            </div>
          </form>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-editorial-ink-faint mb-2">Live preview</p>
            <LiveBrandingPreview
              formId="branding-form"
              initial={{
                name: restaurant.name,
                logoUrl: restaurant.logoUrl ?? "",
                heroImageUrl: restaurant.heroImageUrl ?? "",
                primaryColor: restaurant.primaryColor ?? "#c41230",
                accentColor: restaurant.accentColor ?? "#f59e0b",
                darkColor: restaurant.darkColor ?? "#1c0505",
                heroTitleColor: restaurant.heroTitleColor ?? "#ffffff",
                heroAccentColor: restaurant.heroAccentColor ?? "#fbbf24",
                bodyTextColor: restaurant.bodyTextColor ?? "#1c0505",
                displayFont: restaurant.displayFont ?? "Oswald",
                bodyFont: restaurant.bodyFont ?? "Inter",
              }}
            />
          </div>
        </div>
      )}

      {/* ── LANDING PAGE ────────────────────────────────────────────── */}
      {tab === "landing" && (() => {
        const lc = parseLandingContent(restaurant.landingContent);
        const checklist: { label: string; done: boolean }[] = [
          { label: "Hero photo (Branding tab)", done: !!restaurant.heroImageUrl },
          { label: "Headline", done: !!lc.tagline },
          { label: "Your story", done: !!lc.storyBody },
          { label: "Address & hours", done: !!(lc.address || lc.hours) },
          { label: "Phone or email", done: !!(restaurant.contactPhone || restaurant.contactEmail) },
          { label: "Instagram or Facebook", done: !!(lc.instagramUrl || lc.facebookUrl) },
        ];
        return (
          <form action={updateLanding} className="rounded-[14px] bg-white border border-editorial-line overflow-hidden max-w-2xl">
            <div className="px-4 py-3 border-b border-editorial-line">
              <p className="text-[13px] font-semibold text-editorial-ink">Landing page</p>
              <p className="text-[11px] text-editorial-ink-faint mt-0.5">
                The words and details on your home page. Anything you leave blank is filled in automatically or hidden.
              </p>
              {restaurant.landingTemplate !== "v2" && (
                <p className="text-[11px] text-editorial-ink-faint mt-1">
                  Your site is still using the classic home page. These details will appear once the new design is switched on for you.
                </p>
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
                {checklist.map((c) => (
                  <span key={c.label} className={`text-[11px] ${c.done ? "text-editorial-green" : "text-editorial-ink-faint"}`}>
                    {c.done ? "\u2713" : "\u25CB"} {c.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="px-4 py-4 space-y-4">
              <div>
                <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Small line above the headline</label>
                <input type="text" name="eyebrow" maxLength={80} defaultValue={lc.eyebrow ?? ""} placeholder="e.g. Bellevue, WA · Pickup & delivery" className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
              </div>
              <div>
                <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Headline</label>
                <input type="text" name="tagline" maxLength={90} defaultValue={lc.tagline ?? ""} placeholder="e.g. Pizza with a desi twist." className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
              </div>
              <div>
                <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Sub-headline</label>
                <textarea name="subtitle" rows={2} maxLength={240} defaultValue={lc.subtitle ?? ""} placeholder="One or two sentences about what you serve." className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
              </div>
              <div className="border-t border-editorial-line pt-4 space-y-4">
                <p className="text-[12px] font-semibold text-editorial-ink">Your story</p>
                <div>
                  <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Story headline</label>
                  <input type="text" name="storyHeadline" maxLength={120} defaultValue={lc.storyHeadline ?? ""} className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
                </div>
                <div>
                  <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Story (blank line between paragraphs)</label>
                  <textarea name="storyBody" rows={6} maxLength={1200} defaultValue={lc.storyBody ?? ""} className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
                </div>
                <div className="max-w-[320px]">
                  <ImageUpload name="storyImageUrl" defaultValue={lc.storyImageUrl} label="Story photo (optional)" aspect="free" hint="Your kitchen, storefront or team." />
                </div>
              </div>
              <div className="border-t border-editorial-line pt-4 space-y-4">
                <p className="text-[12px] font-semibold text-editorial-ink">Visit &amp; follow</p>
                <div>
                  <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Address</label>
                  <input type="text" name="address" maxLength={200} defaultValue={lc.address ?? ""} className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
                </div>
                <div>
                  <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Hours (one line per row)</label>
                  <textarea name="hours" rows={3} maxLength={300} defaultValue={lc.hours ?? ""} placeholder={"Mon\u2013Fri 11am\u20138pm\nSat 12pm\u20139pm"} className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
                </div>
                <div>
                  <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Instagram link</label>
                  <input type="url" name="instagramUrl" defaultValue={lc.instagramUrl ?? ""} placeholder="https://www.instagram.com/yourname/" className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
                </div>
                <div>
                  <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Facebook link</label>
                  <input type="url" name="facebookUrl" defaultValue={lc.facebookUrl ?? ""} placeholder="https://www.facebook.com/yourpage" className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
                </div>
                <p className="text-[11px] text-editorial-ink-faint">Phone and email come from the General tab; logo and hero photo from Branding.</p>
              </div>
              <button type="submit" className="px-4 py-2 rounded-full bg-editorial-green text-editorial-paper text-[13px] font-semibold hover:bg-editorial-green-deep transition">
                Save
              </button>
            </div>
          </form>
        );
      })()}

      {/* ── DOMAIN ──────────────────────────────────────────────────── */}
      {tab === "domain" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-w-4xl">
          <div className="rounded-[16px] border border-editorial-line bg-white overflow-hidden shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
            <div className="px-4 py-3 border-b border-editorial-line">
              <p className="text-[13px] font-semibold text-editorial-ink">Ordering page URL</p>
              <p className="text-[11px] text-editorial-ink-faint mt-0.5">Share this with parents or staff so they can place orders.</p>
            </div>
            <div className="px-4 py-4 space-y-3">
              <div className="flex items-center gap-2 bg-editorial-paper-2 rounded-lg border border-editorial-line px-3 py-2">
                <p className="text-[12px] font-mono text-editorial-ink-soft flex-1 truncate">
                  https://{restaurant.slug}.lunchpad.us
                </p>
                <CopyUrlButton url={`https://${restaurant.slug}.lunchpad.us`} />
              </div>
              <a href={`https://${restaurant.slug}.lunchpad.us`} target="_blank" rel="noopener noreferrer"
                className="text-[12px] text-editorial-green font-medium no-underline hover:underline">
                Preview ordering page →
              </a>
            </div>
          </div>

          <div className="rounded-[16px] border border-editorial-line bg-white overflow-hidden shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
            <div className="px-4 py-3 border-b border-editorial-line">
              <p className="text-[13px] font-semibold text-editorial-ink">Custom domain</p>
              <p className="text-[11px] text-editorial-ink-faint mt-0.5">
                Use your own domain instead of <span className="font-mono">{restaurant.slug}.lunchpad.us</span>
              </p>
            </div>
            <div className="px-4 py-4 space-y-4">
              {restaurant.customDomain ? (
                <div className="flex items-center gap-2 bg-editorial-sage rounded-lg border border-editorial-green px-3 py-2.5">
                  <div className="w-2 h-2 rounded-full bg-editorial-green flex-shrink-0" />
                  <p className="text-[12px] font-mono text-editorial-green flex-1">{restaurant.customDomain}</p>
                  <span className="text-[10px] font-semibold text-editorial-green bg-editorial-paper-2 px-2 py-0.5 rounded-full">Active</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 bg-editorial-paper-2 rounded-lg border border-editorial-line px-3 py-2.5">
                  <div className="w-2 h-2 rounded-full bg-editorial-ink-faint flex-shrink-0" />
                  <p className="text-[12px] text-editorial-ink-faint">No custom domain configured</p>
                </div>
              )}

              <form action={updateCustomDomain} className="space-y-2">
                <label className="text-[11px] text-editorial-ink-soft font-medium block">
                  {restaurant.customDomain ? "Change domain" : "Add custom domain"}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    name="customDomain"
                    defaultValue={restaurant.customDomain ?? ""}
                    placeholder="lunch.yourdomain.com"
                    className="flex-1 rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green"
                  />
                  <button type="submit"
                    className="px-3 py-2 rounded-full bg-editorial-green text-editorial-paper text-[12px] font-semibold whitespace-nowrap hover:bg-editorial-green-deep transition">
                    Save
                  </button>
                </div>
                {restaurant.customDomain && (
                  <button type="submit" name="customDomain" value=""
                    className="text-[11px] text-editorial-ink-faint hover:text-[#7C3D24] transition">
                    Remove custom domain
                  </button>
                )}
              </form>

              <details className="rounded-lg border border-editorial-line overflow-hidden">
                <summary className="px-3 py-2.5 text-[12px] font-semibold text-editorial-ink-soft cursor-pointer list-none flex items-center justify-between">
                  <span>How to set up DNS</span>
                  <span className="text-[10px] text-editorial-ink-faint">tap to expand</span>
                </summary>
                <div className="px-3 pb-3 border-t border-editorial-line pt-3 space-y-3">
                  <p className="text-[12px] text-editorial-ink-soft">
                    Add a <strong>CNAME record</strong> at your domain registrar:
                  </p>
                  <div className="bg-editorial-paper-2 rounded-lg border border-editorial-line overflow-hidden">
                    <div className="grid grid-cols-3 border-b border-editorial-line px-3 py-1.5">
                      <span className="text-[10px] font-semibold text-editorial-ink-soft uppercase tracking-wide">Type</span>
                      <span className="text-[10px] font-semibold text-editorial-ink-soft uppercase tracking-wide">Name</span>
                      <span className="text-[10px] font-semibold text-editorial-ink-soft uppercase tracking-wide">Value</span>
                    </div>
                    <div className="grid grid-cols-3 px-3 py-2 gap-1">
                      <span className="text-[12px] font-mono font-semibold text-editorial-ink">CNAME</span>
                      <span className="text-[12px] font-mono text-editorial-ink-soft">lunch</span>
                      <span className="text-[11px] font-mono text-editorial-ink-soft break-all">cname.vercel-dns.com</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-editorial-ink-soft">
                    The <strong>Name</strong> is the subdomain part (e.g. for <span className="font-mono">lunch.yourdomain.com</span>, name is <span className="font-mono">lunch</span>).
                  </p>
                  <div className="bg-[#F6EED9] border border-[#E5D6A8] rounded-lg px-3 py-2">
                    <p className="text-[11px] text-[#6E5C2C] font-medium">
                      After adding DNS — also add your custom domain in the{" "}
                      <a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer" className="underline">Vercel dashboard</a>{" "}
                      under Settings → Domains. Changes can take up to 24 hours.
                    </p>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>
      )}

      {/* ── PAYMENTS ────────────────────────────────────────────────── */}
      {tab === "payments" && (
        <div className="rounded-[16px] border border-editorial-line bg-white overflow-hidden max-w-2xl shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
          <div className="px-4 py-3 border-b border-editorial-line">
            <p className="text-[13px] font-semibold text-editorial-ink">Payouts — Stripe Connect</p>
            <p className="text-[11px] text-editorial-ink-faint mt-0.5">
              Connect your Stripe account so customer payments go directly to you.
            </p>
          </div>
          <div className="px-4 py-4 space-y-4">
            {restaurant.stripeOnboardingComplete && restaurant.stripeAccountId ? (
              <div className="flex items-center gap-3 bg-editorial-sage rounded-lg border border-editorial-green px-3 py-2.5">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2C4031" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6L9 17l-5-5"/>
                </svg>
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] font-semibold text-editorial-green">Stripe account connected</p>
                  <p className="text-[11px] text-editorial-green font-mono truncate">{restaurant.stripeAccountId}</p>
                </div>
                <span className="text-[10px] font-bold text-editorial-green bg-editorial-paper-2 px-2 py-0.5 rounded-full whitespace-nowrap">Active</span>
              </div>
            ) : (
              <div className="flex items-center gap-3 bg-[#F6EED9] rounded-lg border border-[#E5D6A8] px-3 py-2.5">
                <p className="text-[12px] text-[#6E5C2C] flex-1">
                  No Stripe account connected — customers can&apos;t check out yet.
                </p>
              </div>
            )}

            <div className="bg-editorial-paper-2 rounded-lg border border-editorial-line px-3 py-3 space-y-1.5">
              <p className="text-[11px] font-semibold text-editorial-ink-soft">How payouts work</p>
              {[
                "Customers pay at checkout on your own Stripe account, under your business name",
                "LunchPad takes no per-order fee. Stripe deducts its standard card processing fee from each payment",
                "Refunds come out of your Stripe balance",
                "Stripe deposits funds to your bank on a rolling 2-day schedule",
              ].map((line) => (
                <div key={line} className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-editorial-ink-faint mt-1.5 flex-shrink-0" />
                  <p className="text-[11px] text-editorial-ink-soft">{line}</p>
                </div>
              ))}
            </div>

            {restaurant.stripeOnboardingComplete && restaurant.stripeAccountId && (
              <div className="rounded-lg border border-editorial-line px-3 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[12px] font-semibold text-editorial-ink">Sales tax (Stripe Tax)</p>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                      restaurant.stripeTaxEnabled
                        ? "text-editorial-green bg-editorial-sage"
                        : "text-editorial-ink-soft bg-editorial-paper-2"
                    }`}
                  >
                    {restaurant.stripeTaxEnabled ? "On" : "Off"}
                  </span>
                </div>
                <p className="text-[11px] text-editorial-ink-soft">
                  You are the seller on every order, so sales tax is yours to collect and file.
                  {restaurant.stripeTaxEnabled
                    ? " Stripe calculates tax at checkout and adds it to the customer's total. Stripe bills its tax fee to your account."
                    : " Tax is not added at checkout, so your menu prices are charged as they are. Turn this on once Stripe Tax is set up on your Stripe account."}
                </p>
                <form action={setStripeTax}>
                  <input type="hidden" name="enabled" value={restaurant.stripeTaxEnabled ? "0" : "1"} />
                  <button
                    type="submit"
                    className="w-full py-2 rounded-full text-[12px] font-semibold border border-editorial-line text-editorial-ink hover:border-editorial-green transition"
                  >
                    {restaurant.stripeTaxEnabled ? "Stop adding sales tax at checkout" : "Add sales tax at checkout"}
                  </button>
                </form>
              </div>
            )}

            <a
              href="/api/stripe/connect/authorize"
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-full text-[13px] font-semibold text-white no-underline transition hover:bg-opacity-90"
              style={{ background: "linear-gradient(135deg, #635bff, #4f46e5)" }}
            >
              {restaurant.stripeOnboardingComplete ? "Resume / edit onboarding" : "Connect Stripe account"}
            </a>
            {restaurant.stripeAccountId && (
              <a href={`https://dashboard.stripe.com/${restaurant.stripeAccountId}/dashboard`} target="_blank" rel="noopener noreferrer"
                className="block text-center text-[11px] text-editorial-green font-medium no-underline hover:underline">
                Open Stripe dashboard ↗
              </a>
            )}

            {restaurant.stripeAccountId && (
              <div className="pt-3 mt-1 border-t border-editorial-line space-y-2">
                <p className="text-[11px] text-editorial-ink-faint">
                  Need to take payments through a <strong>different</strong> Stripe account entirely
                  (not just fix or finish onboarding on this one)? Disconnect it first, then connect
                  the new one.
                </p>
                <p className="text-[11px] text-[#7C3D24] bg-[#F4E3DB] border border-[#E2C3B3] rounded-lg px-3 py-2">
                  Warning: once disconnected, refunds and adjustments on orders already paid through
                  this account will stop working — even old ones. Only disconnect once every order
                  paid on this account is fully settled and won&apos;t need a refund or adjustment.
                </p>
                <form action={disconnectStripeAccount}>
                  <ConfirmButton
                    message="Disconnect this Stripe account? Refunds and adjustments on orders already paid through it will stop working. Only continue if you're sure every past order is fully settled."
                    className="w-full py-2 rounded-full text-[12px] font-semibold text-[#7C3D24] border border-[#E2C3B3] hover:bg-[#F4E3DB] transition"
                  >
                    Disconnect Stripe account
                  </ConfirmButton>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── CASH, ZELLE & DELIVERY ──────────────────────────────────── */}
      {tab === "offline" && (
        <form action={updateOfflineSettings} className="rounded-[16px] border border-editorial-line bg-white overflow-hidden max-w-2xl shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
          <div className="px-4 py-3 border-b border-editorial-line">
            <p className="text-[13px] font-semibold text-editorial-ink">Cash, Zelle &amp; delivery</p>
            <p className="text-[11px] text-editorial-ink-faint mt-0.5">
              Take orders without Stripe. Customers place the order, you collect payment yourself and mark it paid.
            </p>
          </div>
          <div className="px-4 py-4 space-y-4">
            <label className="flex items-center gap-2 cursor-pointer w-fit">
              <input type="checkbox" name="acceptCash" defaultChecked={restaurant.acceptCash} className="rounded border-editorial-line" />
              <span className="text-[13px] text-editorial-ink">Accept cash (on pickup / delivery)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer w-fit">
              <input type="checkbox" name="acceptZelle" defaultChecked={restaurant.acceptZelle} className="rounded border-editorial-line" />
              <span className="text-[13px] text-editorial-ink">Accept Zelle</span>
            </label>
            <div>
              <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Zelle phone or email</label>
              <input type="text" name="zelleHandle" defaultValue={restaurant.zelleHandle ?? ""} placeholder="(555) 123-4567 or you@email.com"
                className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
            </div>
            <div>
              <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Extra payment instructions (optional)</label>
              <textarea name="offlinePaymentInstructions" rows={2} defaultValue={restaurant.offlinePaymentInstructions ?? ""}
                placeholder="e.g. Please pay within 24 hours to hold your order."
                className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
            </div>
            <label className="flex items-center gap-2 cursor-pointer w-fit">
              <input type="checkbox" name="deliveryEnabled" defaultChecked={restaurant.deliveryEnabled} className="rounded border-editorial-line" />
              <span className="text-[13px] text-editorial-ink">Offer delivery to the customer&apos;s address</span>
            </label>
            <div>
              <label className="flex items-center gap-2 cursor-pointer w-fit">
                <input type="checkbox" name="weeklyPlanningEnabled" defaultChecked={restaurant.weeklyPlanningEnabled} className="rounded border-editorial-line" />
                <span className="text-[13px] text-editorial-ink">Let customers plan the whole week</span>
              </label>
              <p className="text-[11px] text-editorial-ink-faint mt-1 ml-6">
                Shows &ldquo;Plan the week&rdquo; (order several days in one checkout). Turn off if you only take single orders.
              </p>
            </div>
            <div>
              <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">Pickup instructions (optional)</label>
              <textarea name="pickupInstructions" rows={2} defaultValue={restaurant.pickupInstructions ?? ""}
                placeholder="e.g. Pickup at 123 Main St, Bellevue between 4–6pm. Ring the bell."
                className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green" />
            </div>
            <p className="text-[11px] text-editorial-ink-faint">
              Tip: create a &ldquo;location&rdquo; (type: Office) for each pickup spot or service area, then add dates under Delivery dates.
              Promo codes apply to card payments only.
            </p>
            <button type="submit"
              className="px-4 py-2 rounded-full bg-editorial-green text-editorial-paper text-[13px] font-semibold hover:bg-editorial-green-deep transition">
              Save
            </button>
          </div>
        </form>
      )}

      {/* ── NOTIFICATIONS ───────────────────────────────────────────── */}
      {tab === "notifications" && (
        <form action={updateKitchenSheetSettings} className="rounded-[16px] border border-editorial-line bg-white overflow-hidden max-w-2xl shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
          <div className="px-4 py-3 border-b border-editorial-line">
            <p className="text-[13px] font-semibold text-editorial-ink">Kitchen sheet automation</p>
            <p className="text-[11px] text-editorial-ink-faint mt-0.5">
              Email the kitchen prep sheet automatically on each delivery day.
            </p>
          </div>
          <div className="px-4 py-4 space-y-3">
            <div>
              <label className="text-[11px] text-editorial-ink-soft font-medium block mb-1">
                Auto-send time <span className="text-editorial-ink-faint font-normal">(in your restaurant&apos;s timezone)</span>
              </label>
              <select name="kitchenSheetSendHour"
                defaultValue={restaurant.kitchenSheetSendHour ?? ""}
                className="w-full rounded-lg border border-editorial-line text-[13px] px-3 py-2 focus:outline-none focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
                <option value="">Disabled — send manually</option>
                {Array.from({ length: 24 }, (_, h) => {
                  const label = h === 0 ? "12:00 AM (midnight)" : h < 12 ? `${h}:00 AM` : h === 12 ? "12:00 PM (noon)" : `${h - 12}:00 PM`;
                  return <option key={h} value={h}>{label}</option>;
                })}
              </select>
              <p className="text-[11px] text-editorial-ink-faint mt-1.5">
                Sent to your contact email once per delivery day. Set a contact email under General first.
              </p>
            </div>
            <button type="submit"
              className="px-4 py-2 rounded-full bg-editorial-green text-editorial-paper text-[13px] font-semibold hover:bg-editorial-green-deep transition">
              Save
            </button>
          </div>
        </form>
      )}

      {/* ── DANGER ──────────────────────────────────────────────────── */}
      {tab === "danger" && (
        <div className="rounded-[16px] border border-[#E2C3B3] bg-white overflow-hidden max-w-2xl shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
          <div className="px-4 py-3 border-b border-[#E2C3B3] bg-[#F4E3DB]">
            <p className="text-[13px] font-semibold text-[#7C3D24]">Danger zone</p>
            <p className="text-[11px] text-[#7C3D24] mt-0.5">These actions are permanent and cannot be undone.</p>
          </div>
          <div className="px-4 py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-medium text-editorial-ink">Change password</p>
                <p className="text-[11px] text-editorial-ink-faint">Update your admin account password</p>
              </div>
              <Link href="/admin/team"
                className="px-3 py-1.5 rounded-lg border border-editorial-line text-[11px] font-semibold text-editorial-ink-soft no-underline hover:bg-editorial-paper-2 transition">
                Go to Team →
              </Link>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-[12px] font-medium text-editorial-ink">Two-factor authentication</p>
                  {mfaEnabled ? (
                    <span className="text-[10px] font-bold text-editorial-green bg-editorial-sage px-1.5 py-0.5 rounded-full">
                      Enabled
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-editorial-ink-faint bg-editorial-paper-2 px-1.5 py-0.5 rounded-full">
                      Not enabled
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-editorial-ink-faint">
                  Extra sign-in protection using a code from an app on your phone
                </p>
              </div>
              <Link href="/admin/settings/mfa"
                className="px-3 py-1.5 rounded-lg border border-editorial-line text-[11px] font-semibold text-editorial-ink-soft no-underline hover:bg-editorial-paper-2 transition">
                Manage 2FA →
              </Link>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-medium text-editorial-ink">Cancel subscription</p>
                <p className="text-[11px] text-editorial-ink-faint">Downgrade or cancel your LunchPad plan</p>
              </div>
              <Link href="/admin/subscription"
                className="px-3 py-1.5 rounded-lg border border-[#E2C3B3] text-[11px] font-semibold text-[#7C3D24] no-underline hover:bg-[#F4E3DB] transition">
                Manage plan →
              </Link>
            </div>
            {hasSampleData && (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium text-editorial-ink">Reset sample data</p>
                  <p className="text-[11px] text-editorial-ink-faint">Delete all sample restaurants, menus, and delivery dates</p>
                </div>
                <form action={resetSampleData}>
                  <button type="submit" className="px-3 py-1.5 rounded-lg border border-[#E2C3B3] text-[11px] font-semibold text-[#7C3D24] no-underline hover:bg-[#F4E3DB] transition">
                    Reset →
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
