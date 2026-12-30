"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";

interface ColorVariantRow {
  color: string;
  hex?: string;
  image: string;
}

interface ProductItem {
  id: string;
  name: string;
  category?: string;
  images: string[];
  show_etsy?: boolean;
}

interface ProductColorLinkerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function getFastThumbUrl(url: string): string {
  if (!url) return "";
  if (url.includes("etsystatic.com") && url.includes("il_fullxfull")) {
    return url.replace("il_fullxfull", "il_340x270");
  }
  return url;
}

export default function ProductColorLinkerModal({
  isOpen,
  onClose,
}: ProductColorLinkerModalProps) {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [registry, setRegistry] = useState<Record<string, ColorVariantRow[]>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "incomplete" | "tufted">("tufted");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [activeColorIdx, setActiveColorIdx] = useState<number>(0);
  const [newColorName, setNewColorName] = useState("");
  const [previewImage, setPreviewImage] = useState<{ url: string; label: string } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!previewImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewImage(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewImage]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setStatusMsg(null);

    Promise.all([
      supabase
        .from("products")
        .select("id, name, category, images, show_etsy")
        .eq("show_etsy", true)
        .order("created_at", { ascending: false }),
      supabase
        .from("site_content")
        .select("data")
        .eq("id", "product_color_variants")
        .maybeSingle(),
    ]).then(([prodRes, cvRes]) => {
      if (cancelled) return;
      const list: ProductItem[] = (prodRes.data || []).map((p: any) => ({
        id: p.id,
        name: p.name || "Untitled Rug",
        category: p.category || "",
        images: Array.isArray(p.images) ? p.images.filter(Boolean) : [],
        show_etsy: Boolean(p.show_etsy),
      }));
      const reg = (cvRes.data?.data && typeof cvRes.data.data === "object"
        ? cvRes.data.data
        : {}) as Record<string, ColorVariantRow[]>;

      setProducts(list);
      setRegistry(reg);
      if (list.length > 0) {
        const zen = list.find((p) => p.name.toLowerCase().includes("concentric zen ripple"));
        setSelectedProductId(zen ? zen.id : list[0].id);
      }
      setActiveColorIdx(0);
      setLoading(false);
    });

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    return products.filter((p) => {
      if (filterMode === "tufted" && !String(p.category || "").toLowerCase().includes("tuft")) {
        return false;
      }
      if (filterMode === "incomplete") {
        const list = registry[p.id] || [];
        if (list.length === 0) return true;
        return list.some((c) => !c.image);
      }
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    }).filter((p) => (!q ? true : p.name.toLowerCase().includes(q)));
  }, [products, filterMode, search, registry]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const currentColors: ColorVariantRow[] = useMemo(() => {
    if (!selectedProduct) return [];
    return Array.isArray(registry[selectedProduct.id]) ? registry[selectedProduct.id] : [];
  }, [registry, selectedProduct]);

  const linkedCount = currentColors.filter((c) => Boolean(c.image)).length;

  const handleSelectProduct = (id: string) => {
    setSelectedProductId(id);
    const list = registry[id] || [];
    const firstEmpty = list.findIndex((c) => !c.image);
    setActiveColorIdx(firstEmpty >= 0 ? firstEmpty : 0);
    setStatusMsg(null);
  };

  const handlePickPhoto = (fullUrl: string) => {
    if (!selectedProduct || currentColors.length === 0) return;
    const idx = Math.min(activeColorIdx, currentColors.length - 1);
    const updated = currentColors.map((c, i) => (i === idx ? { ...c, image: fullUrl } : c));
    setRegistry((prev) => ({ ...prev, [selectedProduct.id]: updated }));
    setStatusMsg(null);

    // Auto-advance to the next unlinked color for super-fast 1-click workflow!
    const nextEmpty = updated.findIndex((c, i) => i > idx && !c.image);
    if (nextEmpty >= 0) {
      setActiveColorIdx(nextEmpty);
    } else if (idx + 1 < updated.length) {
      setActiveColorIdx(idx + 1);
    }
  };

  const handleClearColorImage = (idx: number) => {
    if (!selectedProduct) return;
    const updated = currentColors.map((c, i) => (i === idx ? { ...c, image: "" } : c));
    setRegistry((prev) => ({ ...prev, [selectedProduct.id]: updated }));
    setActiveColorIdx(idx);
    setStatusMsg(null);
  };

  const handleRemoveColor = (idx: number) => {
    if (!selectedProduct) return;
    const updated = currentColors.filter((_, i) => i !== idx);
    setRegistry((prev) => ({ ...prev, [selectedProduct.id]: updated }));
    setActiveColorIdx(Math.max(0, Math.min(activeColorIdx, updated.length - 1)));
    setStatusMsg(null);
  };

  const handleAddColor = () => {
    const trimmed = newColorName.trim();
    if (!selectedProduct || !trimmed) return;
    const updated = [...currentColors, { color: trimmed, hex: "#C19A6B", image: "" }];
    setRegistry((prev) => ({ ...prev, [selectedProduct.id]: updated }));
    setActiveColorIdx(updated.length - 1);
    setNewColorName("");
    setStatusMsg(null);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const { error } = await supabase.from("site_content").upsert({
        id: "product_color_variants",
        data: registry,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      setStatusMsg({
        type: "success",
        text: selectedProduct
          ? `Saved! "${selectedProduct.name}" (${linkedCount}/${currentColors.length} colors linked).`
          : "All color links saved to Supabase!",
      });
    } catch (err: any) {
      setStatusMsg({
        type: "error",
        text: err?.message || "Failed to save color links.",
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
        padding: "20px",
        backgroundColor: "rgba(0,0,0,0.68)",
      }}
      className="backdrop-blur-xs"
    >
      <div
        style={{ width: "min(1240px, 94vw)", height: "min(680px, 86vh)" }}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#2B2520] via-[#3A332C] to-[#52392A] text-white px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 leading-tight">
            <span className="text-[9.5px] uppercase tracking-[0.2em] text-[#E5C158] font-bold block">
              Exact Etsy Color-to-Photo Linker (1-Click Auto-Advance)
            </span>
            <h3 className="text-base font-serif truncate">
              {selectedProduct ? selectedProduct.name : "Select a Rug"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white text-lg px-2 py-0.5 rounded-full hover:bg-white/10 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* 3-Column Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Column 1: Product List */}
          <div className="w-[225px] shrink-0 border-r border-slate-200 bg-slate-50/70 flex flex-col min-h-0">
            <div className="p-2.5 border-b border-slate-200 space-y-2 shrink-0">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rug..."
                className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1 text-[11px] outline-none focus:border-[#C19A6B]"
              />
              <div className="flex gap-1">
                {(["tufted", "incomplete", "all"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFilterMode(mode)}
                    className={`flex-1 py-1 rounded text-[9.5px] font-bold uppercase cursor-pointer ${
                      filterMode === mode
                        ? "bg-[#2B2520] text-white"
                        : "bg-white text-slate-600 border border-slate-200"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200/70">
              {loading ? (
                <div className="p-4 text-[11px] text-slate-500">Loading...</div>
              ) : (
                filteredProducts.map((p) => {
                  const list = registry[p.id] || [];
                  const done = list.filter((c) => Boolean(c.image)).length;
                  const active = p.id === selectedProductId;
                  const allDone = list.length > 0 && done === list.length;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectProduct(p.id)}
                      className={`w-full text-left px-2.5 py-2 flex items-center gap-2 transition-colors cursor-pointer ${
                        active ? "bg-[#F5EFE6] border-l-4 border-[#C19A6B]" : "hover:bg-white"
                      }`}
                    >
                      <img
                        src={getFastThumbUrl(p.images[0] || "")}
                        alt=""
                        loading="lazy"
                        title="Double-click to preview full image"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (p.images[0]) setPreviewImage({ url: p.images[0], label: p.name });
                        }}
                        className="w-9 h-9 rounded object-cover shrink-0 bg-slate-200 cursor-zoom-in"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-slate-800 truncate leading-tight">
                          {p.name}
                        </p>
                        <span
                          className={`text-[9.5px] font-mono font-bold ${
                            allDone ? "text-emerald-700" : done > 0 ? "text-amber-700" : "text-slate-400"
                          }`}
                        >
                          {done}/{list.length} linked
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Column 2: Color Names List */}
          <div className="w-[280px] shrink-0 border-r border-slate-200 bg-white flex flex-col min-h-0">
            <div className="px-3 py-2 border-b border-slate-200 bg-amber-50/60 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
                  1. Pick Color ({linkedCount}/{currentColors.length})
                </span>
              </div>
              <p className="text-[9.5px] text-slate-500 mt-0.5">
                Click a color → then click its exact photo on right.
              </p>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
              {currentColors.length === 0 ? (
                <div className="text-[11px] text-slate-400 text-center py-6 px-2">
                  No color names yet. Add one below!
                </div>
              ) : (
                currentColors.map((cv, idx) => {
                  const isActive = idx === activeColorIdx;
                  return (
                    <div
                      key={`${selectedProduct?.id || "p"}-${idx}`}
                      onClick={() => setActiveColorIdx(idx)}
                      className={`flex items-center gap-2 p-1.5 rounded-lg border cursor-pointer transition-colors ${
                        isActive
                          ? "border-[#C19A6B] bg-[#FAF6F0] ring-2 ring-[#C19A6B]/30"
                          : cv.image
                          ? "border-emerald-200 bg-emerald-50/30 hover:border-emerald-400"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                        {cv.image ? (
                          <img
                            src={getFastThumbUrl(cv.image)}
                            alt={cv.color}
                            title="Double-click to preview full image"
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setPreviewImage({ url: cv.image, label: `${selectedProduct?.name || ""} — ${cv.color}` });
                            }}
                            className="w-full h-full object-cover cursor-zoom-in"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400 font-bold">#{idx + 1}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <input
                          type="text"
                          value={cv.color}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveColorIdx(idx);
                          }}
                          onChange={(e) => {
                            if (!selectedProduct) return;
                            const val = e.target.value;
                            const updated = currentColors.map((c, i) =>
                              i === idx ? { ...c, color: val } : c
                            );
                            setRegistry((prev) => ({
                              ...prev,
                              [selectedProduct.id]: updated,
                            }));
                            setStatusMsg(null);
                          }}
                          className="w-full bg-transparent text-[11.5px] font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#C19A6B] rounded px-1 -mx-1 leading-tight"
                        />
                        <span
                          className={`text-[9px] font-semibold block mt-0.5 ${
                            cv.image ? "text-emerald-700" : "text-amber-700"
                          }`}
                        >
                          {cv.image ? "✓ Linked" : "Click photo →"}
                        </span>
                      </div>
                      {cv.image && (
                        <button
                          type="button"
                          title="Unlink photo"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClearColorImage(idx);
                          }}
                          className="text-[10px] text-slate-400 hover:text-amber-700 px-1 cursor-pointer"
                        >
                          ↺
                        </button>
                      )}
                      <button
                        type="button"
                        title="Delete color name"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveColor(idx);
                        }}
                        className="text-[11px] text-slate-400 hover:text-red-600 px-1 cursor-pointer font-bold"
                      >
                        ×
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            <div className="p-2 border-t border-slate-200 flex gap-1.5 shrink-0 bg-slate-50">
              <input
                type="text"
                value={newColorName}
                onChange={(e) => setNewColorName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddColor()}
                placeholder="Add color..."
                className="flex-1 min-w-0 bg-white border border-slate-300 rounded px-2 py-1 text-[11px] outline-none focus:border-[#C19A6B]"
              />
              <button
                type="button"
                onClick={handleAddColor}
                className="px-2.5 py-1 rounded bg-[#2B2520] text-white text-[10.5px] font-bold cursor-pointer hover:bg-[#C19A6B]"
              >
                +
              </button>
            </div>
          </div>

          {/* Column 3: Fast Gallery Picker */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-slate-100/60">
            <div className="px-3.5 py-2 border-b border-slate-200 bg-white shrink-0 flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 truncate">
                2. Click Photo For:{" "}
                <span className="text-[#9E6E38]">
                  {currentColors[activeColorIdx]?.color || "—"}
                </span>
              </span>
              <span className="text-[10px] text-slate-400 shrink-0">
                {selectedProduct?.images.length || 0} photos
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3">
              {selectedProduct ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2 auto-rows-max">
                  {selectedProduct.images.map((fullUrl, idx) => {
                    const fastUrl = getFastThumbUrl(fullUrl);
                    const linkedColorObj = currentColors.find((c) => c.image === fullUrl);
                    const isForActive =
                      currentColors[activeColorIdx]?.image === fullUrl;
                    return (
                      <button
                        key={`${selectedProduct.id}-g-${idx}`}
                        type="button"
                        onClick={() => handlePickPhoto(fullUrl)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setPreviewImage({ url: fullUrl, label: `${selectedProduct.name} — Photo #${idx + 1}` });
                        }}
                        title="Click to link • Double-click to zoom"
                        className={`relative block w-full aspect-square rounded-lg overflow-hidden border-2 bg-white cursor-pointer transition-all ${
                          isForActive
                            ? "border-[#C19A6B] ring-2 ring-[#C19A6B]/40"
                            : linkedColorObj
                            ? "border-emerald-500"
                            : "border-transparent hover:border-[#2B2520]"
                        }`}
                      >
                        <img
                          src={fastUrl}
                          alt={`Photo ${idx + 1}`}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1 left-1 bg-black/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded leading-none">
                          #{idx + 1}
                        </span>
                        {linkedColorObj && (
                          <span className="absolute inset-x-0 bottom-0 bg-emerald-800/90 text-white text-[8.5px] font-bold py-0.5 px-1 truncate text-center">
                            {linkedColorObj.color}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-12 text-xs text-slate-500">
                  Select a product on the left.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] truncate">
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
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-full border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              className="px-5 py-1.5 rounded-full bg-[#2B2520] text-white text-[11px] font-bold uppercase tracking-wider hover:bg-[#C19A6B] disabled:opacity-50 cursor-pointer shadow-sm"
            >
              {saving ? "Saving..." : "Save All Color Links"}
            </button>
          </div>
        </div>
      </div>
      {/* Full-Size Double-Click Image Lightbox */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100001,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            backgroundColor: "rgba(0,0,0,0.88)",
          }}
        >
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            className="fixed top-4 right-5 w-10 h-10 rounded-full bg-white/95 text-slate-900 text-lg font-bold flex items-center justify-center shadow-lg hover:bg-[#C19A6B] hover:text-white cursor-pointer"
          >
            ✕
          </button>
          <img
            src={previewImage.url}
            alt={previewImage.label}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "88vw", maxHeight: "82vh" }}
            className="object-contain rounded-xl shadow-2xl bg-white"
          />
          <p className="mt-3 text-xs font-semibold text-white/90 text-center max-w-2xl truncate">
            {previewImage.label} • <span className="text-white/60">Click anywhere or press ESC to close</span>
          </p>
        </div>
      )}
    </div>,
    document.documentElement
  );
}
