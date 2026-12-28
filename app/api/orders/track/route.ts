import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function normalize(val: unknown): string {
  return String(val ?? "").trim().toLowerCase();
}

function normalizePhone(val: unknown): string {
  return String(val ?? "").replace(/[^0-9]/g, "");
}

export async function GET(request: NextRequest) {
  try {
    const orderId = request.nextUrl.searchParams.get("orderId")?.trim() || "";
    const contact = request.nextUrl.searchParams.get("contact")?.trim() || "";

    if (!orderId || !contact) {
      return NextResponse.json(
        { error: "Please provide both Order ID and Email or Phone number." },
        { status: 400 }
      );
    }

    const targetId = normalize(orderId);
    const targetContact = normalize(contact);
    const targetPhoneDigits = normalizePhone(contact);

    let foundOrder: any = null;

    // 1. Search primary `orders` table
    try {
      const { data: tableOrders } = await supabase
        .from("orders")
        .select("*")
        .ilike("id", orderId)
        .limit(5);

      if (Array.isArray(tableOrders) && tableOrders.length > 0) {
        foundOrder = tableOrders.find((o) => normalize(o.id) === targetId) || tableOrders[0];
      }
    } catch {
      // Table may not exist or RLS may block; continue to fallback
    }

    // 2. Fallback / merge from `site_content` -> `orders_list`
    try {
      const { data: listDoc } = await supabase
        .from("site_content")
        .select("data")
        .eq("id", "orders_list")
        .maybeSingle();

      const list = Array.isArray(listDoc?.data?.list) ? listDoc.data.list : [];
      const fromList = list.find((o: any) => normalize(o.id) === targetId);
      if (fromList) {
        foundOrder = foundOrder ? { ...foundOrder, ...fromList } : fromList;
      }
    } catch {
      // Ignore
    }

    if (!foundOrder) {
      return NextResponse.json(
        { error: "No order found with this Order ID. Please double-check your Order ID." },
        { status: 404 }
      );
    }

    // Verify customer email or phone matches for privacy
    const orderEmail = normalize(foundOrder.customer_email);
    const orderPhone = normalizePhone(foundOrder.customer_phone);

    const emailMatches = orderEmail && orderEmail === targetContact;
    const phoneMatches =
      targetPhoneDigits.length >= 6 &&
      orderPhone.length >= 6 &&
      (orderPhone.endsWith(targetPhoneDigits) || targetPhoneDigits.endsWith(orderPhone));

    if (!emailMatches && !phoneMatches) {
      return NextResponse.json(
        { error: "The email or phone number does not match this Order ID." },
        { status: 403 }
      );
    }

    return NextResponse.json({
      order: {
        id: foundOrder.id,
        created_at: foundOrder.created_at,
        paid_at: foundOrder.paid_at || foundOrder.created_at,
        order_status: foundOrder.order_status || "Order Placed",
        payment_status: foundOrder.payment_status || "",
        payment_method: foundOrder.payment_method || "",
        razorpay_payment_id: foundOrder.razorpay_payment_id || "",
        razorpay_order_id: foundOrder.razorpay_order_id || "",
        payoneer_reference: foundOrder.payoneer_reference || "",
        courier_name: foundOrder.courier_name || "",
        tracking_number: foundOrder.tracking_number || "",
        tracking_url: foundOrder.tracking_url || "",
        estimated_delivery: foundOrder.estimated_delivery || "",
        tracking_updated_at: foundOrder.tracking_updated_at || foundOrder.created_at,
        shipping_method: foundOrder.shipping_method || "Complimentary Insured Delivery",
        subtotal: foundOrder.subtotal || 0,
        display_subtotal: foundOrder.display_subtotal || "",
        shipping_fee: foundOrder.shipping_fee || 0,
        display_shipping_fee: foundOrder.display_shipping_fee || "",
        total: foundOrder.total || 0,
        display_total: foundOrder.display_total || `₹${foundOrder.total || 0}`,
        customer_name: foundOrder.customer_name || "Valued Patron",
        customer_email: foundOrder.customer_email || "",
        customer_phone: foundOrder.customer_phone || "",
        shipping_address: foundOrder.shipping_address || null,
        shipping_destination: foundOrder.shipping_address
          ? [
              foundOrder.shipping_address.city,
              foundOrder.shipping_address.state,
              foundOrder.shipping_address.country,
            ]
              .filter(Boolean)
              .join(", ")
          : "",
        items: Array.isArray(foundOrder.items)
          ? foundOrder.items.map((item: any) => ({
              name: item.name || item.title || "Handcrafted Rug",
              size: item.size || "",
              color: item.color || "",
              quantity: item.quantity || 1,
              price: item.price || 0,
              display_price: item.display_price || "",
              image: item.image || "",
            }))
          : [],
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Unable to look up order right now.", details: err?.message },
      { status: 500 }
    );
  }
}
