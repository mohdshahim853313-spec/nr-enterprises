"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";

const STATUS_OPTIONS = [
  "Order Placed",
  "Weaving at Loom",
  "Quality Check",
  "Shipped",
  "Delivered",
  "Cancelled",
];

export default function OrdersTrackingManager() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [emailingId, setEmailingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  // Manual / WhatsApp order creation state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemSize, setNewItemSize] = useState("5 x 8 ft");
  const [newTotal, setNewTotal] = useState("");
  const [newDestination, setNewDestination] = useState("");

  const loadOrders = async () => {
    setLoading(true);
    try {
      const mergedMap = new Map<string, any>();

      try {
        const { data: tableOrders } = await supabase
          .from("orders")
          .select("*")
          .order("created_at", { ascending: false });

        (tableOrders || []).forEach((o: any) => {
          if (o?.id) mergedMap.set(o.id, o);
        });
      } catch {
        // Ignore if orders table is empty or restricted
      }

      try {
        const { data: listDoc } = await supabase
          .from("site_content")
          .select("data")
          .eq("id", "orders_list")
          .maybeSingle();

        const list = Array.isArray(listDoc?.data?.list) ? listDoc.data.list : [];
        list.forEach((o: any) => {
          if (o?.id) {
            const prev = mergedMap.get(o.id) || {};
            mergedMap.set(o.id, { ...prev, ...o });
          }
        });
      } catch {
        // Ignore
      }

      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );
      setOrders(sorted);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const updateOrderField = (id: string, field: string, value: string) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, [field]: value } : o)));
  };

  const handleSaveOrder = async (order: any) => {
    setSavingId(order.id);
    setFeedback(null);
    const updatedOrder = {
      ...order,
      tracking_updated_at: new Date().toISOString(),
    };

    try {
      try {
        await supabase
          .from("orders")
          .update({
            order_status: updatedOrder.order_status,
            courier_name: updatedOrder.courier_name,
            tracking_number: updatedOrder.tracking_number,
            tracking_url: updatedOrder.tracking_url,
            estimated_delivery: updatedOrder.estimated_delivery,
            tracking_updated_at: updatedOrder.tracking_updated_at,
          })
          .eq("id", order.id);
      } catch {
        // Ignore if not in orders table
      }

      const { data: listDoc } = await supabase
        .from("site_content")
        .select("data")
        .eq("id", "orders_list")
        .maybeSingle();

      const currentList = Array.isArray(listDoc?.data?.list) ? listDoc.data.list : [];
      const existsInList = currentList.some((x: any) => x.id === order.id);
      const nextList = existsInList
        ? currentList.map((x: any) => (x.id === order.id ? { ...x, ...updatedOrder } : x))
        : [updatedOrder, ...currentList];

      const { error: upsertErr } = await supabase.from("site_content").upsert({
        id: "orders_list",
        data: { list: nextList },
      });

      if (upsertErr) throw upsertErr;
      setFeedback({ type: "ok", text: `Saved tracking for Order #${order.id}` });
    } catch (err: any) {
      setFeedback({ type: "err", text: err?.message || "Failed to save tracking update." });
    } finally {
      setSavingId(null);
    }
  };

  const handleSendTrackingEmail = async (order: any) => {
    setEmailingId(order.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/orders/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order, type: "tracking_update" }),
      });
      const data = await res.json();
      if (!res.ok || data.sent === false) {
        throw new Error(data.reason || data.error || "Could not send email.");
      }
      setFeedback({ type: "ok", text: `Tracking email sent to ${order.customer_email}!` });
    } catch (err: any) {
      setFeedback({ type: "err", text: err?.message || "Email send failed." });
    } finally {
      setEmailingId(null);
    }
  };

  const handleSendWhatsAppTracking = (order: any) => {
    const phoneDigits = String(order.customer_phone || "").replace(/[^0-9]/g, "");
    const trackLink = `https://nrenterprisesart.com/track-order?orderId=${encodeURIComponent(
      order.id
    )}&email=${encodeURIComponent(order.customer_email || order.customer_phone || "")}`;

    const msg = `Hello ${order.customer_name || "Patron"},\n\nUpdate on your NR Enterprises Order #${
      order.id
    }:\n• Status: ${order.order_status || "Processing"}${
      order.courier_name ? `\n• Courier: ${order.courier_name}` : ""
    }${order.tracking_number ? `\n• Tracking/AWB: ${order.tracking_number}` : ""}${
      order.estimated_delivery ? `\n• Est. Delivery: ${order.estimated_delivery}` : ""
    }\n\nTrack live here: ${trackLink}`;

    const base = phoneDigits.length >= 10 ? `https://wa.me/${phoneDigits}` : "https://wa.me/";
    window.open(`${base}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerName.trim() || (!newCustomerEmail.trim() && !newCustomerPhone.trim())) {
      setFeedback({ type: "err", text: "Customer name and email or phone are required." });
      return;
    }

    const orderId = `NR-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const numericTotal = parseFloat(newTotal.replace(/[^0-9.]/g, "")) || 0;

    const newOrder = {
      id: orderId,
      created_at: new Date().toISOString(),
      customer_name: newCustomerName.trim(),
      customer_email: newCustomerEmail.trim(),
      customer_phone: newCustomerPhone.trim(),
      shipping_address: {
        city: newDestination.trim(),
        state: "",
        country: "India",
      },
      items: [
        {
          name: newItemName.trim() || "Handcrafted NR Enterprises Rug",
          size: newItemSize.trim() || "Standard",
          quantity: 1,
          price: numericTotal,
        },
      ],
      total: numericTotal,
      display_total: `₹${numericTotal.toLocaleString("en-IN")}`,
      order_status: "Order Placed",
      courier_name: "",
      tracking_number: "",
      tracking_url: "",
      estimated_delivery: "",
    };

    await handleSaveOrder(newOrder);
    setOrders((prev) => [newOrder, ...prev]);
    setShowAddForm(false);
    setNewCustomerName("");
    setNewCustomerEmail("");
    setNewCustomerPhone("");
    setNewItemName("");
    setNewTotal("");
    setNewDestination("");
  };

  const filtered = orders.filter((o) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      String(o.id || "").toLowerCase().includes(q) ||
      String(o.customer_name || "").toLowerCase().includes(q) ||
      String(o.customer_email || "").toLowerCase().includes(q) ||
      String(o.tracking_number || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="bg-white border border-[#E5DDD2] rounded-3xl p-6 sm:p-8 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-heading font-bold text-[#1C1917]">
            Orders &amp; Live Parcel Tracking
          </h2>
          <p className="text-xs text-[#7A7065] mt-0.5">
            Update order status, Courier &amp; AWB tracking numbers for{" "}
            <code className="bg-[#FAF8F5] px-1.5 py-0.5 rounded text-[#8C6D45]">/track-order</code>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-white text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
          >
            + Add WhatsApp / Manual Order
          </button>
          <button
            type="button"
            onClick={loadOrders}
            className="px-4 py-2 rounded-xl border border-[#DFD8CC] bg-[#FAF8F5] hover:bg-white text-[#2B2520] text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`mb-5 rounded-xl px-4 py-3 text-xs font-semibold border ${
            feedback.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleCreateManualOrder}
          className="mb-6 rounded-2xl border border-[#DFD8CC] bg-[#FAF8F5] p-5 grid grid-cols-1 sm:grid-cols-3 gap-3.5"
        >
          <input
            type="text"
            placeholder="Customer Name *"
            value={newCustomerName}
            onChange={(e) => setNewCustomerName(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs"
            required
          />
          <input
            type="email"
            placeholder="Customer Email"
            value={newCustomerEmail}
            onChange={(e) => setNewCustomerEmail(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="Customer Phone (with country code)"
            value={newCustomerPhone}
            onChange={(e) => setNewCustomerPhone(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="Rug Name"
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="Size (e.g. 5 x 8 ft)"
            value={newItemSize}
            onChange={(e) => setNewItemSize(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="Total INR (e.g. 4191)"
            value={newTotal}
            onChange={(e) => setNewTotal(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="City / Destination"
            value={newDestination}
            onChange={(e) => setNewDestination(e.target.value)}
            className="rounded-xl border border-[#DFD8CC] bg-white px-3.5 py-2.5 text-xs sm:col-span-2"
          />
          <button
            type="submit"
            className="rounded-xl bg-[#1C1917] hover:bg-[#C19A6B] text-white px-4 py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            Create Trackable Order
          </button>
        </form>
      )}

      <div className="mb-5">
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search by Order ID, Customer Name, Email, or AWB Tracking Number..."
          className="w-full rounded-xl border border-[#DFD8CC] bg-[#FAF8F5] px-4 py-2.5 text-xs text-[#2B2520]"
        />
      </div>

      {loading ? (
        <p className="text-xs text-[#7A7065] py-8 text-center">Loading orders...</p>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-[#7A7065] py-8 text-center">
          No orders recorded yet. Website orders and manual WhatsApp orders will appear here.
        </p>
      ) : (
        <div className="space-y-4">
          {filtered.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-[#EAEAEB] bg-[#FAF8F5]/60 p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-mono text-xs font-bold text-[#1C1917]">#{order.id}</span>
                  <span className="mx-2 text-[#C19A6B]">•</span>
                  <span className="text-xs font-semibold text-[#2B2520]">
                    {order.customer_name || "Customer"}
                  </span>
                  <span className="ml-2 text-xs text-[#7A7065]">
                    ({order.customer_email || order.customer_phone})
                  </span>
                </div>
                <span className="text-xs font-bold text-[#166534] bg-[#ECFDF5] border border-[#BBF7D0] px-2.5 py-0.5 rounded-full">
                  {order.display_total || `₹${order.total || 0}`}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#7A7065] mb-1">
                    Order Status
                  </label>
                  <select
                    value={order.order_status || "Order Placed"}
                    onChange={(e) => updateOrderField(order.id, "order_status", e.target.value)}
                    className="w-full rounded-lg border border-[#DFD8CC] bg-white px-2.5 py-2 text-xs font-semibold"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#7A7065] mb-1">
                    Courier Name
                  </label>
                  <input
                    type="text"
                    value={order.courier_name || ""}
                    onChange={(e) => updateOrderField(order.id, "courier_name", e.target.value)}
                    placeholder="DHL / FedEx / Delhivery"
                    className="w-full rounded-lg border border-[#DFD8CC] bg-white px-2.5 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#7A7065] mb-1">
                    Tracking / AWB #
                  </label>
                  <input
                    type="text"
                    value={order.tracking_number || ""}
                    onChange={(e) => updateOrderField(order.id, "tracking_number", e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full rounded-lg border border-[#DFD8CC] bg-white px-2.5 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#7A7065] mb-1">
                    Tracking URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={order.tracking_url || ""}
                    onChange={(e) => updateOrderField(order.id, "tracking_url", e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-[#DFD8CC] bg-white px-2.5 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#7A7065] mb-1">
                    Est. Delivery
                  </label>
                  <input
                    type="text"
                    value={order.estimated_delivery || ""}
                    onChange={(e) => updateOrderField(order.id, "estimated_delivery", e.target.value)}
                    placeholder="e.g. Dec 22, 2026"
                    className="w-full rounded-lg border border-[#DFD8CC] bg-white px-2.5 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingId === order.id}
                  onClick={() => handleSaveOrder(order)}
                  className="px-4 py-2 rounded-lg bg-[#1C1917] hover:bg-[#C19A6B] text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {savingId === order.id ? "Saving..." : "Save Tracking"}
                </button>

                {order.customer_email && (
                  <button
                    type="button"
                    disabled={emailingId === order.id}
                    onClick={() => handleSendTrackingEmail(order)}
                    className="px-4 py-2 rounded-lg border border-[#DFD8CC] bg-white hover:bg-[#FAF8F5] text-[#2B2520] text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {emailingId === order.id ? "Sending..." : "Email Update"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleSendWhatsAppTracking(order)}
                  className="px-4 py-2 rounded-lg bg-[#25D366] hover:bg-[#1EBE5D] text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                >
                  Send Tracking on WhatsApp
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
