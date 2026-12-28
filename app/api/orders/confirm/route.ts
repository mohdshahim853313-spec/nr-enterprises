import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://nrenterprisesart.com").replace(/\/$/, "");

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function getResendConfig() {
  let apiKey = process.env.RESEND_API_KEY || "";
  let adminEmail = process.env.ADMIN_EMAIL || "nasimshah2441@gmail.com";
  let fromEmail = process.env.RESEND_FROM_EMAIL || "NR Enterprises Atelier <orders@nrenterprisesart.com>";

  try {
    const { data } = await supabase
      .from("site_content")
      .select("data")
      .eq("id", "payment_settings")
      .maybeSingle();

    if (data?.data) {
      if (!apiKey && data.data.resend_api_key) apiKey = data.data.resend_api_key;
      if (data.data.admin_notification_email) adminEmail = data.data.admin_notification_email;
      if (data.data.resend_from_email) fromEmail = data.data.resend_from_email;
    }
  } catch {
    // Ignore DB lookup errors
  }

  return { apiKey, adminEmail, fromEmail };
}

async function sendViaResend(
  apiKey: string,
  payload: { from: string; to: string[]; subject: string; html: string }
) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.message || `Resend error (${res.status})`);
  }
  return data;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { order, type = "order_confirmation" } = body || {};

    if (!order || !order.id) {
      return NextResponse.json({ error: "Missing order payload" }, { status: 400 });
    }

    const { apiKey, adminEmail, fromEmail } = await getResendConfig();
    if (!apiKey) {
      return NextResponse.json({
        sent: false,
        reason: "RESEND_API_KEY not configured yet. Order saved in database.",
      });
    }

    const trackUrl = `${SITE_URL}/track-order?orderId=${encodeURIComponent(
      order.id
    )}&email=${encodeURIComponent(order.customer_email || "")}`;

    const toAbsImg = (src: unknown): string => {
      if (typeof src !== "string" || !src.trim()) return "";
      const s = src.trim();
      if (s.startsWith("http://") || s.startsWith("https://")) return s;
      return `${SITE_URL}${s.startsWith("/") ? "" : "/"}${s}`;
    };

    const itemsRows = (Array.isArray(order.items) ? order.items : [])
      .map((item: any) => {
        const imgUrl = toAbsImg(item.image || item.img || "");
        const imgCell = imgUrl
          ? `<td style="padding:12px 12px 12px 0;border-bottom:1px solid #EAEAEB;width:68px;vertical-align:top;">
               <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(item.name || "Rug")}" width="60" height="60" style="width:60px;height:60px;object-fit:cover;border-radius:10px;border:1px solid #DFD8CC;display:block;" />
             </td>`
          : "";
        return `
        <tr>
          ${imgCell}
          <td style="padding:12px 8px 12px 0;border-bottom:1px solid #EAEAEB;font-size:14px;color:#2B2520;vertical-align:middle;">
            <strong style="display:block;margin-bottom:3px;">${escapeHtml(item.name || item.title || "Handcrafted Rug")}</strong>
            <span style="font-size:12px;color:#7A7065;">
              ${escapeHtml([item.size, item.color, `Qty: ${item.quantity || 1}`].filter(Boolean).join(" • "))}
            </span>
          </td>
          <td style="padding:12px 0;border-bottom:1px solid #EAEAEB;text-align:right;font-size:14px;font-weight:bold;color:#2B2520;vertical-align:middle;white-space:nowrap;">
            ${escapeHtml(item.display_price || (item.price ? `₹${item.price}` : ""))}
          </td>
        </tr>`;
      })
      .join("");

    const shippingAddr = order.shipping_address
      ? [
          order.shipping_address.address,
          order.shipping_address.apartment,
          order.shipping_address.city,
          order.shipping_address.state,
          order.shipping_address.postalCode,
          order.shipping_address.country,
        ]
          .filter(Boolean)
          .join(", ")
      : "";

    const rawName = String(order.customer_name || "").trim();
    const nameParts = rawName.split(/\s+/);
    const cleanCustomerName =
      nameParts.length >= 2 &&
      nameParts.length % 2 === 0 &&
      nameParts.slice(0, nameParts.length / 2).join(" ").toLowerCase() ===
        nameParts.slice(nameParts.length / 2).join(" ").toLowerCase()
        ? nameParts.slice(0, nameParts.length / 2).join(" ")
        : rawName || "Customer";

    const totalStr = order.display_total || `₹${order.total || 0}`;
    const totalNum = Number(String(order.total || "0").replace(/[^0-9.]/g, "")) || 0;
    const subtotalNum = Number(String(order.subtotal || "0").replace(/[^0-9.]/g, "")) || 0;
    const shippingFeeNum =
      typeof order.shipping_fee === "number"
        ? order.shipping_fee
        : Number(String(order.shipping_fee || "0").replace(/[^0-9.]/g, "")) ||
          (totalNum > subtotalNum && subtotalNum > 0 ? totalNum - subtotalNum : 0);
    const shippingFeeLabel =
      order.display_shipping_fee ||
      (shippingFeeNum > 0 ? `₹${shippingFeeNum.toLocaleString("en-IN")}` : "FREE");
    const subtotalLabel =
      order.display_subtotal ||
      (subtotalNum > 0 ? `₹${subtotalNum.toLocaleString("en-IN")}` : "");
    const isPaid =
      String(order.payment_status || "").toLowerCase() === "paid" ||
      Boolean(order.razorpay_payment_id);

    const isTrackingUpdate = type === "tracking_update";
    const subject = isTrackingUpdate
      ? `Shipment Update for Your NR Enterprises Order #${order.id}`
      : `Order Confirmed: #${order.id} | NR Enterprises Atelier`;

    const customerHtml = `
      <div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:620px;margin:0 auto;background:#FAF8F5;padding:16px 10px;color:#2B2520;border:1px solid #DFD8CC;border-radius:14px;">
        <div style="text-align:center;margin-bottom:16px;">
          <span style="font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#4A1017;font-weight:bold;">NR ENTERPRISES ATELIER • BHADOHI</span>
          <h1 style="margin:6px 0 4px;font-size:22px;color:#2B2520;">
            ${isTrackingUpdate ? "Your Rug Shipment Has an Update" : "Thank You for Your Order!"}
          </h1>
          <p style="margin:0;font-size:13px;color:#7A7065;">Order Reference: <strong>#${escapeHtml(order.id)}</strong></p>
        </div>

        <div style="background:#FFFFFF;border:1px solid #EAEAEB;border-radius:10px;padding:14px 12px;margin-bottom:14px;">
          <p style="margin:0 0 12px;font-size:14px;color:#3A332C;">
            Dear ${escapeHtml(cleanCustomerName || "Patron")},
          </p>
          <p style="margin:0;font-size:14px;line-height:1.6;color:#5C5247;">
            ${
              isTrackingUpdate
                ? `Your order status is now <strong>${escapeHtml(order.order_status || "In Transit")}</strong>.${
                    order.tracking_number
                      ? ` Courier: <strong>${escapeHtml(order.courier_name || "Express Courier")}</strong> • Tracking/AWB: <strong>${escapeHtml(order.tracking_number)}</strong>.`
                      : ""
                  }`
                : "We have received your handcrafted rug order. Our master weavers in Bhadohi are preparing your piece with care."
            }
          </p>
        </div>

        <div style="background:#FFFFFF;border:1px solid #EAEAEB;border-radius:10px;padding:14px 12px;margin-bottom:14px;">
          <h2 style="margin:0 0 10px;font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#8C7A63;">Order Summary</h2>
          <table style="width:100%;border-collapse:collapse;">
            ${itemsRows}
          </table>
          <table style="width:100%;border-collapse:collapse;margin-top:8px;">
            ${
              subtotalLabel
                ? `<tr>
                    <td style="padding-top:10px;font-size:13px;color:#7A7065;">Subtotal</td>
                    <td style="padding-top:10px;text-align:right;font-size:13px;font-weight:bold;color:#2B2520;">${escapeHtml(subtotalLabel)}</td>
                  </tr>`
                : ""
            }
            <tr>
              <td style="padding-top:8px;font-size:13px;color:#7A7065;">Delivery (${escapeHtml(order.shipping_method || "Insured Delivery")})</td>
              <td style="padding-top:8px;text-align:right;font-size:13px;font-weight:bold;color:${shippingFeeNum > 0 ? "#2B2520" : "#166534"};">${escapeHtml(shippingFeeLabel)}</td>
            </tr>
            <tr>
              <td style="padding-top:8px;font-size:15px;font-weight:bold;color:#2B2520;">Total ${isPaid ? "Paid" : ""}</td>
              <td style="padding-top:8px;text-align:right;font-size:17px;font-weight:bold;color:#166534;">
                ${escapeHtml(totalStr)}
              </td>
            </tr>
          </table>
          ${
            order.razorpay_payment_id
              ? `<p style="margin:12px 0 0;padding-top:10px;border-top:1px dashed #DFD8CC;font-size:12px;color:#5C5247;">Payment Status: <strong style="color:#166534;">PAID &amp; VERIFIED</strong> • Payment ID: <code style="font-family:monospace;color:#2B2520;">${escapeHtml(order.razorpay_payment_id)}</code></p>`
              : order.payoneer_reference
              ? `<p style="margin:12px 0 0;padding-top:10px;border-top:1px dashed #DFD8CC;font-size:12px;color:#5C5247;">Payment Method: <strong>Payoneer Transfer</strong> • Reference: <code style="font-family:monospace;color:#2B2520;">${escapeHtml(order.payoneer_reference)}</code></p>`
              : ""
          }
        </div>

        <div style="text-align:center;margin:26px 0;">
          <a href="${trackUrl}" style="display:inline-block;background:#2B070B;color:#FAF5EB;text-decoration:none;padding:14px 28px;border-radius:999px;font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;">
            Track Order &amp; Download Signed Receipt →
          </a>
        </div>

        <p style="text-align:center;font-size:12px;color:#8C7A63;margin:0;">
          Need help? Reply to this email or message us on WhatsApp at +91 9151452441.
        </p>
      </div>
    `;

    const adminHtml = `
      <div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:620px;margin:0 auto;background:#FAF8F5;padding:14px 10px;color:#2B2520;border:1px solid #DFD8CC;border-radius:14px;">
        <div style="background:#2B070B;color:#FFFFFF;border-radius:10px;padding:14px;margin-bottom:14px;">
          <span style="font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:#E5C158;font-weight:bold;">NR ENTERPRISES ADMIN ALERT</span>
          <h1 style="margin:6px 0 4px;font-size:20px;color:#FFFFFF;">
            New Order Received — ${escapeHtml(totalStr)}
          </h1>
          <p style="margin:0;font-size:12px;color:#DFD8CC;">
            Order ID: <strong style="color:#FFFFFF;">#${escapeHtml(order.id)}</strong> • Status: <strong style="color:#86EFAC;">${isPaid ? "PAID (Razorpay)" : escapeHtml(order.payment_status || "Pending")}</strong>
          </p>
        </div>

        <div style="background:#FFFFFF;border:1px solid #EAEAEB;border-radius:10px;padding:14px 12px;margin-bottom:14px;font-size:13px;line-height:1.55;">
          <h2 style="margin:0 0 8px;font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#4A1017;">Customer &amp; Shipping Details</h2>
          <p style="margin:0;"><strong>Name:</strong> ${escapeHtml(cleanCustomerName)}</p>
          <p style="margin:2px 0;"><strong>Email:</strong> ${escapeHtml(order.customer_email || "N/A")}</p>
          <p style="margin:2px 0;"><strong>Phone:</strong> ${escapeHtml(order.customer_phone || "N/A")}</p>
          ${shippingAddr ? `<p style="margin:6px 0 0;"><strong>Delivery Address:</strong><br/>${escapeHtml(shippingAddr)}</p>` : ""}
          ${order.razorpay_payment_id ? `<p style="margin:6px 0 0;"><strong>Razorpay Payment ID:</strong> <code>${escapeHtml(order.razorpay_payment_id)}</code></p>` : ""}
          ${order.payoneer_reference ? `<p style="margin:6px 0 0;"><strong>Payoneer Reference:</strong> <code>${escapeHtml(order.payoneer_reference)}</code></p>` : ""}
        </div>

        <div style="background:#FFFFFF;border:1px solid #EAEAEB;border-radius:10px;padding:14px 12px;margin-bottom:16px;">
          <h2 style="margin:0 0 10px;font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#4A1017;">Ordered Rugs</h2>
          <table style="width:100%;border-collapse:collapse;">
            ${itemsRows}
          </table>
          <table style="width:100%;border-collapse:collapse;margin-top:10px;border-top:1px solid #EAEAEB;">
            ${
              subtotalLabel
                ? `<tr>
                    <td style="padding-top:10px;font-size:13px;color:#7A7065;">Subtotal</td>
                    <td style="padding-top:10px;text-align:right;font-size:13px;font-weight:bold;color:#2B2520;">${escapeHtml(subtotalLabel)}</td>
                  </tr>`
                : ""
            }
            <tr>
              <td style="padding-top:6px;font-size:13px;color:#7A7065;">Delivery (${escapeHtml(order.shipping_method || "Insured Delivery")})</td>
              <td style="padding-top:6px;text-align:right;font-size:13px;font-weight:bold;color:${shippingFeeNum > 0 ? "#2B2520" : "#166534"};">${escapeHtml(shippingFeeLabel)}</td>
            </tr>
            <tr>
              <td style="padding-top:8px;font-size:15px;font-weight:bold;color:#2B2520;">Total</td>
              <td style="padding-top:8px;text-align:right;font-size:16px;font-weight:bold;color:#166534;">${escapeHtml(totalStr)}</td>
            </tr>
          </table>
        </div>

        <div style="text-align:center;">
          <a href="${SITE_URL}/admin" style="display:inline-block;background:#4A1017;color:#FAF5EB;text-decoration:none;padding:12px 26px;border-radius:999px;font-size:12px;font-weight:bold;letter-spacing:1.2px;text-transform:uppercase;">
            Open Admin Panel &amp; Add Tracking →
          </a>
        </div>
      </div>
    `;

    const results: Record<string, unknown> = {};

    if (order.customer_email) {
      results.customer = await sendViaResend(apiKey, {
        from: fromEmail,
        to: [order.customer_email],
        subject,
        html: customerHtml,
      });
    }

    if (!isTrackingUpdate && adminEmail) {
      results.admin = await sendViaResend(apiKey, {
        from: fromEmail,
        to: [adminEmail],
        subject: `[NEW ORDER #${order.id}] ${totalStr} - ${cleanCustomerName}`,
        html: adminHtml,
      });
    }

    return NextResponse.json({ sent: true, results });
  } catch (err: any) {
    console.error("Order email error:", err);
    return NextResponse.json(
      { sent: false, error: err?.message || "Failed to send email" },
      { status: 500 }
    );
  }
}
