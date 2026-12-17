"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { splitQuestions, type FaqDraft } from "@/lib/assistant/faq";

type Row = { questions: string; answer: string };

const inputCls =
  "w-full rounded-[10px] border border-editorial-line bg-white px-3 py-2 text-[14px] text-editorial-ink focus:outline-none focus:border-editorial-green";

export function AssistantSettingsForm({
  initial,
}: {
  initial: { enabled: boolean; allergenNotice: string; faq: FaqDraft[] };
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [allergen, setAllergen] = useState(initial.allergenNotice);
  const [rows, setRows] = useState<Row[]>(
    initial.faq.map((f) => ({ questions: f.questions.join(", "), answer: f.answer })),
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const update = (i: number, patch: Partial<Row>) =>
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));

  async function save() {
    setSaving(true);
    setMsg(null);
    const faq = rows
      .map((r) => ({ questions: splitQuestions(r.questions), answer: r.answer.trim() }))
      .filter((r) => r.questions.length > 0 || r.answer);
    if (faq.some((f) => f.questions.length === 0 || !f.answer)) {
      setSaving(false);
      setMsg({ ok: false, text: "Each answer needs at least one question, and each question needs an answer." });
      return;
    }
    try {
      const res = await fetch("/api/admin/assistant", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assistantEnabled: enabled, allergenNotice: allergen.trim() || null, faq }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setMsg({ ok: false, text: data.error ?? "Couldn't save. Try again." });
      } else {
        setMsg({ ok: true, text: "Saved. Customers see changes within a minute." });
        router.refresh();
      }
    } catch {
      setMsg({ ok: false, text: "Couldn't reach the server. Check your connection and try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-editorial-line rounded-[16px] p-5 space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="mt-1 h-4 w-4" />
          <span>
            <span className="block text-[14px] font-semibold text-editorial-ink">Show the assistant on my menu page</span>
            <span className="block text-[12px] text-editorial-ink-soft">
              A search bar that answers questions like &ldquo;no onions&rdquo; or &ldquo;under $10&rdquo;. Free to run.
            </span>
          </span>
        </label>
      </section>

      <section className="bg-white border border-editorial-line rounded-[16px] p-5 space-y-2">
        <label htmlFor="allergen" className="block text-[14px] font-semibold text-editorial-ink">Allergy message</label>
        <p className="text-[12px] text-editorial-ink-soft">
          Shown whenever a customer mentions an allergy. Leave blank to use the standard message.
        </p>
        <textarea
          id="allergen"
          value={allergen}
          onChange={(e) => setAllergen(e.target.value.slice(0, 400))}
          rows={3}
          placeholder="Our kitchen handles peanuts and tree nuts. Please call before ordering if you have a severe allergy."
          className={inputCls}
        />
        <p className="text-[11px] text-editorial-ink-faint text-right">{allergen.length}/400</p>
      </section>

      <section className="bg-white border border-editorial-line rounded-[16px] p-5 space-y-3">
        <div>
          <p className="text-[14px] font-semibold text-editorial-ink">Your answers</p>
          <p className="text-[12px] text-editorial-ink-soft">
            Teach the assistant things only you know, like parking or catering. Put a few ways people might ask, separated by commas.
            Your answers come before the built-in ones for hours, contact and delivery.
          </p>
        </div>
        {rows.map((row, i) => (
          <div key={i} className="rounded-[12px] border border-editorial-line p-3 space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-editorial-ink-faint" htmlFor={`q-${i}`}>
              When someone asks about
            </label>
            <input
              id={`q-${i}`}
              value={row.questions}
              onChange={(e) => update(i, { questions: e.target.value })}
              placeholder="parking, where do I park"
              className={inputCls}
            />
            <label className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-editorial-ink-faint" htmlFor={`a-${i}`}>
              Say
            </label>
            <textarea
              id={`a-${i}`}
              value={row.answer}
              onChange={(e) => update(i, { answer: e.target.value.slice(0, 600) })}
              rows={2}
              placeholder="Free lot behind the building."
              className={inputCls}
            />
            <button type="button" onClick={() => setRows((r) => r.filter((_, idx) => idx !== i))} className="text-[12px] text-editorial-clay hover:underline">
              Remove
            </button>
          </div>
        ))}
        {rows.length < 20 && (
          <button
            type="button"
            onClick={() => setRows((r) => [...r, { questions: "", answer: "" }])}
            className="px-3 py-2 rounded-full text-[12px] font-medium border border-editorial-line text-editorial-ink hover:border-editorial-green hover:text-editorial-green transition"
          >
            + Add an answer
          </button>
        )}
      </section>

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="px-5 py-2.5 rounded-full text-[13px] font-semibold text-white bg-editorial-green disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        {msg && (
          <p role="status" className={`text-[13px] ${msg.ok ? "text-editorial-green" : "text-editorial-clay"}`}>
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
}
