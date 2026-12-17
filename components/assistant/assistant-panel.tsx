"use client";

import { useCallback, useRef, useState } from "react";
import type { AssistantNotice, AssistantResultItem } from "@/lib/assistant/types";
import { AssistantNotices, AssistantResults } from "./assistant-results";
import { useSpeech } from "./use-speech";

type Source = "TEXT" | "VOICE" | "CHIP";
type ApiResponse = {
  queryId: string | null;
  answer: string;
  results: AssistantResultItem[];
  notices: AssistantNotice[];
  chips: string[];
  total: number;
};

const STARTER_CHIPS = ["What's popular?", "Under $10", "Kid-friendly", "No onions"];
const MAX_LEN = 200;
const PAGE = 10;
const MAX_SHOWN = 50;

export function AssistantPanel() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<ApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const last = useRef<{ q: string; source: Source } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const ask = useCallback(async (text: string, source: Source, limit?: number) => {
    const question = text.trim().slice(0, MAX_LEN);
    if (!question) return;
    const mine = ++seq.current;
    last.current = { q: question, source };
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: question, source, ...(source === "CHIP" ? { chip: question.slice(0, 60) } : {}), ...(limit ? { limit } : {}) }),
      });
      if (mine !== seq.current) return;
      if (res.status === 429) {
        setError("That's a lot of questions at once. Give it a few seconds and try again.");
        return;
      }
      if (!res.ok) {
        setError("The menu assistant isn't available right now. You can still browse the menu below.");
        return;
      }
      setData((await res.json()) as ApiResponse);
    } catch {
      if (mine === seq.current) setError("Couldn't reach the menu assistant. Check your connection and try again.");
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  }, []);

  const speech = useSpeech((transcript) => {
    setQ(transcript);
    void ask(transcript, "VOICE");
  });

  const clear = () => {
    seq.current++;
    last.current = null;
    setQ("");
    setData(null);
    setError(null);
    setBusy(false);
    inputRef.current?.focus();
  };

  const chips = data?.chips?.length ? data.chips : STARTER_CHIPS;
  const ink = "var(--body-text, #211D15)";

  return (
    <section
      aria-label="Menu assistant"
      style={{ background: "#F6F1E6", padding: "4px 16px 18px" }}
      className="lg:mx-auto lg:max-w-2xl lg:px-8"
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q, "TEXT");
        }}
        style={{ display: "flex", gap: 8, alignItems: "stretch" }}
      >
        <label htmlFor="assistant-q" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
          Ask about the menu
        </label>
        <input
          id="assistant-q"
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value.slice(0, MAX_LEN))}
          placeholder="Ask: no onions, under $10, something for my kid…"
          autoComplete="off"
          enterKeyHint="search"
          style={{
            flex: 1, minWidth: 0, fontSize: 16, padding: "11px 14px", borderRadius: 12,
            border: "1.5px solid #E3DBC6", background: "white", color: ink,
          }}
        />
        {speech.supported && (
          <button
            type="button"
            onClick={speech.listening ? speech.stop : speech.start}
            aria-pressed={speech.listening}
            aria-label={speech.listening ? "Stop listening" : "Ask by voice"}
            style={{
              width: 46, flexShrink: 0, borderRadius: 12, cursor: "pointer",
              border: "1.5px solid " + (speech.listening ? "var(--accent, #C0673E)" : "#E3DBC6"),
              background: speech.listening ? "var(--accent, #C0673E)" : "white",
              color: speech.listening ? "#F6F1E6" : ink,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v4" />
            </svg>
          </button>
        )}
        <button
          type="submit"
          disabled={busy || !q.trim()}
          style={{
            padding: "0 16px", borderRadius: 12, border: "none", flexShrink: 0,
            background: "var(--brand-hex, #2C4031)", color: "#F6F1E6", fontSize: 14, fontWeight: 700,
            cursor: busy || !q.trim() ? "default" : "pointer", opacity: busy || !q.trim() ? 0.55 : 1,
          }}
        >
          {busy ? "…" : "Ask"}
        </button>
      </form>

      <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "10px 0 2px" }}>
        {chips.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              setQ(c);
              void ask(c, "CHIP");
            }}
            style={{
              flexShrink: 0, padding: "7px 13px", borderRadius: 20, cursor: "pointer",
              background: "white", border: "1.5px solid #E3DBC6", fontSize: 14, fontWeight: 600, color: ink,
            }}
          >
            {c}
          </button>
        ))}
      </div>

      <div aria-live="polite" style={{ marginTop: 8 }}>
        {(speech.error || error) && (
          <p style={{ margin: "6px 0 0", fontSize: 14, color: "#8A2B12" }}>{speech.error ?? error}</p>
        )}
        {data && !error && (
          <>
            <p style={{ margin: "10px 0 0", fontSize: 15, fontWeight: 600, color: ink, lineHeight: 1.45 }}>{data.answer}</p>
            <AssistantNotices notices={data.notices} />
            <AssistantResults results={data.results} queryId={data.queryId} />
            {data.total > data.results.length && (
              <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span style={{ fontSize: 14, color: "rgba(var(--body-text-rgb, 33,29,21), 0.65)" }}>
                  Showing {data.results.length} of {data.total}
                </span>
                {data.results.length < MAX_SHOWN && last.current && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => last.current && void ask(last.current.q, last.current.source, Math.min(MAX_SHOWN, data.results.length + PAGE))}
                    style={{ padding: "7px 14px", borderRadius: 20, cursor: "pointer", background: "white", border: "1.5px solid #E3DBC6", fontSize: 14, fontWeight: 600, color: ink }}
                  >
                    Show more
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={clear}
              style={{ marginTop: 12, background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 14, fontWeight: 600, color: "var(--accent-text, #C0673E)", textDecoration: "underline" }}
            >
              Clear and see the full menu
            </button>
          </>
        )}
      </div>
    </section>
  );
}
