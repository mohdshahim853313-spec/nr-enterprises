"use client";

import React, { useMemo, useState, useEffect } from "react";

export interface ReceiptOrderItem {
  name?: string;
  title?: string;
  size?: string;
  color?: string;
  quantity?: number;
  price?: number | string;
  display_price?: string;
  image?: string;
}

export interface ReceiptOrder {
  id: string;
  created_at?: string;
  paid_at?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  shipping_address?: {
    address?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  } | null;
  shipping_destination?: string;
  shipping_method?: string;
  subtotal?: number;
  display_subtotal?: string;
  shipping_fee?: number;
  display_shipping_fee?: string;
  payment_method?: string;
  payment_status?: string;
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  total?: number;
  display_total?: string;
  currency?: string;
  items?: ReceiptOrderItem[];
}

interface SignedOrderReceiptProps {
  order: ReceiptOrder;
  isOpen: boolean;
  onClose: () => void;
  formattedTotal?: string;
}

function generateVerificationCode(order: ReceiptOrder): string {
  const seed = `${order.id || "NR"}|${order.razorpay_payment_id || ""}|${order.total || order.display_total || ""}|${order.customer_email || ""}|NR ENTERPRISES`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i << 3);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).toUpperCase().padStart(8, "0");
  return `NR-${part1.slice(0, 4)}-${part2.slice(0, 4)}-${part1.slice(4, 8)}`;
}

export default function SignedOrderReceipt({
  order,
  isOpen,
  onClose,
  formattedTotal,
}: SignedOrderReceiptProps) {
  const verificationCode = useMemo(() => generateVerificationCode(order), [order]);
  const [isGenerating, setIsGenerating] = useState(true);
  const [logoSrc, setLogoSrc] = useState<string>("/logo.png");
  const [qrSrc, setQrSrc] = useState<string>("");

  const trackUrl = useMemo(() => {
    const id = order?.id || "NR-ORDER";
    const contact = order?.customer_email || order?.customer_phone || "";
    return `https://nrenterprisesart.com/track-order?orderId=${encodeURIComponent(id)}${
      contact ? `&email=${encodeURIComponent(contact)}` : ""
    }`;
  }, [order?.id, order?.customer_email, order?.customer_phone]);

  const rawQrUrl = useMemo(
    () =>
      `https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=4&color=2B2520&bgcolor=FAF7F2&data=${encodeURIComponent(
        trackUrl
      )}`,
    [trackUrl]
  );

  useEffect(() => {
    if (!isOpen || !order) return;
    let cancelled = false;
    setIsGenerating(true);

    const toDataUri = async (url: string): Promise<string> => {
      const res = await fetch(url);
      if (!res.ok) throw new Error("Image fetch failed");
      const blob = await res.blob();
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || url));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    };

    const prepareAssets = async () => {
      try {
        const [logoData, qrData] = await Promise.all([
          toDataUri("/logo.png").catch(() => "/logo.png"),
          toDataUri(rawQrUrl).catch(() => rawQrUrl),
        ]);
        if (!cancelled) {
          setLogoSrc(logoData);
          setQrSrc(qrData);
        }
      } finally {
        if (!cancelled) {
          setTimeout(() => {
            if (!cancelled) setIsGenerating(false);
          }, 350);
        }
      }
    };

    prepareAssets();

    // Safety fallback so UI never stays stuck
    const fallbackTimer = setTimeout(() => {
      if (!cancelled) {
        setQrSrc((prev) => prev || rawQrUrl);
        setIsGenerating(false);
      }
    }, 4500);

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
    };
  }, [isOpen, order, rawQrUrl]);

  const cleanCustomerName = useMemo(() => {
    const raw = String(order?.customer_name || "").trim();
    if (!raw) return "Valued Patron";
    const parts = raw.split(/\s+/);
    if (parts.length >= 2 && parts.length % 2 === 0) {
      const half = parts.length / 2;
      const firstHalf = parts.slice(0, half).join(" ").toLowerCase();
      const secondHalf = parts.slice(half).join(" ").toLowerCase();
      if (firstHalf === secondHalf) return parts.slice(0, half).join(" ");
    }
    return raw;
  }, [order?.customer_name]);

  if (!isOpen || !order) return null;

  const isPaid =
    order.payment_status?.toLowerCase() === "paid" ||
    Boolean(order.razorpay_payment_id);

  const issueDate = new Date(order.paid_at || order.created_at || Date.now()).toLocaleString(
    "en-IN",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }
  );

  const cleanReceiptSuffix = String(order.id || "ORDER")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-8)
    .toUpperCase();

  const totalDisplay =
    formattedTotal ||
    order.display_total ||
    (typeof order.total === "number" && order.total > 0 ? `₹${order.total.toLocaleString("en-IN")}` : "Paid");

  const handlePrintPdf = () => {
    if (typeof window === "undefined") return;
    const receiptEl = document.getElementById("nrenterprises-signed-receipt");
    if (!receiptEl) return;

    const printFrame = document.createElement("iframe");
    printFrame.style.position = "fixed";
    printFrame.style.right = "0";
    printFrame.style.bottom = "0";
    printFrame.style.width = "0";
    printFrame.style.height = "0";
    printFrame.style.border = "0";
    document.body.appendChild(printFrame);

    const frameDoc = printFrame.contentWindow?.document;
    if (!frameDoc) {
      document.body.removeChild(printFrame);
      window.print();
      return;
    }

    const styles = Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]')
    )
      .map((el) => el.outerHTML)
      .join("\n");

    frameDoc.open();
    frameDoc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>NR Enterprises Receipt - NR-${cleanReceiptSuffix}</title>
  ${styles}
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #nrenterprises-signed-receipt {
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      box-shadow: none !important;
    }
  </style>
</head>
<body>
  ${receiptEl.outerHTML}
</body>
</html>`);
    frameDoc.close();

    const triggerPrint = async () => {
      try {
        const imgs = Array.from(frameDoc.images || []);
        await Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.onload = resolve;
                  img.onerror = resolve;
                })
          )
        );
        if ((frameDoc as any).fonts?.ready) {
          await (frameDoc as any).fonts.ready;
        }
        printFrame.contentWindow?.focus();
        printFrame.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (printFrame.parentNode) {
            printFrame.parentNode.removeChild(printFrame);
          }
        }, 1200);
      }
    };

    setTimeout(triggerPrint, 150);
  };

  return (
    <>

      <div
        className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-xs flex items-start justify-center overflow-y-auto p-1.5 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label="Official NR Enterprises Signed Receipt"
      >
        <div className="fixed inset-0 no-print-receipt" onClick={onClose} aria-hidden="true" />

        <div className="relative z-10 w-full max-w-3xl bg-white rounded-xl sm:rounded-2xl shadow-2xl border border-[#DFD8CC] overflow-hidden my-1.5 sm:my-4">
          {/* Top Action Bar (Hidden in PDF Print) */}
          <div className="no-print-receipt flex flex-wrap items-center justify-between gap-2.5 bg-[#1F1A17] text-white px-3.5 sm:px-5 py-3 border-b border-[#352D26]">
            <div className="flex items-center gap-2.5">
              {isGenerating ? (
                <span className="w-5 h-5 border-2 border-[#C19A6B] border-t-transparent rounded-full animate-spin" />
              ) : (
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">
                  ✓
                </span>
              )}
              <span className="text-xs font-heading font-bold uppercase tracking-wider">
                {isGenerating
                  ? "Generating Receipt & Verification QR..."
                  : "Official Signed Receipt • Ready for PDF"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrintPdf}
                disabled={isGenerating}
                className={`px-4 py-2 rounded-full text-white text-xs font-heading font-bold uppercase tracking-wider transition-colors shadow-xs flex items-center gap-2 ${
                  isGenerating
                    ? "bg-[#5C534A] cursor-not-allowed opacity-75"
                    : "bg-[#C19A6B] hover:bg-[#a88255] cursor-pointer"
                }`}
              >
                {isGenerating ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Generating Receipt...</span>
                  </>
                ) : (
                  <span>Download / Save as PDF</span>
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Close Receipt"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Loading Overlay while Logo & QR are embedded */}
          {isGenerating && (
            <div className="no-print-receipt px-6 py-12 bg-[#FAF7F2] border-b border-[#E6DFD3] flex flex-col items-center justify-center text-center">
              <div className="w-10 h-10 border-2 border-[#C19A6B] border-t-transparent rounded-full animate-spin mb-3" />
              <p className="font-heading text-xs font-bold uppercase tracking-widest text-[#2B2520]">
                Generating Signed PDF Receipt...
              </p>
              <p className="text-[11px] text-[#7A7065] mt-1">
                Embedding NR Enterprises Atelier seal, logo &amp; verification QR code
              </p>
            </div>
          )}

          {/* Printable Luxury A4 Receipt Body */}
          <div
            id="nrenterprises-signed-receipt"
            className={`bg-white text-[#2B2520] font-sans ${isGenerating ? "hidden" : "block"}`}
          >
            {/* Top Champagne Gold Accent Strip */}
            <div className="h-2 w-full bg-gradient-to-r from-[#2B2520] via-[#C19A6B] to-[#2B2520]" />

            <div className="p-3 sm:p-9">
              {/* Header Band */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-5 bg-[#FAF7F2] border border-[#E6DFD3] rounded-xl sm:rounded-2xl p-3.5 sm:p-6 mb-4 sm:mb-6">
                <div className="flex items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoSrc}
                    alt="NR Enterprises Atelier"
                    className="w-14 h-14 object-contain rounded-xl border border-[#DFD8CC] bg-white p-1 shadow-xs"
                  />
                  <div>
                    <p className="text-[9.5px] font-heading font-bold uppercase tracking-[0.25em] text-[#C19A6B]">
                      Certificate of Order &amp; Payment
                    </p>
                    <h2 className="font-serif text-2xl sm:text-[26px] font-bold tracking-wide text-[#2B2520] leading-tight">
                      NR Enterprises Atelier
                    </h2>
                    <p className="text-[11px] text-[#7A7065] mt-0.5">
                      Carpet City, Bhadohi, India • nrenterprisesart.com • +91 9151452441
                    </p>
                  </div>
                </div>

                <div className="sm:text-right space-y-1">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-[10px] font-heading font-bold uppercase tracking-widest text-white shadow-xs ${
                      isPaid ? "bg-[#166534]" : "bg-[#B45309]"
                    }`}
                  >
                    <span>{isPaid ? "✓" : "⏳"}</span>
                    <span>{isPaid ? "PAID & VERIFIED" : "PAYMENT PENDING VERIFICATION"}</span>
                  </span>
                  <p className="text-xs text-[#7A7065] pt-1">
                    Receipt:{" "}
                    <strong className="font-mono text-[#2B2520]">NR-{cleanReceiptSuffix}</strong>
                  </p>
                  <p className="text-[11px] text-[#7A7065]">
                    Issued: <strong className="text-[#2B2520]">{issueDate}</strong>
                  </p>
                </div>
              </div>

              {/* Customer & Transaction Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-4 sm:mb-6 text-xs">
                <div className="rounded-xl border border-[#EAEAEB] bg-[#FCFBFA] p-3 sm:p-4">
                  <p className="text-[10px] font-heading font-bold uppercase tracking-widest text-[#C19A6B] mb-1.5 sm:mb-2">
                    Billed &amp; Shipped To
                  </p>
                  <p className="font-bold text-sm text-[#2B2520]">
                    {cleanCustomerName}
                  </p>
                  {order.customer_email && (
                    <p className="text-[#5C534A] mt-0.5">{order.customer_email}</p>
                  )}
                  {order.customer_phone && (
                    <p className="text-[#5C534A]">{order.customer_phone}</p>
                  )}
                  {order.shipping_address ? (
                    <p className="text-[#5C534A] mt-1.5 leading-relaxed">
                      {[
                        order.shipping_address.address,
                        order.shipping_address.city,
                        order.shipping_address.state,
                        order.shipping_address.postalCode,
                        order.shipping_address.country,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  ) : order.shipping_destination ? (
                    <p className="text-[#5C534A] mt-1.5">{order.shipping_destination}</p>
                  ) : null}
                </div>

                <div className="rounded-xl border border-[#EAEAEB] bg-[#FCFBFA] p-3 sm:p-4 space-y-1.5">
                  <p className="text-[10px] font-heading font-bold uppercase tracking-widest text-[#C19A6B] mb-2">
                    Transaction &amp; Delivery Details
                  </p>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#7A7065]">Order Reference</span>
                    <strong className="font-mono text-[#2B2520]">#{order.id}</strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#7A7065]">Payment Method</span>
                    <strong className="text-[#2B2520]">
                      {order.payment_method || "Razorpay Prepaid"}
                    </strong>
                  </div>
                  {order.razorpay_payment_id && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#7A7065]">Payment ID</span>
                      <strong className="font-mono text-[#166534]">
                        {order.razorpay_payment_id}
                      </strong>
                    </div>
                  )}
                  {order.razorpay_order_id && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#7A7065]">Gateway Order</span>
                      <strong className="font-mono text-[#2B2520]">
                        {order.razorpay_order_id}
                      </strong>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-[#7A7065]">Shipping</span>
                    <strong className="text-[#2B2520]">
                      {order.shipping_method || "Free Insured Delivery"}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Itemized Table */}
              <div className="rounded-xl border border-[#EAEAEB] overflow-hidden mb-4 sm:mb-6">
                <table className="w-full text-left border-collapse text-[11px] sm:text-xs">
                  <thead>
                    <tr className="bg-[#2B2520] text-[#FAF8F5] text-[9.5px] sm:text-[10px] uppercase tracking-wider">
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-4">Handcrafted Rug</th>
                      <th className="py-2.5 sm:py-3 px-2 sm:px-3">Size &amp; Color</th>
                      <th className="py-2.5 sm:py-3 px-2 sm:px-3 text-center">Qty</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAEAEB] bg-white">
                    {(Array.isArray(order.items) && order.items.length > 0
                      ? order.items
                      : [{ name: "Handcrafted NR Enterprises Carpet", quantity: 1 }]
                    ).map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 sm:py-3.5 px-2.5 sm:px-4 font-semibold text-[#2B2520]">
                          {item.name || item.title || "Handcrafted Rug"}
                        </td>
                        <td className="py-2.5 sm:py-3.5 px-2 sm:px-3 text-[#7A7065]">
                          {[item.size, item.color].filter(Boolean).join(" • ") || "Standard"}
                        </td>
                        <td className="py-2.5 sm:py-3.5 px-2 sm:px-3 text-center font-medium">
                          {item.quantity || 1}
                        </td>
                        <td className="py-2.5 sm:py-3.5 px-2.5 sm:px-4 text-right font-bold text-[#2B2520] whitespace-nowrap">
                          {item.display_price ||
                            (item.price
                              ? `₹${Number(item.price).toLocaleString("en-IN")}`
                              : "Included")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Summary Footer Strip */}
                {(() => {
                  const totalNum = Number(String(order.total || "0").replace(/[^0-9.]/g, "")) || 0;
                  const subNum = Number(String(order.subtotal || "0").replace(/[^0-9.]/g, "")) || 0;
                  const shipNum =
                    typeof order.shipping_fee === "number"
                      ? order.shipping_fee
                      : Number(String(order.shipping_fee || "0").replace(/[^0-9.]/g, "")) ||
                        (totalNum > subNum && subNum > 0 ? totalNum - subNum : 0);
                  const shipLabel =
                    order.display_shipping_fee ||
                    (shipNum > 0 ? `₹${shipNum.toLocaleString("en-IN")}` : "FREE");
                  const subLabel =
                    order.display_subtotal ||
                    (subNum > 0 ? `₹${subNum.toLocaleString("en-IN")}` : "");
                  return (
                    <div className="bg-[#FAF7F2] border-t border-[#E6DFD3] px-3 sm:px-4 py-3.5 space-y-1.5 text-xs">
                      {subLabel && (
                        <div className="flex items-center justify-between text-[#7A7065]">
                          <span>Subtotal</span>
                          <span className="font-semibold text-[#2B2520]">{subLabel}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-[#7A7065]">
                          Delivery ({order.shipping_method || "Insured Delivery"})
                        </span>
                        <span
                          className={`font-bold ${
                            shipNum > 0 ? "text-[#2B2520]" : "text-[#166534]"
                          }`}
                        >
                          {shipLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-[#DFD8CC]">
                        <span className="uppercase tracking-wider text-[10px] font-bold text-[#7A7065]">
                          {isPaid ? "Total Paid" : "Order Total"}
                        </span>
                        <span className="text-lg font-heading font-extrabold text-[#2B2520]">
                          {totalDisplay}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Official Digital Signature + QR Verification Seal */}
              <div className="rounded-xl sm:rounded-2xl border-2 border-dashed border-[#C19A6B]/50 bg-[#FAF7F2] p-3.5 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-5">
                <div className="flex items-center gap-4">
                  {/* Scannable QR Code for Instant Online Verification */}
                  <div className="w-20 h-20 rounded-xl border border-[#DFD8CC] bg-white p-1 shrink-0 shadow-2xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrSrc || rawQrUrl}
                      alt="Verify Receipt QR"
                      className="w-full h-full object-contain"
                    />
                  </div>

                  <div className="space-y-1 text-[11px] text-[#5C534A]">
                    <p className="font-heading font-bold uppercase tracking-wider text-[#2B2520] text-[10px]">
                      NR Enterprises Digital Verification Proof
                    </p>
                    <p>
                      Proof ID:{" "}
                      <code className="font-mono font-bold text-[#2B2520] bg-white px-2 py-0.5 rounded border border-[#DFD8CC]">
                        {verificationCode}
                      </code>
                    </p>
                    <p className="text-[10px] text-[#7A7065] leading-snug max-w-xs">
                      Scan QR or visit <strong>nrenterprisesart.com/track-order</strong> to verify this receipt &amp; live parcel status.
                    </p>
                  </div>
                </div>

                {/* Official Seal + Authorized Signature */}
                <div className="flex items-center gap-4 shrink-0">
                  <div
                    className={`w-20 h-20 rounded-full border-2 flex flex-col items-center justify-center text-center p-1.5 shadow-xs -rotate-6 ${
                      isPaid
                        ? "border-[#166534] bg-[#ECFDF5] text-[#166534]"
                        : "border-[#B45309] bg-[#FEF3C7] text-[#B45309]"
                    }`}
                  >
                    <span className="text-[6.5px] font-heading font-extrabold uppercase tracking-widest leading-tight">
                      {isPaid ? "DIGITALLY SIGNED" : "PENDING"}
                    </span>
                    <span className="text-[9.5px] font-heading font-extrabold my-0.5">
                      NR ENTERPRISES
                    </span>
                    <span className="text-[6.5px] font-bold uppercase tracking-wider leading-tight">
                      {isPaid ? "VERIFIED ✓" : "UNVERIFIED"}
                    </span>
                  </div>

                  <div className="text-right">
                    <p className="font-serif italic text-2xl text-[#2B2520] leading-none border-b border-[#C19A6B] pb-1 px-2">
                      NR Enterprises Atelier
                    </p>
                    <p className="text-[9px] font-heading font-bold uppercase tracking-widest text-[#8C7A63] mt-1.5">
                      Authorized Digital Signatory
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
