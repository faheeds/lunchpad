import Link from "next/link";
import type { AssistantInsights } from "@/lib/assistant/insights";
import { getAssistantInsights } from "@/lib/assistant/data";

function Questions({ title, hint, rows }: { title: string; hint: string; rows: { q: string; count: number }[] }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-editorial-ink-faint">{title}</p>
      <p className="text-[11px] text-editorial-ink-soft mb-2">{hint}</p>
      {rows.length === 0 ? (
        <p className="text-[13px] text-editorial-ink-faint">Nothing yet</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.q} className="flex items-baseline justify-between gap-3 text-[13px] text-editorial-ink">
              <span className="truncate">{r.q}</span>
              <span className="tabular-nums text-editorial-ink-faint flex-shrink-0">{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AssistantInsightsView({ insights, manageLink = true }: { insights: AssistantInsights; manageLink?: boolean }) {
  const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
  return (
    <div className="bg-white border border-editorial-line rounded-[16px] p-5 shadow-[0_18px_44px_-22px_rgba(33,29,21,0.20)]">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-editorial-ink-faint mb-1">Menu assistant</p>
          <p className="text-[13px] text-editorial-ink-soft">What customers asked in the last {insights.days} days</p>
        </div>
        {manageLink && (
          <Link href="/admin/assistant" className="text-[12px] font-medium text-editorial-green no-underline hover:underline flex-shrink-0">
            Manage →
          </Link>
        )}
      </div>

      {insights.total === 0 ? (
        <p className="text-[13px] text-editorial-ink-soft">
          No questions yet. Customers see the search bar on your menu page; their questions will show up here.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 mb-5">
            {[
              { label: "Questions", value: String(insights.total) },
              { label: "Found nothing", value: String(insights.unansweredCount) },
              { label: "Tapped a result", value: pct(insights.clickRate) },
            ].map((s) => (
              <div key={s.label}>
                <p className="text-2xl font-bold font-editorial text-editorial-green leading-tight tabular-nums">{s.value}</p>
                <p className="text-[10px] text-editorial-ink-faint">{s.label}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Questions title="Top questions" hint="What people ask most" rows={insights.topQuestions} />
            <Questions title="Found nothing" hint="Items you may want to add or name differently" rows={insights.unanswered} />
          </div>
        </>
      )}
    </div>
  );
}

/** Server component: loads and renders the numbers; renders nothing if they can't load. */
export async function AssistantInsightsCard({ restaurantId, manageLink = true }: { restaurantId: string; manageLink?: boolean }) {
  let insights: AssistantInsights;
  try {
    insights = await getAssistantInsights(restaurantId, 30);
  } catch {
    return null;
  }
  return <AssistantInsightsView insights={insights} manageLink={manageLink} />;
}
