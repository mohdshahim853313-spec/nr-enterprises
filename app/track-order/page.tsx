"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import SignedOrderReceipt from "@/app/components/SignedOrderReceipt";

interface TrackedOrder {
  id: string;
  created_at: string;
  paid_at?: string;
  order_status: string;
  payment_status?: string;
  payment_method?: string;
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  courier_name: string;
  tracking_number: string;
  tracking_url: string;
  estimated_delivery: string;
  tracking_updated_at: string;
  shipping_method: string;
  subtotal?: number;
  display_subtotal?: string;
  shipping_fee?: number;
  display_shipping_fee?: string;
  total?: number;
  display_total: string;
  customer_name: string;
  customer_email?: string;
  customer_phone?: string;
  shipping_address?: {
    address?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  } | null;
  shipping_destination: string;
  items: Array<{
    name: string;
    size?: string;
    color?: string;
    quantity: number;
    price?: number;
    display_price?: string;
    image?: string;
  }>;
}

const TIMELINE_STEPS = [
  { key: "Order Placed", label: "Order Placed", desc: "Confirmed & queued for artisan prep" },
  { key: "Weaving at Loom", label: "Weaving at Loom", desc: "Handcrafted in Bhadohi atelier" },
  { key: "Quality Check", label: "Quality Check", desc: "Finishing, shearing & inspection" },
  { key: "Shipped", label: "Shipped", desc: "Dispatched with insured courier" },
  { key: "Delivered", label: "Delivered", desc: "Arrived at your doorstep" },
];

function getStepIndex(status: string): number {
  const s = (status || "").toLowerCase();
  if (s.includes("deliver")) return 4;
  if (s.includes("ship") || s.includes("transit") || s.includes("dispatch")) return 3;
  if (s.includes("quality") || s.includes("finish") || s.includes("pack")) return 2;
  if (s.includes("weav") || s.includes("loom") || s.includes("process")) return 1;
  return 0;
}

function TrackOrderContent() {
  const searchParams = useSearchParams();
  const [orderId, setOrderId] = useState("");
  const [contact, setContact] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrder | null>(null);
  const [copiedAwb, setCopiedAwb] = useState(false);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);

  const performLookup = async (idToFind: string, contactToVerify: string) => {
    if (!idToFind.trim() || !contactToVerify.trim()) {
      setError("Please enter both your Order ID and Email / Phone number.");
      return;
    }

    setLoading(true);
    setError("");
    setTrackedOrder(null);

    try {
      const params = new URLSearchParams({
        orderId: idToFind.trim(),
        contact: contactToVerify.trim(),
      });
      const res = await fetch(`/api/orders/track?${params.toString()}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Could not find this order.");
      }

      setTrackedOrder(data.order);
    } catch (err: any) {
      setError(err.message || "Unable to fetch tracking details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const qId = searchParams.get("orderId");
    const qEmail = searchParams.get("email") || searchParams.get("contact");
    if (qId) setOrderId(qId);
    if (qEmail) setContact(qEmail);
    if (qId && qEmail) {
      performLookup(qId, qEmail);
    }
  }, [searchParams]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    performLookup(orderId, contact);
  };

  const handleCopyAwb = (awb: string) => {
    navigator.clipboard?.writeText(awb);
    setCopiedAwb(true);
    setTimeout(() => setCopiedAwb(false), 2000);
  };

  const activeStep = trackedOrder ? getStepIndex(trackedOrder.order_status) : 0;
  const isCancelled = trackedOrder?.order_status?.toLowerCase().includes("cancel");

  return (
    <div className="min-h-screen bg-[#FBF9F6] text-[#2B2520] pt-10 pb-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="text-center mb-10">
          <span className="inline-block text-[11px] font-heading font-bold uppercase tracking-[0.22em] text-[#C19A6B] mb-2">
            NR Enterprises Concierge Tracking
          </span>
          <h1 className="text-3xl sm:text-4xl font-heading font-extrabold text-[#2B2520] tracking-tight">
            Track Your Handcrafted Rug
          </h1>
          <p className="mt-2.5 text-sm text-[#7A7065] max-w-xl mx-auto">
            Enter your Order ID and the Email or Phone number used during checkout to view live loom-to-doorstep updates.
          </p>
        </div>

        {/* Lookup Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#EAEAEB] rounded-3xl p-6 sm:p-8 shadow-xs mb-8"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="track-order-id"
                className="block text-[11px] font-heading font-bold uppercase tracking-wider text-[#6B6054] mb-1.5"
              >
                Order ID
              </label>
              <input
                id="track-order-id"
                type="text"
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                placeholder="e.g. NR-2026-123456"
                className="w-full rounded-xl border border-[#DFD8CC] bg-[#FAF8F5] px-4 py-3 text-sm text-[#2B2520] placeholder-[#A89E92] focus:border-[#C19A6B] focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div>
              <label
                htmlFor="track-contact"
                className="block text-[11px] font-heading font-bold uppercase tracking-wider text-[#6B6054] mb-1.5"
              >
                Email or Phone Number
              </label>
              <input
                id="track-contact"
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="you@example.com or +91..."
                className="w-full rounded-xl border border-[#DFD8CC] bg-[#FAF8F5] px-4 py-3 text-sm text-[#2B2520] placeholder-[#A89E92] focus:border-[#C19A6B] focus:bg-white focus:outline-none"
                required
              />
            </div>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-5 w-full rounded-full bg-[#2B2520] hover:bg-[#C19A6B] text-white py-3.5 px-6 font-heading text-xs font-bold uppercase tracking-[0.18em] transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {loading ? "Checking Order Status..." : "Track My Order →"}
          </button>
        </form>

        {/* Results Card */}
        {trackedOrder && (
          <div className="bg-white border border-[#EAEAEB] rounded-3xl shadow-sm overflow-hidden">
            {/* Top Summary Banner */}
            <div className="p-6 sm:p-8 bg-[#FAF8F5] border-b border-[#EAEAEB] flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-[10px] font-heading font-bold uppercase tracking-widest text-[#8C7A63] block">
                  Order Reference
                </span>
                <h2 className="text-xl font-heading font-extrabold text-[#2B2520]">
                  #{trackedOrder.id}
                </h2>
                <p className="text-xs text-[#7A7065] mt-0.5">
                  Placed on{" "}
                  {new Date(trackedOrder.created_at).toLocaleDateString("en-US", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                  {trackedOrder.shipping_destination && ` • To ${trackedOrder.shipping_destination}`}
                </p>
              </div>

              <div className="flex flex-col items-start sm:items-end gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-heading font-bold uppercase tracking-wider ${
                    isCancelled
                      ? "bg-red-50 text-red-700 border border-red-200"
                      : "bg-[#ECFDF5] text-[#166534] border border-[#BBF7D0]"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isCancelled ? "bg-red-500" : "bg-[#166534]"
                    }`}
                  />
                  {trackedOrder.order_status}
                </span>
                {trackedOrder.estimated_delivery && (
                  <span className="text-xs font-semibold text-[#5C5247]">
                    Est. Delivery: {trackedOrder.estimated_delivery}
                  </span>
                )}
              </div>
            </div>

            {/* 5-Step Progress Timeline */}
            {!isCancelled && (
              <div className="p-6 sm:p-8 border-b border-[#EAEAEB]">
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 sm:gap-2">
                  {TIMELINE_STEPS.map((step, idx) => {
                    const isCompleted = idx <= activeStep;
                    const isCurrent = idx === activeStep;
                    return (
                      <div key={step.key} className="flex sm:flex-col items-start sm:items-center gap-3 sm:gap-2 sm:text-center relative">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all ${
                            isCompleted
                              ? "bg-[#166534] text-white shadow-xs"
                              : "bg-[#F3EFE8] text-[#9E9488] border border-[#DFD8CC]"
                          } ${isCurrent ? "ring-4 ring-[#BBF7D0]" : ""}`}
                        >
                          {isCompleted ? "✓" : idx + 1}
                        </div>
                        <div>
                          <p
                            className={`font-heading text-xs font-bold ${
                              isCompleted ? "text-[#2B2520]" : "text-[#9E9488]"
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="text-[11px] text-[#7A7065] leading-snug mt-0.5">
                            {step.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Courier & Tracking Number Box */}
            {(trackedOrder.courier_name || trackedOrder.tracking_number) && (
              <div className="p-6 sm:p-8 bg-[#FAF8F5]/60 border-b border-[#EAEAEB]">
                <h3 className="font-heading text-xs font-bold uppercase tracking-widest text-[#8C7A63] mb-3">
                  Courier &amp; Shipment Details
                </h3>
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#DFD8CC] bg-white p-4">
                  <div className="space-y-1">
                    {trackedOrder.courier_name && (
                      <p className="text-xs text-[#7A7065]">
                        Courier Partner:{" "}
                        <strong className="text-[#2B2520] font-bold">
                          {trackedOrder.courier_name}
                        </strong>
                      </p>
                    )}
                    {trackedOrder.tracking_number && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[#7A7065]">Tracking / AWB:</span>
                        <code className="rounded bg-[#FAF8F5] border border-[#EAEAEB] px-2 py-0.5 font-mono text-xs font-bold text-[#2B2520]">
                          {trackedOrder.tracking_number}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyAwb(trackedOrder.tracking_number)}
                          className="text-[11px] font-bold text-[#C19A6B] hover:text-[#2B2520] cursor-pointer"
                        >
                          {copiedAwb ? "Copied!" : "Copy"}
                        </button>
                      </div>
                    )}
                  </div>

                  {trackedOrder.tracking_url && (
                    <a
                      href={trackedOrder.tracking_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2B2520] hover:bg-[#C19A6B] text-white px-5 py-2.5 font-heading text-xs font-bold uppercase tracking-wider transition-colors"
                    >
                      <span>Track on Courier Site</span>
                      <span>↗</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Items Summary */}
            <div className="p-6 sm:p-8">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-heading text-xs font-bold uppercase tracking-widest text-[#8C7A63]">
                  Items in This Order
                </h3>
                <span className="font-heading text-sm font-extrabold text-[#2B2520]">
                  Total: {trackedOrder.display_total}
                </span>
              </div>

              <div className="divide-y divide-[#EAEAEB]">
                {trackedOrder.items.map((item, idx) => (
                  <div key={idx} className="py-3.5 first:pt-0 last:pb-0 flex items-center gap-4">
                    <div className="w-14 h-14 rounded-xl bg-[#FAF8F5] border border-[#EAEAEB] overflow-hidden relative shrink-0">
                      {item.image ? (
                        <Image
                          src={item.image}
                          alt={item.name}
                          fill
                          sizes="56px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs text-[#C19A6B]">
                          Rug
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-heading text-sm font-bold text-[#2B2520] truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-[#7A7065] mt-0.5">
                        {[
                          item.size && `Size: ${item.size}`,
                          item.color && `Color: ${item.color}`,
                          `Qty: ${item.quantity}`,
                        ]
                          .filter(Boolean)
                          .join(" • ")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Support & Signed Receipt Footer */}
              <div className="mt-6 pt-5 border-t border-[#EAEAEB] flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-xs text-[#7A7065]">
                  Need your official receipt or live photos from our Bhadohi loom?
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsReceiptOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#2B2520] hover:bg-[#C19A6B] text-white px-5 py-2.5 font-heading text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <span>Signed Receipt (PDF)</span>
                  </button>
                  <a
                    href={`https://wa.me/919151452441?text=${encodeURIComponent(
                      `Hi NR Enterprises, I need an update on my order #${trackedOrder.id}.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-white px-5 py-2.5 font-heading text-xs font-bold uppercase tracking-wider transition-colors"
                  >
                    <span>Chat on WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}

        {trackedOrder && (
          <SignedOrderReceipt
            order={trackedOrder}
            isOpen={isReceiptOpen}
            onClose={() => setIsReceiptOpen(false)}
            formattedTotal={trackedOrder.display_total}
          />
        )}

        {/* Quick Link */}
        <div className="text-center mt-8">
          <Link
            href="/collections"
            className="text-xs font-heading font-bold uppercase tracking-widest text-[#8C7A63] hover:text-[#2B2520] transition-colors"
          >
            ← Continue Exploring NR Enterprises Collections
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FBF9F6]" />}>
      <TrackOrderContent />
    </Suspense>
  );
}
