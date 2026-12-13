import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://nrenterprisesart.com").replace(/\/$/, "");

function stripControlChars(str: string): string {
  return str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
}

function escapeXml(unsafe: string | null | undefined): string {
  if (!unsafe) return "";
  return stripControlChars(String(unsafe))
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseNumericPrice(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== "string") return 0;
  const num = parseFloat(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? num : 0;
}

function cleanText(raw: string | null | undefined, maxLen: number): string {
  if (!raw) return "";
  const cleaned = stripControlChars(String(raw)).replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 3).trim() + "...";
}

function csvCell(val: unknown): string {
  const s = stripControlChars(String(val ?? "")).replace(/"/g, '""');
  return `"${s}"`;
}

export async function GET(request: NextRequest) {
  try {
    const format = request.nextUrl.searchParams.get("format")?.toLowerCase() || "xml";

    const { data: products, error } = await supabase
      .from("products")
      .select(
        "id, sku, name, original_name, description, price, original_price, category, material, color, shape, style, pattern, images, stock_quantity, status"
      )
      .eq("status", "published")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: "Failed to load products for Pinterest feed", details: error.message },
        { status: 500 }
      );
    }

    const validProducts = (products || []).filter(
      (p) =>
        Array.isArray(p.images) &&
        p.images.length > 0 &&
        typeof p.images[0] === "string" &&
        p.images[0].startsWith("http")
    );

    const feedEntries = validProducts.map((p) => {
      const sku = p.sku || p.id;
      const sellingPrice = parseNumericPrice(p.price) || 5000;
      const origPrice = parseNumericPrice(p.original_price);
      const hasSale = origPrice > sellingPrice;
      const listPrice = hasSale ? origPrice : sellingPrice;
      const availability = (p.stock_quantity ?? 1) > 0 ? "in stock" : "out of stock";
      const baseDesc = cleanText(
        p.description || `${p.name} handcrafted by master weavers in Bhadohi for NR Enterprises.`,
        5000
      );
      const productLink = `${SITE_URL}/product/${p.id}`;
      const additionalImages = (p.images as string[])
        .slice(1)
        .filter((u) => typeof u === "string" && u.startsWith("http"))
        .slice(0, 5);

      return {
        id: String(sku),
        title: cleanText(p.original_name || p.name, 150),
        description: baseDesc,
        link: productLink,
        imageLink: p.images[0] as string,
        additionalImages,
        availability,
        listPrice,
        sellingPrice,
        hasSale,
        category: p.category || "Handcrafted Rugs",
        material: cleanText(p.material || "Pure Wool & Natural Fibers", 200),
        color: cleanText(p.color || "Neutral", 100),
        pattern: cleanText(p.pattern || "Artisan", 100),
        shape: cleanText(p.shape || "Rectangular", 100),
        style: cleanText(p.style || "Modern", 100),
      };
    });

    if (format === "csv") {
      const headers = [
        "id",
        "title",
        "description",
        "link",
        "image_link",
        "additional_image_link",
        "availability",
        "price",
        "sale_price",
        "brand",
        "condition",
        "google_product_category",
        "product_type",
        "material",
        "color",
        "pattern",
        "custom_label_0",
        "custom_label_1",
        "custom_label_2",
      ];

      const rows = feedEntries.map((item) =>
        [
          item.id,
          item.title,
          item.description,
          item.link,
          item.imageLink,
          item.additionalImages.join(","),
          item.availability,
          `${item.listPrice.toFixed(2)} INR`,
          item.hasSale ? `${item.sellingPrice.toFixed(2)} INR` : "",
          "NR Enterprises",
          "new",
          "Home & Garden > Decor > Rugs",
          `Home Decor > Area Rugs > ${item.category}`,
          item.material,
          item.color,
          item.pattern,
          item.category,
          item.shape,
          item.style,
        ]
          .map(csvCell)
          .join(",")
      );

      const csvBody = [headers.join(","), ...rows].join("\n");
      return new NextResponse(csvBody, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'inline; filename="nr-enterprises-pinterest-catalog.csv"',
          "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400",
        },
      });
    }

    // Default: RSS 2.0 XML Product Feed
    const itemsXml = feedEntries
      .map((item) => {
        const extraImagesXml = item.additionalImages
          .map((u) => `      <g:additional_image_link>${escapeXml(u)}</g:additional_image_link>`)
          .join("\n");

        return `    <item>
      <g:id>${escapeXml(item.id)}</g:id>
      <g:title>${escapeXml(item.title)}</g:title>
      <g:description>${escapeXml(item.description)}</g:description>
      <g:link>${escapeXml(item.link)}</g:link>
      <g:image_link>${escapeXml(item.imageLink)}</g:image_link>
${extraImagesXml ? extraImagesXml + "\n" : ""}      <g:availability>${item.availability}</g:availability>
      <g:price>${item.listPrice.toFixed(2)} INR</g:price>
${item.hasSale ? `      <g:sale_price>${item.sellingPrice.toFixed(2)} INR</g:sale_price>\n` : ""}      <g:brand>NR Enterprises</g:brand>
      <g:condition>new</g:condition>
      <g:google_product_category>${escapeXml("Home & Garden > Decor > Rugs")}</g:google_product_category>
      <g:product_type>${escapeXml(`Home Decor > Area Rugs > ${item.category}`)}</g:product_type>
      <g:material>${escapeXml(item.material)}</g:material>
      <g:color>${escapeXml(item.color)}</g:color>
      <g:pattern>${escapeXml(item.pattern)}</g:pattern>
      <g:custom_label_0>${escapeXml(item.category)}</g:custom_label_0>
      <g:custom_label_1>${escapeXml(item.shape)}</g:custom_label_1>
      <g:custom_label_2>${escapeXml(item.style)}</g:custom_label_2>
      <g:shipping>
        <g:country>IN</g:country>
        <g:service>Standard Insured</g:service>
        <g:price>0.00 INR</g:price>
      </g:shipping>
    </item>`;
      })
      .join("\n");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>NR Enterprises Official Handcrafted Rugs Catalog</title>
    <link>${escapeXml(SITE_URL)}</link>
    <description>Luxury handcrafted wool, jute, hand-knotted, flatweave, kilim, and runner rugs by NR Enterprises, Bhadohi.</description>
${itemsXml}
  </channel>
</rss>`;

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Unexpected error generating Pinterest catalog feed", details: err?.message },
      { status: 500 }
    );
  }
}
