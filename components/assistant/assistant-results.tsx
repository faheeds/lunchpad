"use client";

import Link from "next/link";
import type { AssistantNotice, AssistantResultItem } from "@/lib/assistant/types";
import { buildOrderHref } from "@/lib/assistant/order-link";

const fmt = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export function AssistantNotices({ notices }: { notices: AssistantNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
      {notices.map((n, i) =>
        n.kind === "ALLERGEN" ? (
          <div
            key={i}
            role="note"
            style={{
              borderRadius: 12, padding: "10px 12px", fontSize: 14, lineHeight: 1.5,
              background: "#FFF7E0", border: "1px solid #E8D48A", color: "#4A3B00",
            }}
          >
            <strong style={{ display: "block", marginBottom: 2 }}>Allergies</strong>
            {n.text}
            {n.contactPhone && (
              <>
                {" "}
                <a href={`tel:${n.contactPhone.replace(/[^\d+]/g, "")}`} style={{ color: "inherit", fontWeight: 700 }}>
                  {n.contactPhone}
                </a>
              </>
            )}
          </div>
        ) : (
          <p key={i} style={{ margin: 0, fontSize: 14, color: "rgba(var(--body-text-rgb, 33,29,21), 0.7)" }}>
            {n.text}
          </p>
        ),
      )}
    </div>
  );
}

/** Tells the server which result was tapped. Best effort; never blocks navigation. */
function reportClick(queryId: string | null, itemId: string) {
  if (!queryId) return;
  try {
    void fetch("/api/assistant/click", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ queryId, itemId }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export function AssistantResults({ results, queryId = null }: { results: AssistantResultItem[]; queryId?: string | null }) {
  if (results.length === 0) return null;
  return (
    <ul style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      {results.map((r) => (
        <li key={r.itemId}>
          <Link
            href={buildOrderHref(r)}
            onClick={() => reportClick(queryId, r.itemId)}
            style={{
              display: "flex", alignItems: "center", gap: 12, padding: 10,
              background: "white", border: "1px solid #E3DBC6", borderRadius: 14,
              textDecoration: "none", color: "var(--body-text, #211D15)",
            }}
          >
            <div style={{ width: 56, height: 56, borderRadius: 10, overflow: "hidden", flexShrink: 0, background: "#EFE8D7" }}>
              {r.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.imageUrl} alt="" width={56} height={56} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.25, fontFamily: "var(--font-display, Fraunces), Georgia, serif" }}>
                {r.name}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 14, color: "rgba(var(--body-text-rgb, 33,29,21), 0.65)" }}>
                {r.fromPrice ? "From " : ""}
                {fmt(r.priceCents)}
                {r.needsChoice ? " · choose options" : ""}
              </p>
              {r.match === "MADE_WITHOUT" && r.appliedRemovals.length > 0 && (
                <p style={{ margin: "4px 0 0", fontSize: 13, fontWeight: 600, color: "var(--brand-on-white, #2C4031)" }}>
                  Made without {r.appliedRemovals.join(", ")}
                </p>
              )}
            </div>
            <span aria-hidden="true" style={{ fontSize: 14, fontWeight: 700, color: "var(--accent-text, #C0673E)", flexShrink: 0 }}>
              Order →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
