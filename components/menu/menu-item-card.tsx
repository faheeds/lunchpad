"use client";

import { useState } from "react";
import Link from "next/link";

type MenuOption = {
  id: string;
  name: string;
  optionType: "ADD_ON" | "REMOVAL";
  priceDeltaCents: number;
};

type MenuItem = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  basePriceCents: number;
  options: MenuOption[];
  sizes?: { id: string; name: string; priceCents: number }[];
};

type Props = {
  item: MenuItem;
};

function stripCategoryPrefix(description: string | null): string | null {
  if (!description) return null;
  // Descriptions are stored as "Category Name. Actual description text."
  const match = description.match(/^[^.]+\.\s*([\s\S]*)/);
  return match ? match[1].trim() || null : description;
}

function fmt(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function MenuItemCard({ item }: Props) {
  const [imgFailed, setImgFailed] = useState(false);
  const [addonsOpen, setAddonsOpen] = useState(false);
  // Use admin-uploaded URL from DB; fall back to nothing (shows placeholder)
  const imageUrl = item.imageUrl ?? null;
  const description = stripCategoryPrefix(item.description);
  const addons = item.options.filter((o) => o.optionType === "ADD_ON");
  const sizes = item.sizes ?? [];
  // Multi-size items: the customer picks the size on the card before ordering.
  const [pickedSize, setPickedSize] = useState("");
  const needsSize = sizes.length > 1 && !pickedSize;

  return (
    <div style={{
      background: "white",
      borderRadius: 18,
      overflow: "hidden",
      boxShadow: "0 1px 4px rgba(var(--body-text-rgb, 33,29,21), 0.08)",
      display: "flex",
      flexDirection: "column",
      border: "1px solid #E3DBC6",
    }}>
      {/* Photo or editorial placeholder */}
      <div style={{ position: "relative", height: 160, overflow: "hidden", flexShrink: 0 }}>
        {imageUrl && !imgFailed ? (
          <img
            src={imageUrl}
            alt={item.name}
            width={300}
            height={160}
            onError={() => setImgFailed(true)}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <div style={{
            width: "100%", height: "100%",
            background: "#EFE8D7",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 48, color: "#C0B8A0",
          }}>
            {/* subtle placeholder — no emoji */}
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
              <circle cx="12" cy="13" r="4"/>
            </svg>
          </div>
        )}
        {/* Price badge */}
        <div style={{
          position: "absolute", bottom: 10, right: 10,
          background: "var(--body-text, #211D15)",
          borderRadius: 10, padding: "4px 10px",
          fontSize: 13, fontWeight: 700, color: "#F6F1E6",
          letterSpacing: "0.01em",
          fontFamily: "var(--font-display, Fraunces), Georgia, serif",
        }}>
          {sizes.length > 1 ? `From ${fmt(Math.min(...sizes.map((z) => z.priceCents)))}` : fmt(sizes.length === 1 ? sizes[0].priceCents : item.basePriceCents)}
        </div>
      </div>

      {/* Content */}
      <div style={{ padding: "14px 16px 16px", flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
        <p style={{ fontSize: 15, fontWeight: 700, color: "var(--body-text, #211D15)", lineHeight: 1.2, margin: 0, fontFamily: "var(--font-display, Fraunces), Georgia, serif" }}>
          {item.name}
        </p>

        {description && (
          <p style={{ fontSize: 14, color: "#938B78", lineHeight: 1.55, margin: 0 }}>
            {description}
          </p>
        )}

        {/* Sizes — customer picks one here; the choice carries into the order form */}
        {sizes.length > 1 && (
          <div>
            <p style={{ fontSize: 11, fontWeight: 600, color: "var(--body-text, #211D15)", margin: "0 0 4px" }}>
              Choose a size{!pickedSize && <span style={{ color: "var(--accent-text, #C0673E)" }}> (required)</span>}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {sizes.map((z) => {
                const active = pickedSize === z.name;
                return (
                  <button key={z.id} type="button" onClick={() => setPickedSize(z.name)} style={{
                    fontSize: 11, padding: "3px 8px", borderRadius: 20, cursor: "pointer",
                    background: active ? "var(--brand-hex, #2C4031)" : "#EFE8D7", color: active ? "#F6F1E6" : "var(--body-text, #211D15)",
                    border: "1px solid " + (active ? "var(--brand-hex, #2C4031)" : "#E3DBC6"), fontWeight: 600,
                  }}>
                    {z.name} {fmt(z.priceCents)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Add-ons — collapsible */}
        {addons.length > 0 && (
          <div style={{ borderTop: "1px solid #E3DBC6", paddingTop: 8 }}>
            <button
              onClick={() => setAddonsOpen((o) => !o)}
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                width: "100%", background: "none", border: "none",
                padding: 0, cursor: "pointer",
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 600, color: "var(--accent-text, #C0673E)", fontFamily: "var(--font-display, Fraunces), Georgia, serif" }}>
                + {addons.length} add-on{addons.length > 1 ? "s" : ""} available
              </span>
              <svg
                width="14" height="14" viewBox="0 0 24 24" fill="none"
                stroke="#938B78" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                style={{ transform: addonsOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }}
              >
                <path d="M6 9l6 6 6-6"/>
              </svg>
            </button>

            {addonsOpen && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }}>
                {addons.map((o) => (
                  <span key={o.id} style={{
                    fontSize: 11, padding: "3px 8px", borderRadius: 20,
                    background: "rgba(var(--brand-rgb, 44,64,49), 0.15)", color: "var(--brand-on-white, #2C4031)",
                    border: "1px solid rgba(var(--brand-rgb, 44,64,49), 0.15)", fontWeight: 500,
                  }}>
                    + {o.name}{o.priceDeltaCents ? ` (${fmt(o.priceDeltaCents)})` : " (free)"}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Order CTA */}
      <div style={{ padding: "0 16px 16px" }}>
        {needsSize ? (
          <div style={{
            display: "block", textAlign: "center",
            background: "#E3DBC6", color: "#938B78",
            borderRadius: 10, padding: "10px 16px",
            fontSize: 13, fontWeight: 600,
            fontFamily: "var(--font-display, Fraunces), Georgia, serif",
          }}>
            Choose a size to order
          </div>
        ) : (
        <Link href={`/order?item=${item.slug}${pickedSize ? `&size=${encodeURIComponent(pickedSize)}` : ""}`} style={{
          display: "block", textAlign: "center",
          background: "var(--accent, #C0673E)", color: "#F6F1E6",
          borderRadius: 10, padding: "10px 16px",
          fontSize: 13, fontWeight: 600, textDecoration: "none",
          letterSpacing: "0.01em",
          fontFamily: "var(--font-display, Fraunces), Georgia, serif",
        }}>
          Order this item →
        </Link>
        )}
      </div>
    </div>
  );
}
