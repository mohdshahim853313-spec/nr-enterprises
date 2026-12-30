"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import CarpetSphere from "@/components/home/CarpetSphere";

interface ProductSummary {
  id: string;
  name: string;
  category?: string;
  images: string[];
  show_etsy?: boolean;
}

interface ColorImageAssignModalProps {
  isOpen: boolean;
  onClose: () => void;
  colorCode: string;
  colorName: string;
  colorHex: string;
  colorThumbnails: Record<string, Record<string, string>>;
  onSaved: (nextMap: Record<string, Record<string, string>>) => void;
}

// Convert huge full-res Etsy images to tiny fast preview thumbs ONLY for display inside the Admin picker.
// The original full-resolution URL is still what gets saved to Supabase.
function getFastThumbUrl(url: string): string {
  if (!url) return "";
  if (url.includes("etsystatic.com") && url.includes("il_fullxfull")) {
    return url.replace("il_fullxfull", "il_340x270");
  }
  return url;
}

export default function ColorImageAssignModal({
  isOpen,
  onClose,
  colorCode,
  colorName,
  colorHex,
  colorThumbnails,
  onSaved,
}: ColorImageAssignModalProps) {
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localMap, setLocalMap] = useState<Record<string, Record<string, string>>>(colorThumbnails);
  const [search, setSearch] = useState("");
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<"assigned" | "all">("assigned");
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const normalizedCode = colorCode.toLowerCase().trim();

  useEffect(() => {
    if (!isOpen) return;
    setLocalMap(colorThumbnails || {});
    setStatusMsg(null);
    setActiveProductId(null);
    setSearch("");

    let cancelled = false;
    setLoading(true);
    supabase
      .from("products")
      .select("id, name, category, images, show_etsy")
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (!error && data) {
          setProducts(
            data.map((p: any) => ({
              id: p.id,
              name: p.name || "Untitled Rug",
              category: p.category || "",
              images: Array.isArray(p.images) ? p.images.filter(Boolean) : [],
              show_etsy: Boolean(p.show_etsy),
            }))
          );
        }
        setLoading(false);
      });

    // Lock background scroll while modal is open
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, colorThumbnails]);

  const assignedIds = useMemo(() => {
    const ids: string[] = [];
    for (const [pid, cmap] of Object.entries(localMap || {})) {
      if (cmap && cmap[normalizedCode]) ids.push(pid);
    }
    return new Set(ids);
  }, [localMap, normalizedCode]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    return products.filter((p) => {
      if (viewTab === "assigned" && !assignedIds.has(p.id)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
  }, [products, viewTab, assignedIds, search]);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === activeProductId) || null,
    [products, activeProductId]
  );

  const assignImage = (productId: string, fullImageUrl: string) => {
    setLocalMap((prev) => ({
      ...prev,
      [productId]: {
        ...(prev[productId] || {}),
        [normalizedCode]: fullImageUrl,
      },
    }));
    setStatusMsg(null);
  };

  const removeAssignment = (productId: string) => {
    setLocalMap((prev) => {
      const next = { ...prev };
      if (next[productId]) {
        const inner = { ...next[productId] };
        delete inner[normalizedCode];
        if (Object.keys(inner).length === 0) {
          delete next[productId];
        } else {
          next[productId] = inner;
        }
      }
      return next;
    });
    setStatusMsg(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const { error } = await supabase.from("site_content").upsert({
        id: "product_color_thumbnails",
        data: localMap,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      onSaved(localMap);
      setStatusMsg({
        type: "success",
        text: `Saved! ${assignedIds.size} product images linked to "${colorName}".`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: "error",
        text: err?.message || "Failed to save color image assignments.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        backgroundColor: "rgba(0,0,0,0.65)",
      }}
      className="backdrop-blur-xs"
    >
      <div
        style={{ width: "min(1080px, 92vw)", height: "min(620px, 80vh)" }}
        className="bg-white rounded-2xl shadow-2xl border border-rose-200 flex flex-col overflow-hidden"
      >
        {/* Compact Sticky Header */}
        <div className="bg-gradient-to-r from-rose-950 via-pink-950 to-slate-900 text-white px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 bg-white/95 rounded-full p-0.5 shadow-sm">
              <CarpetSphere hex={colorHex} code={colorCode} name={colorName} />
            </div>
            <div className="min-w-0 leading-tight">
              <span className="text-[9.5px] uppercase tracking-[0.18em] text-rose-200 font-bold block">
                Assign Product Images
              </span>
              <h3 className="text-base font-serif truncate">
                {colorName || colorCode}{" "}
                <span className="text-[11px] font-mono text-rose-200/90">({normalizedCode})</span>
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-rose-100 hover:text-white text-lg leading-none px-2 py-1 rounded-full hover:bg-white/10 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Compact Toolbar */}
        <div className="px-4 py-2 bg-rose-50/70 border-b border-rose-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewTab("assigned")}
              className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                viewTab === "assigned"
                  ? "bg-rose-900 text-white"
                  : "bg-white text-rose-900 border border-rose-200 hover:bg-rose-100"
              }`}
            >
              Assigned ({assignedIds.size})
            </button>
            <button
              type="button"
              onClick={() => setViewTab("all")}
              className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                viewTab === "all"
                  ? "bg-rose-900 text-white"
                  : "bg-white text-rose-900 border border-rose-200 hover:bg-rose-100"
              }`}
            >
              All Products ({products.length})
            </button>
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search rug name..."
            className="w-full sm:w-60 bg-white border border-rose-200 rounded-full px-3 py-1 text-xs outline-none focus:border-rose-600"
          />
        </div>

        {/* Split Body: Independent Scrollable Left Grid + Right Gallery Picker */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left: Product Cards */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
            {loading ? (
              <div className="text-center py-12 text-xs text-slate-500">Loading products...</div>
            ) : filteredProducts.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 px-4">
                {viewTab === "assigned"
                  ? 'Abhi is color me koi product assigned nahi hai. Upar "All Products" click karke kisi bhi rug ki photo assign karein!'
                  : "No matching products found."}
              </div>
            ) : (
              <div
                className={`grid auto-rows-max gap-2.5 ${
                  activeProduct
                    ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4"
                    : "grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6"
                }`}
              >
                {filteredProducts.map((p) => {
                  const assignedImg = localMap?.[p.id]?.[normalizedCode];
                  const fullThumb = assignedImg || p.images[0] || "";
                  const fastThumb = getFastThumbUrl(fullThumb);
                  const isSelected = activeProductId === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setActiveProductId(p.id)}
                      className={`group relative rounded-lg border-2 p-1.5 bg-white cursor-pointer transition-colors ${
                        isSelected
                          ? "border-rose-700 ring-2 ring-rose-200 shadow-sm"
                          : assignedImg
                          ? "border-emerald-300 hover:border-emerald-500"
                          : "border-slate-200 hover:border-rose-300"
                      }`}
                    >
                      {assignedImg && (
                        <button
                          type="button"
                          title="Remove from this color"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeAssignment(p.id);
                          }}
                          className="absolute top-1 right-1 z-10 w-5 h-5 rounded-full bg-red-600 text-white text-[11px] leading-none font-bold flex items-center justify-center shadow hover:bg-red-700 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                      <div className="w-full aspect-square rounded-md overflow-hidden bg-slate-100 mb-1.5 relative">
                        {fastThumb ? (
                          <img
                            src={fastThumb}
                            alt={p.name}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">
                            No img
                          </div>
                        )}
                        {assignedImg && (
                          <span className="absolute bottom-1 left-1 bg-emerald-700/95 text-white text-[8.5px] font-bold px-1.5 py-0.5 rounded">
                            Assigned
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] font-semibold text-slate-800 line-clamp-2 leading-tight">
                        {p.name}
                      </p>
                      <span className="text-[9px] text-slate-400 block mt-0.5">
                        {p.images.length} photos
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Dedicated Independent Scrollable Gallery Picker */}
          {activeProduct && (
            <div className="w-full lg:w-[400px] xl:w-[430px] shrink-0 border-t lg:border-t-0 lg:border-l border-rose-200 bg-rose-50/40 flex flex-col max-h-[45vh] lg:max-h-none min-h-0">
              <div className="px-3.5 py-2.5 border-b border-rose-100 bg-white/80 flex items-start justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <span className="text-[9.5px] uppercase tracking-wider font-bold text-rose-800 block">
                    Pick Photo for {colorName}
                  </span>
                  <h4 className="text-xs font-bold text-slate-900 leading-snug truncate">
                    {activeProduct.name}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveProductId(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-100"
                >
                  ✕
                </button>
              </div>

              {localMap?.[activeProduct.id]?.[normalizedCode] && (
                <div className="px-3.5 py-2 border-b border-rose-100 shrink-0">
                  <button
                    type="button"
                    onClick={() => removeAssignment(activeProduct.id)}
                    className="w-full text-[10.5px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1 hover:bg-red-100 cursor-pointer"
                  >
                    Remove this rug from &ldquo;{colorName}&rdquo;
                  </button>
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto p-3">
                <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-3 gap-2 auto-rows-max">
                  {activeProduct.images.map((fullUrl, idx) => {
                    const fastUrl = getFastThumbUrl(fullUrl);
                    const isCurrent = localMap?.[activeProduct.id]?.[normalizedCode] === fullUrl;
                    return (
                      <button
                        type="button"
                        key={`${activeProduct.id}-${idx}`}
                        onClick={() => assignImage(activeProduct.id, fullUrl)}
                        className={`relative block w-full aspect-square rounded-lg overflow-hidden border-2 bg-slate-100 transition-colors cursor-pointer ${
                          isCurrent
                            ? "border-emerald-600 ring-2 ring-emerald-200"
                            : "border-transparent hover:border-rose-400"
                        }`}
                      >
                        <img
                          src={fastUrl}
                          alt={`${activeProduct.name} photo ${idx + 1}`}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1 left-1 bg-black/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded leading-none">
                          #{idx + 1}
                        </span>
                        {isCurrent && (
                          <span className="absolute inset-x-0 bottom-0 bg-emerald-700/95 text-white text-[9px] font-bold py-0.5 text-center leading-none">
                            ✓ Selected
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Compact Footer */}
        <div className="px-4 py-2.5 border-t border-rose-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] min-h-[16px]">
            {statusMsg && (
              <span
                className={
                  statusMsg.type === "success"
                    ? "text-emerald-700 font-semibold"
                    : "text-red-600 font-semibold"
                }
              >
                {statusMsg.text}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-full border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-1.5 rounded-full bg-rose-900 text-white text-[11px] font-bold uppercase tracking-wider hover:bg-rose-800 disabled:opacity-50 cursor-pointer shadow-sm"
            >
              {saving ? "Saving..." : `Save Color Images (${assignedIds.size})`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.documentElement
  );
}
