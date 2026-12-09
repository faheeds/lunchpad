import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { listOrders } from "@/lib/orders";
import { requireRestaurant } from "@/lib/restaurant";
import { OrdersList } from "@/components/admin/orders-list";
import { formatInTimeZone } from "date-fns-tz";
import { formatCurrency } from "@/lib/utils";
import { auth } from "@/lib/auth";
import { canViewMoney, type AdminRole } from "@/lib/roles";
import { STANDARD_GRADES } from "@/lib/grades";

export const dynamic = "force-dynamic";

/**
 * Returns a query-string with one parameter removed — used by the active
 * filter chips so each chip's "x" link points to "the same URL minus this
 * filter." Operating on a clone keeps the source URLSearchParams safe to
 * reuse for other things (CSV export, labels, etc.).
 */
function stripParam(base: URLSearchParams, key: string): string {
  const next = new URLSearchParams(base);
  next.delete(key);
  const qs = next.toString();
  return qs ? `/admin/orders?${qs}` : "/admin/orders";
}

/**
 * Same idea as stripParam, but removes just one value of a multi-value
 * parameter (e.g. one grade out of several checked) instead of the whole
 * key -- used by the grade filter chips, since a chip represents a single
 * selected grade among possibly many.
 */
function stripParamValue(base: URLSearchParams, key: string, value: string): string {
  const next = new URLSearchParams();
  for (const [k, v] of base.entries()) {
    if (k === key && v === value) continue;
    next.append(k, v);
  }
  const qs = next.toString();
  return qs ? `/admin/orders?${qs}` : "/admin/orders";
}

type OrderSortKey = "delivery-asc" | "delivery-desc" | "created-desc" | "amount-desc" | "amount-asc";

const SORT_OPTIONS: { value: OrderSortKey; label: string }[] = [
  { value: "delivery-asc",  label: "Delivery date — earliest first" },
  { value: "delivery-desc", label: "Delivery date — latest first" },
  { value: "created-desc",  label: "Newest first (placed)" },
  { value: "amount-desc",   label: "Amount — highest" },
  { value: "amount-asc",    label: "Amount — lowest" },
];


export const metadata: Metadata = {
  title: "Orders",
};
export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    deliveryDateId?: string;
    schoolId?: string;
    grade?: string | string[];
    status?: string;
    archived?: string;
    q?: string;
    fromDate?: string;
    toDate?: string;
    sort?: string;
  }>;
}) {
  const [params, restaurant, session] = await Promise.all([searchParams, requireRestaurant(), auth()]);
  // Used to gate destructive bulk actions (cancel/refund) on the client
  // side so STAFF don't see buttons they can't actually click.
  const myRole = ((session?.user as { adminRole?: AdminRole } | undefined)?.adminRole ?? "STAFF") as AdminRole;
  // STAFF never see dollar amounts (revenue tile, order totals, amount sort).
  const showMoney = canViewMoney(myRole);

  // Grade filter is multi-select -- Next.js gives us a string when exactly
  // one "grade" query param is present and a string[] when there are
  // several (or none at all when absent), so normalize to an array once
  // up front for everything below.
  const selectedGrades = params.grade ? (Array.isArray(params.grade) ? params.grade : [params.grade]) : [];

  const sortOptions = SORT_OPTIONS.filter((o) => showMoney || !o.value.startsWith("amount-"));
  const sortKey: OrderSortKey =
    sortOptions.some((o) => o.value === params.sort)
      ? (params.sort as OrderSortKey)
      : "delivery-asc";

  const [orders, schools, allDeliveryDates] = await Promise.all([
    listOrders({
      restaurantId: restaurant.id,
      deliveryDateId: params.deliveryDateId,
      schoolIds: params.schoolId ? [params.schoolId] : [],
      grade: selectedGrades,
      status: params.status,
      archived: params.archived,
      search: params.q,
      fromDate: params.fromDate,
      toDate: params.toDate,
      sort: sortKey,
    }),
    prisma.school.findMany({
      where: { restaurantId: restaurant.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.deliveryDate.findMany({
      where: { school: { restaurantId: restaurant.id } },
      include: { school: true },
      orderBy: { deliveryDate: "desc" },
      take: 60,
    }),
  ]);

  // Deduplicate delivery dates by calendar day
  const seenDates = new Set<string>();
  const deliveryDates = allDeliveryDates.filter((d) => {
    const label = formatInTimeZone(d.deliveryDate, d.school.timezone, "yyyy-MM-dd");
    if (seenDates.has(label)) return false;
    seenDates.add(label);
    return true;
  });

  // Grade options for the filter dropdown — union of every active school's
  // configured grade list, falling back to the generic K-12 list when no
  // school has configured grades yet.
  // Grades, classrooms and "Parent" only make sense when this operator actually
  // serves schools. Caterers and office-only operators never see them.
  // Only operators onboarded through the questionnaire get the adaptive
  // behavior; every existing tenant keeps today's behavior exactly.
  const adaptive = Boolean(restaurant.questionnaireCompletedAt);
  const showSchoolFields =
    !adaptive || (restaurant.operatorType !== "caterer" && schools.some((s) => s.locationType === "SCHOOL"));

  const moreFiltersActive = Boolean(
    params.fromDate || params.toDate || params.deliveryDateId || selectedGrades.length ||
    (params.archived && params.archived !== "exclude") || params.sort,
  );

  const gradeUnion = Array.from(new Set(schools.flatMap((s) => s.grades)));
  const gradeOptions = gradeUnion.length ? gradeUnion : STANDARD_GRADES;

  // Summary stats from returned orders
  // Cash/Zelle orders still awaiting payment are confirmed but not paid yet.
  const paidOrders    = orders.filter(
    (o) => o.status === "PAID" && !(o.payment?.provider === "manual" && o.payment.status === "PENDING"),
  );
  const pendingOrders = orders.filter((o) => o.status === "PENDING");
  const revenue       = paidOrders.reduce((sum, o) => sum + o.totalCents, 0);

  const exportParams = new URLSearchParams();
  if (params.deliveryDateId) exportParams.set("deliveryDateId", params.deliveryDateId);
  if (params.schoolId) exportParams.set("schoolId", params.schoolId);
  selectedGrades.forEach((g) => exportParams.append("grade", g));
  if (params.status && params.status !== "ALL") exportParams.set("status", params.status);
  if (params.archived) exportParams.set("archived", params.archived);
  if (params.fromDate) exportParams.set("fromDate", params.fromDate);
  if (params.toDate) exportParams.set("toDate", params.toDate);
  if (params.q) exportParams.set("q", params.q);
  const exportBase = exportParams.toString() ? `?${exportParams.toString()}` : "";

  // Detect "any filter active" so the Clear button only renders when there's
  // something to clear, and so we can show a chip strip summarizing the
  // active filter set above the form.
  const activeFilterChips: { label: string; href: string }[] = [];
  if (params.q) activeFilterChips.push({ label: `"${params.q}"`, href: stripParam(exportParams, "q") });
  if (params.schoolId) {
    const s = schools.find((x) => x.id === params.schoolId);
    if (s) activeFilterChips.push({ label: s.name, href: stripParam(exportParams, "schoolId") });
  }
  if (params.deliveryDateId) {
    const d = allDeliveryDates.find((x) => x.id === params.deliveryDateId);
    if (d) activeFilterChips.push({
      label: formatInTimeZone(d.deliveryDate, d.school.timezone, "EEE, MMM d"),
      href: stripParam(exportParams, "deliveryDateId"),
    });
  }
  selectedGrades.forEach((g) => activeFilterChips.push({ label: g, href: stripParamValue(exportParams, "grade", g) }));
  if (params.fromDate) activeFilterChips.push({ label: `From ${params.fromDate}`, href: stripParam(exportParams, "fromDate") });
  if (params.toDate) activeFilterChips.push({ label: `Through ${params.toDate}`, href: stripParam(exportParams, "toDate") });
  if (params.status && params.status !== "ALL") activeFilterChips.push({ label: params.status, href: stripParam(exportParams, "status") });
  if (params.archived === "only") activeFilterChips.push({ label: "Archived only", href: stripParam(exportParams, "archived") });
  if (params.archived === "include") activeFilterChips.push({ label: "Inc. archived", href: stripParam(exportParams, "archived") });
  if (sortKey !== "delivery-asc") activeFilterChips.push({
    label: `Sort: ${SORT_OPTIONS.find((o) => o.value === sortKey)?.label ?? sortKey}`,
    href: stripParam(exportParams, "sort"),
  });

  return (
    <div className="space-y-4 pb-10 bg-editorial-paper min-h-screen">

      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[17px] font-semibold text-editorial-ink font-editorial">Orders</h1>
          <p className="text-[11px] text-editorial-ink-soft mt-0.5">
            {orders.length} order{orders.length !== 1 ? "s" : ""} match current filters
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link href="/admin/orders/new"
            className="px-3 py-1.5 rounded-full bg-editorial-green text-editorial-paper text-[11px] font-semibold no-underline hover:bg-editorial-green-deep transition flex items-center gap-1.5">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New order
          </Link>
          <a href={`/api/admin/export${exportBase}`}
            className="px-3 py-1.5 rounded-full border border-editorial-line text-[11px] font-medium text-editorial-ink no-underline hover:border-editorial-green hover:text-editorial-green transition flex items-center gap-1.5">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            CSV
          </a>
          <a href={`/api/admin/labels${exportBase}`} target="_blank" rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-full border border-editorial-line text-[11px] font-medium text-editorial-ink no-underline hover:border-editorial-green hover:text-editorial-green transition flex items-center gap-1.5">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
            </svg>
            Labels PDF
          </a>
          <Link href={`/admin/orders/labels-print${exportBase}`}
            className="px-3 py-1.5 rounded-full border border-editorial-line text-[11px] font-medium text-editorial-ink no-underline hover:border-editorial-green hover:text-editorial-green transition flex items-center gap-1.5">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>
            </svg>
            Print
          </Link>
        </div>
      </div>

      {/* ── Stat tiles ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([
          { label: "Total",    sub: "shown",      value: String(orders.length),         color: "text-editorial-ink", bg: "bg-white", border: "border-editorial-line" },
          { label: "Paid",     sub: "orders",     value: String(paidOrders.length),     color: "text-editorial-green", bg: "bg-editorial-sage", border: "border-editorial-sage" },
          { label: "Pending",  sub: "orders",     value: String(pendingOrders.length),  color: "text-editorial-clay", bg: "bg-[#F6EED9]", border: "border-[#E5D6A8]" },
          ...(showMoney ? [{ label: "Revenue",  sub: "from paid",  value: formatCurrency(revenue),       color: "text-editorial-green", bg: "bg-white", border: "border-editorial-line" }] : []),
        ] as const).map(({ label, sub, value, color, bg, border }) => (
          <div key={label} className={`${bg} border ${border} rounded-[16px] p-3.5 min-h-20 shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]`}>
            <p className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide mb-1">
              {label}
            </p>
            <p className={`text-2xl font-bold ${color} leading-tight`}>
              {value}
            </p>
            <p className="text-[10px] text-editorial-ink-faint mt-1">{sub}</p>
          </div>
        ))}
      </div>

      {/* ── Active filter chips — let operators see at a glance what's
          narrowing the result set, with a 1-click way to drop any one
          filter without clearing the whole form. */}
      {activeFilterChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide">
            Active filters:
          </span>
          {activeFilterChips.map((chip) => (
            <Link
              key={chip.label}
              href={chip.href}
              className="inline-flex items-center gap-1 rounded-full bg-editorial-paper-2 hover:border hover:border-editorial-line transition px-2.5 py-1 text-[11px] font-medium text-editorial-ink-soft no-underline"
            >
              {chip.label}
              <span aria-hidden="true" className="text-editorial-ink-faint hover:text-editorial-ink">×</span>
            </Link>
          ))}
          <Link
            href="/admin/orders"
            className="text-[11px] text-editorial-ink-faint underline-offset-2 hover:underline"
          >
            Clear all
          </Link>
        </div>
      )}

      {/* ── Filter bar ─────────────────────────────────────────────── */}
      <form className="rounded-[16px] border border-editorial-line bg-white p-3 shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
        <div className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[200px]">
          <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Search</label>
          <div className="relative">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#938B78" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              type="search"
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Name, email, order #, school, or item…"
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 pl-8 pr-3 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green"
            />
          </div>
        </div>
          <div className="w-full sm:w-[170px]">
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Location</label>
            <select name="schoolId" defaultValue={params.schoolId ?? ""}
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
              <option value="">All locations</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-[150px]">
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Status</label>
            <select name="status" defaultValue={params.status ?? "ALL"}
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
              <option value="ALL">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="PAID">Paid</option>
              <option value="REFUNDED">Refunded</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <button type="submit" className="px-5 py-1.5 rounded-full bg-editorial-green text-editorial-paper text-[12px] font-semibold hover:bg-editorial-green-deep transition">
            Apply
          </button>
          <Link href="/admin/orders"
            className="px-4 py-1.5 rounded-full border border-editorial-line text-editorial-ink text-[12px] font-medium no-underline hover:border-editorial-green hover:text-editorial-green transition whitespace-nowrap">
            Clear
          </Link>
        </div>

        <details className="mt-2" open={moreFiltersActive || !adaptive}>
          <summary className="cursor-pointer select-none text-[12px] font-semibold text-editorial-green">More filters (dates, delivery date, show, sort)</summary>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
        {/* Date range — operators looking at a week or month of orders need
            a span, not just a single calendar day. fromDate/toDate are
            inclusive on both ends. The single-date dropdown below still
            works for picking one specific delivery date. */}
        <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          <div>
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">From date</label>
            <input
              type="date"
              name="fromDate"
              defaultValue={params.fromDate ?? ""}
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Through date</label>
            <input
              type="date"
              name="toDate"
              defaultValue={params.toDate ?? ""}
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green"
            />
          </div>
        </div>

          <div>
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Delivery date</label>
            <select name="deliveryDateId" defaultValue={params.deliveryDateId ?? ""}
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
              <option value="">All dates</option>
              {deliveryDates.map((d) => (
                <option key={d.id} value={d.id}>
                  {formatInTimeZone(d.deliveryDate, d.school.timezone, "EEE, MMM d")}
                </option>
              ))}
            </select>
          </div>
          {showSchoolFields && (
          <div>
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">
              Grade {selectedGrades.length > 0 ? `(${selectedGrades.length})` : ""}
            </label>
            {/* Multi-select: check any number of grades to match orders in
                ANY of them (e.g. check every grade in the "2-5" wing to
                print just that level's labels). Leave all unchecked for
                every grade. */}
            <div className="w-full rounded-lg border border-editorial-line text-[12px] px-2 py-1.5 max-h-[74px] overflow-y-auto flex flex-wrap gap-x-2.5 gap-y-1 focus-within:border-editorial-green focus-within:ring-1 focus-within:ring-editorial-green">
              {gradeOptions.map((g) => (
                <label key={g} className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-editorial-ink">
                  <input
                    type="checkbox"
                    name="grade"
                    value={g}
                    defaultChecked={selectedGrades.includes(g)}
                    className="accent-editorial-green"
                  />
                  {g}
                </label>
              ))}
            </div>
          </div>
          )}
          <div>
            <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Show</label>
            <select name="archived" defaultValue={params.archived ?? "exclude"}
              className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
              <option value="exclude">Active only</option>
              <option value="include">Active + archived</option>
              <option value="only">Archived only</option>
            </select>
          </div>
        <div className="sm:col-span-2">
          <label className="text-[10px] font-semibold text-editorial-ink-faint uppercase tracking-wide block mb-1">Sort by</label>
          <select name="sort" defaultValue={sortKey}
            className="w-full rounded-lg border border-editorial-line text-[12px] py-1.5 px-2 focus:border-editorial-green focus:ring-1 focus:ring-editorial-green">
            {sortOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

          </div>
        </details>
      </form>

      {/* ── Orders list ────────────────────────────────────────────── */}
      <OrdersList orders={orders} myRole={myRole} showSchoolFields={showSchoolFields} adaptive={adaptive} showMoney={showMoney} />
    </div>
  );
}
