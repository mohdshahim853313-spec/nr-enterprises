import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getValidEtsyAccessToken } from "@/lib/etsyOAuth";

const ETSY_API_KEY = process.env.ETSY_KEYSTRING || "z0ru4blh5n07r4rvg9zkkkfh";
const ETSY_SHARED_SECRET = process.env.ETSY_SHARED_SECRET || "gf5x1nb01d2f3ldcm79zq18qy";
const ETSY_SHOP_ID = process.env.ETSY_SHOP_ID || "67519876";
const ETSY_SHOP_NAME = process.env.ETSY_SHOP_NAME || "AHADGLOBALRUGS";

const getEtsyHeaders = () => ({
  "x-api-key": `${ETSY_API_KEY}:${ETSY_SHARED_SECRET}`,
  "Accept": "application/json",
});

// Helper to determine NR Enterprises category from Etsy title & tags
function inferCategory(title: string, tags: string[] = []): string {
  const combined = (title + " " + tags.join(" ")).toLowerCase();
  if (combined.includes("tufted") || combined.includes("tuft")) return "Tufted";
  if (combined.includes("jute") || combined.includes("braided") || combined.includes("pet fiber")) return "Jute";
  if (combined.includes("flatweave") || combined.includes("dhurrie") || combined.includes("kilim")) return "Flatweave";
  if (combined.includes("knotted") || combined.includes("oriental") || combined.includes("persian")) return "Hand-Knotted";
  if (combined.includes("runner") || combined.includes("hallway")) return "Runners";
  if (combined.includes("round") || combined.includes("circle") || combined.includes("oval")) return "Round & Oval";
  if (combined.includes("abstract") || combined.includes("geometric")) return "Abstract & Modern";
  return "Tufted";
}

// Helper to infer shape
function inferShape(title: string, tags: string[] = []): string {
  const combined = (title + " " + tags.join(" ")).toLowerCase();
  if (combined.includes("round") || combined.includes("circle")) return "Round";
  if (combined.includes("oval")) return "Oval";
  if (combined.includes("runner")) return "Runner";
  if (combined.includes("square")) return "Square";
  if (combined.includes("irregular") || combined.includes("arch") || combined.includes("contour")) return "Irregular";
  return "Rectangular";
}

// Helper to infer primary color
function inferColor(title: string, tags: string[] = []): string {
  const text = (title + " " + tags.join(" ")).toLowerCase();
  if (text.includes("beige") || text.includes("neutral") || text.includes("ivory") || text.includes("cream")) return "Beige & Neutral";
  if (text.includes("blue") || text.includes("navy")) return "Blue";
  if (text.includes("green") || text.includes("sage") || text.includes("olive")) return "Green";
  if (text.includes("rust") || text.includes("terracotta")) return "Rust & Terracotta";
  if (text.includes("grey") || text.includes("gray") || text.includes("charcoal")) return "Grey";
  if (text.includes("pink") || text.includes("rose") || text.includes("blush")) return "Pink";
  if (text.includes("black")) return "Black";
  if (text.includes("white")) return "White";
  if (text.includes("brown") || text.includes("tan") || text.includes("camel")) return "Brown & Earthy";
  if (text.includes("yellow") || text.includes("mustard") || text.includes("gold")) return "Yellow & Gold";
  if (text.includes("red") || text.includes("burgundy")) return "Red";
  if (text.includes("multicolor") || text.includes("multi color") || text.includes("colorful")) return "Multicolor";
  return "Neutral & Earthy";
}

// Helper to infer style
function inferStyle(title: string, tags: string[] = []): string {
  const text = (title + " " + tags.join(" ")).toLowerCase();
  if (text.includes("scandi") || text.includes("scandinavian") || text.includes("minimalist")) return "Scandinavian & Minimalist";
  if (text.includes("modern") || text.includes("contemporary")) return "Modern Contemporary";
  if (text.includes("boho") || text.includes("bohemian")) return "Bohemian";
  if (text.includes("moroccan") || text.includes("tribal")) return "Moroccan & Tribal";
  if (text.includes("vintage") || text.includes("antique")) return "Vintage & Classic";
  if (text.includes("abstract") || text.includes("art")) return "Artistic Abstract";
  return "Artisan Modern";
}

// Helper to infer pattern
function inferPattern(title: string, tags: string[] = []): string {
  const text = (title + " " + tags.join(" ")).toLowerCase();
  if (text.includes("bubble") || text.includes("pebble") || text.includes("bobble") || text.includes("3d")) return "3D Textured & Bubble";
  if (text.includes("checkered") || text.includes("checker") || text.includes("cross grid") || text.includes("grid")) return "Checkered & Grid";
  if (text.includes("geometric") || text.includes("line")) return "Geometric Lines";
  if (text.includes("solid") || text.includes("plain")) return "Solid Minimalist";
  if (text.includes("floral") || text.includes("botanical")) return "Floral & Botanical";
  return "Textured Artisan";
}

// Clean title: Etsy titles are often keyword-stuffed strings with 10 commas.
// Keep it concise and elegant for luxury presentation.
function cleanTitle(fullTitle: string): string {
  if (!fullTitle) return "Handcrafted Artisan Rug";
  // Often separated by commas
  const parts = fullTitle.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length > 0 && parts[0].length >= 10 && parts[0].length <= 70) {
    return parts[0];
  }
  // Otherwise take up to first 8 words
  const words = fullTitle.split(" ");
  if (words.length <= 8) return fullTitle.trim();
  return words.slice(0, 8).join(" ").trim();
}

// Standard rug sizes and multipliers for variant generation
const STANDARD_SIZES = [
  { size: "3 x 5 ft", multiplier: 1.0 },
  { size: "4 x 6 ft", multiplier: 1.6 },
  { size: "5 x 8 ft", multiplier: 2.6 },
  { size: "6 x 9 ft", multiplier: 3.5 },
  { size: "8 x 10 ft", multiplier: 5.2 },
  { size: "9 x 12 ft", multiplier: 7.0 },
];

/**
 * GET: Fetch Etsy active listings and compare with existing Supabase products
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get("limit") || "100", 10);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    // 1. Fetch all active listings from Etsy (bidirectional merge to exceed 100 anonymous offset limit)
    const listingsMap = new Map<number, any>();

    // Batch 1: Newest 100 listings (DESC)
    const resDesc = await fetch(
      `https://openapi.etsy.com/v3/application/shops/${ETSY_SHOP_ID}/listings/active?limit=100&sort_on=created&sort_order=desc`,
      { headers: getEtsyHeaders(), next: { revalidate: 30 } }
    );

    let totalShopCount = 0;
    if (resDesc.ok) {
      const dataDesc = await resDesc.json();
      totalShopCount = dataDesc.count || 0;
      (dataDesc.results || []).forEach((item: any) => listingsMap.set(item.listing_id, item));
    }

    // Batch 2: If shop has > 100 listings, fetch oldest listings (ASC) to capture all 146 without hitting offset limit
    if (totalShopCount > 100) {
      try {
        const resAsc = await fetch(
          `https://openapi.etsy.com/v3/application/shops/${ETSY_SHOP_ID}/listings/active?limit=100&sort_on=created&sort_order=asc`,
          { headers: getEtsyHeaders(), next: { revalidate: 30 } }
        );
        if (resAsc.ok) {
          const dataAsc = await resAsc.json();
          (dataAsc.results || []).forEach((item: any) => listingsMap.set(item.listing_id, item));
        }
      } catch (err) {
        console.warn("Could not fetch ASC batch for Etsy:", err);
      }
    }

    // Sort all combined listings by creation timestamp descending
    const etsyListings = Array.from(listingsMap.values()).sort(
      (a: any, b: any) => (b.original_creation_timestamp || b.created_timestamp || 0) - (a.original_creation_timestamp || a.created_timestamp || 0)
    );

    // 2. Fetch existing products from Supabase to check synced status and deleted status
    const { data: existingProducts } = await supabase
      .from("products")
      .select("id, sku, etsy_url, name, price, images, status, tags, created_at");

    const skuToProductMap = new Map((existingProducts || []).map((p) => [p.sku, p]));
    const urlToProductMap = new Map((existingProducts || []).map((p) => [p.etsy_url, p]));
    const activeEtsyIdSet = new Set(etsyListings.map((l: any) => Number(l.listing_id)));

    // Detect products in our database that are no longer active on Etsy
    const deletedOnEtsy = (existingProducts || []).filter((p) => {
      if (!p.sku || !p.sku.startsWith("ETSY-")) return false;
      const etsyId = Number(p.sku.replace("ETSY-", ""));
      return !activeEtsyIdSet.has(etsyId);
    });

    const listingsWithStatus = etsyListings.map((item: any) => {
      const sku = `ETSY-${item.listing_id}`;
      const existing = skuToProductMap.get(sku) || urlToProductMap.get(item.url);
      const isSynced = Boolean(existing);
      const thumbnail = Array.isArray(existing?.images) && existing.images.length > 0 ? existing.images[0] : null;
      const basePriceNum = item.price?.amount ? Math.round(item.price.amount / item.price.divisor) : 5000;

      return {
        listing_id: item.listing_id,
        title: item.title,
        clean_title: cleanTitle(item.title),
        price: `₹${basePriceNum}`,
        raw_price: basePriceNum,
        currency: item.price?.currency_code || "INR",
        quantity: item.quantity,
        url: item.url,
        thumbnail,
        tags: item.tags || [],
        materials: item.materials || [],
        category: inferCategory(item.title, item.tags),
        shape: inferShape(item.title, item.tags),
        is_synced: isSynced,
        created_timestamp: item.created_timestamp,
      };
    });

    return NextResponse.json({
      success: true,
      shop: {
        shop_id: ETSY_SHOP_ID,
        shop_name: ETSY_SHOP_NAME,
        shop_url: `https://www.etsy.com/shop/${ETSY_SHOP_NAME}`,
      },
      total: totalShopCount || listingsWithStatus.length,
      syncedCount: listingsWithStatus.filter((l: any) => l.is_synced).length,
      deletedOnEtsyCount: deletedOnEtsy.length,
      deletedOnEtsy: deletedOnEtsy,
      listings: listingsWithStatus,
    });
  } catch (error: any) {
    console.error("Error in GET /api/etsy/sync:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch Etsy listings" },
      { status: 500 }
    );
  }
}

/**
 * POST: Sync selected or all Etsy listings into Supabase products table
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { listingIds = [], syncAll = false, markupPercent = 0, discountPercent = 56 } = body;
    const safeDiscount = Math.max(0, Math.min(95, Number(discountPercent) || 0));
    const saleMultiplier = 1 - safeDiscount / 100;

    // 1. Fetch listings from Etsy (bidirectional merge to cover all listings > 100)
    const listingsMap = new Map<number, any>();

    const resDesc = await fetch(
      `https://openapi.etsy.com/v3/application/shops/${ETSY_SHOP_ID}/listings/active?limit=100&sort_on=created&sort_order=desc`,
      { headers: getEtsyHeaders() }
    );

    let totalShopCount = 0;
    if (resDesc.ok) {
      const dataDesc = await resDesc.json();
      totalShopCount = dataDesc.count || 0;
      (dataDesc.results || []).forEach((item: any) => listingsMap.set(item.listing_id, item));
    } else {
      const errText = await resDesc.text();
      return NextResponse.json(
        { success: false, error: `Etsy API error: ${errText}` },
        { status: resDesc.status }
      );
    }

    if (totalShopCount > 100) {
      try {
        const resAsc = await fetch(
          `https://openapi.etsy.com/v3/application/shops/${ETSY_SHOP_ID}/listings/active?limit=100&sort_on=created&sort_order=asc`,
          { headers: getEtsyHeaders() }
        );
        if (resAsc.ok) {
          const dataAsc = await resAsc.json();
          (dataAsc.results || []).forEach((item: any) => listingsMap.set(item.listing_id, item));
        }
      } catch (err) {
        console.warn("Could not fetch ASC batch for Etsy POST sync:", err);
      }
    }

    let targetListings = Array.from(listingsMap.values());

    if (!syncAll && Array.isArray(listingIds) && listingIds.length > 0) {
      const idSet = new Set(listingIds.map(Number));
      targetListings = targetListings.filter((l: any) => idSet.has(l.listing_id));
    }

    if (targetListings.length === 0) {
      return NextResponse.json({
        success: true,
        message: "No listings selected to sync",
        syncedCount: 0,
      });
    }

    // 2. Retrieve valid Etsy OAuth token to fetch exact variations & offerings (/inventory)
    let etsyToken: string | null = null;
    try {
      etsyToken = await getValidEtsyAccessToken();
    } catch (tokenErr) {
      console.warn("Could not retrieve Etsy token for inventory sync:", tokenErr);
    }

    const results = [];
    const errors = [];

    const markupMultiplier = Number(markupPercent) > 0 ? (1 + Number(markupPercent) / 100) : 1;

    for (const listing of targetListings) {
      try {
        const sku = `ETSY-${listing.listing_id}`;
        const rawEtsyPrice = listing.price?.amount
          ? Math.round(listing.price.amount / listing.price.divisor)
          : 5000;
        const originalPriceNum = Math.round(rawEtsyPrice * markupMultiplier);
        const basePriceNum = safeDiscount > 0
          ? Math.max(1, Math.round(originalPriceNum * saleMultiplier))
          : originalPriceNum;

        // Fetch all images for this listing from Etsy
        let imageUrls: string[] = [];
        const imageIdToUrl = new Map<string, string>();
        try {
          const imgRes = await fetch(
            `https://openapi.etsy.com/v3/application/listings/${listing.listing_id}/images`,
            { headers: getEtsyHeaders() }
          );
          if (imgRes.ok) {
            const imgData = await imgRes.json();
            const sortedImgs = (imgData.results || []).sort((a: any, b: any) => (a.rank || 0) - (b.rank || 0));
            imageUrls = sortedImgs.map((i: any) => {
              const url = i.url_fullxfull || i.url_570xN;
              if (i.listing_image_id && url) {
                imageIdToUrl.set(String(i.listing_image_id), url);
              }
              return url;
            });
          }
        } catch (imgErr) {
          console.warn(`Could not fetch images for listing ${listing.listing_id}:`, imgErr);
        }

        // Fetch exact variations & prices directly from Etsy /inventory (Option B: 1:1 Mirror)
        let variants: any[] = [];
        let detectedSizes: string[] = [];
        const detectedColors: string[] = [];
        const colorValueIdMap = new Map<string | number, string>();

        if (etsyToken) {
          try {
            const invRes = await fetch(
              `https://openapi.etsy.com/v3/application/listings/${listing.listing_id}/inventory`,
              {
                headers: {
                  "x-api-key": `${ETSY_API_KEY}:${ETSY_SHARED_SECRET}`,
                  Authorization: `Bearer ${etsyToken}`,
                  Accept: "application/json",
                },
              }
            );

            if (invRes.ok) {
              const invData = await invRes.json();
              if (Array.isArray(invData.products) && invData.products.length > 0) {
                const sizeMap = new Map<string, { price: number; sku?: string }>();
                const colorSet = new Set<string>();

                for (const prod of invData.products) {
                  if (prod.is_deleted) continue;
                  const off =
                    (prod.offerings || []).find((o: any) => !o.is_deleted && o.is_enabled) ||
                    prod.offerings?.[0];
                  if (!off) continue;

                  const offPrice = off.price
                    ? Math.round(off.price.amount / off.price.divisor)
                    : rawEtsyPrice;

                  let sizeName = "";
                  for (const pv of prod.property_values || []) {
                    const pName = (pv.property_name || "").toLowerCase();
                    if (pName.includes("color") || pName.includes("colour")) {
                      (pv.values || []).forEach((val: string, idx: number) => {
                        if (val && val.trim()) {
                          const trimmed = val.trim();
                          colorSet.add(trimmed);
                          const vid = pv.value_ids?.[idx];
                          colorValueIdMap.set(vid || trimmed, trimmed);
                        }
                      });
                    } else {
                      if (pv.values && pv.values.length > 0 && pv.values[0]?.trim()) {
                        sizeName = pv.values[0].trim();
                      }
                    }
                  }

                  if (!sizeName && prod.property_values?.[0]?.values?.[0]) {
                    sizeName = prod.property_values[0].values[0].trim();
                  }

                  if (sizeName) {
                    if (!sizeMap.has(sizeName) || offPrice > 0) {
                      sizeMap.set(sizeName, { price: offPrice, sku: prod.sku || undefined });
                    }
                  }
                }

                if (colorSet.size > 0) {
                  detectedColors.push(...Array.from(colorSet));
                }

                if (sizeMap.size > 0) {
                  variants = Array.from(sizeMap.entries()).map(([sz, info], vIdx) => {
                    const scaledOrigPrice = Math.max(1, Math.round(info.price * markupMultiplier));
                    const scaledSalePrice = safeDiscount > 0
                      ? Math.max(1, Math.round(scaledOrigPrice * saleMultiplier))
                      : scaledOrigPrice;
                    return {
                      size: sz,
                      dimensions: sz.replace(/ ft runner| ft| runner/gi, "").trim(),
                      unit: "ft",
                      price: String(scaledSalePrice),
                      base_price: String(scaledOrigPrice),
                      original_price: String(scaledOrigPrice),
                      markup_percent: Math.round((markupMultiplier - 1) * 100),
                      discount_percent: safeDiscount,
                      sku: info.sku || `${sku}-${vIdx + 1}`,
                    };
                  });
                  detectedSizes = variants.map((v) => v.size);
                }
              }
            }
          } catch (invErr) {
            console.warn(`Could not fetch inventory for listing ${listing.listing_id}:`, invErr);
          }
        }

        // Fallback to standard sizes only if no variations exist on Etsy
        if (variants.length === 0) {
          variants = STANDARD_SIZES.map((s) => {
            const scaledOrig = Math.round(originalPriceNum * s.multiplier);
            const scaledSale = safeDiscount > 0
              ? Math.max(1, Math.round(scaledOrig * saleMultiplier))
              : scaledOrig;
            return {
              size: s.size,
              dimensions: s.size.replace(" ft", ""),
              unit: "ft",
              price: String(scaledSale),
              base_price: String(scaledOrig),
              original_price: String(scaledOrig),
              markup_percent: Math.round((markupMultiplier - 1) * 100),
              discount_percent: safeDiscount,
            };
          });
          detectedSizes = STANDARD_SIZES.map((s) => s.size);
        }

        // Lowest variant price becomes base catalog display price
        const minVariant = variants.length > 0
          ? variants.reduce((min, v) => {
              const vp = parseFloat(String(v.price).replace(/[^0-9.]/g, "")) || basePriceNum;
              const mp = parseFloat(String(min.price).replace(/[^0-9.]/g, "")) || basePriceNum;
              return vp < mp ? v : min;
            }, variants[0])
          : null;
        const minVariantPrice = minVariant
          ? parseFloat(String(minVariant.price).replace(/[^0-9.]/g, "")) || basePriceNum
          : basePriceNum;
        const minOrigPrice = minVariant
          ? parseFloat(String(minVariant.original_price || minVariant.base_price).replace(/[^0-9.]/g, "")) || originalPriceNum
          : originalPriceNum;

        const category = inferCategory(listing.title, listing.tags);
        const shape = inferShape(listing.title, listing.tags);
        const primaryMaterial =
          Array.isArray(listing.materials) && listing.materials.length > 0
            ? listing.materials.join(", ")
            : "Pure New Zealand Wool Blend";

        // Check if product already exists by sku
        const { data: existingProduct } = await supabase
          .from("products")
          .select("id")
          .eq("sku", sku)
          .maybeSingle();

        const productPayload: Record<string, any> = {
          name: cleanTitle(listing.title),
          original_name: listing.title,
          sku: sku,
          price: `₹${minVariantPrice}`,
          original_price: `₹${minOrigPrice}`,
          discount_percent: safeDiscount,
          category: category,
          shape: shape,
          material: primaryMaterial,
          color: detectedColors.length > 0 ? detectedColors.join(", ") : inferColor(listing.title, listing.tags),
          style: inferStyle(listing.title, listing.tags),
          pattern: inferPattern(listing.title, listing.tags),
          room: "Living Room, Bedroom, Foyer, Lounge",
          created_at: new Date(
            (listing.original_creation_timestamp || listing.created_timestamp || Date.now() / 1000) * 1000
          ).toISOString(),
          description: listing.description || `Handcrafted artisanal rug by NR Enterprises Bhadohi atelier.`,
          care_instructions:
            "Vacuum regularly with suction only (do not use revolving beater brush). Spot clean gently with mild wool-safe detergent and cold water. Professional dry clean recommended for longevity.",
          sizes: detectedSizes,
          variants: variants,
          stock_quantity: listing.quantity || 5,
          tags: listing.tags || [],
          status: "published",
          is_customizable: true,
          free_delivery: true,
          processing_type: "Made to Order",
          processing_time: "Ships in 5-8 business days",
          return_policy: "Returns accepted within 14 days of delivery",
          show_etsy: true,
          etsy_url: listing.url,
        };

        // Build real Etsy color -> variation image mapping (saved in site_content.product_color_variants)
        let realColorVariants: Array<{ color: string; image: string }> = [];
        if (colorValueIdMap.size > 0 && etsyToken) {
          const valueIdToImg = new Map<string | number, string>();
          try {
            const viRes = await fetch(
              `https://openapi.etsy.com/v3/application/shops/${ETSY_SHOP_ID}/listings/${listing.listing_id}/variation-images`,
              {
                headers: {
                  "x-api-key": `${ETSY_API_KEY}:${ETSY_SHARED_SECRET}`,
                  Authorization: `Bearer ${etsyToken}`,
                  Accept: "application/json",
                },
              }
            );
            if (viRes.ok) {
              const viData = await viRes.json();
              for (const vi of viData.results || []) {
                const matchedUrl = imageIdToUrl.get(String(vi.image_id));
                if (matchedUrl) {
                  valueIdToImg.set(vi.value_id, matchedUrl);
                }
              }
            }
          } catch (viErr) {
            console.warn(`Could not fetch variation images for listing ${listing.listing_id}:`, viErr);
          }
          realColorVariants = Array.from(colorValueIdMap.entries()).map(([vid, col]) => ({
            color: col,
            image: valueIdToImg.get(vid) || "",
          }));
        }

        // Only override images if we got fresh images from Etsy
        if (imageUrls.length > 0) {
          productPayload.images = imageUrls;
        }

        let syncedProductId: string | null = existingProduct?.id || null;
        if (existingProduct?.id) {
          // Update existing product
          const { error: updateErr } = await supabase
            .from("products")
            .update(productPayload)
            .eq("id", existingProduct.id);

          if (updateErr) throw updateErr;
          results.push({ id: existingProduct.id, listing_id: listing.listing_id, action: "updated" });
        } else {
          // Insert new product
          const { data: newProd, error: insertErr } = await supabase
            .from("products")
            .insert(productPayload)
            .select("id")
            .single();

          if (insertErr) throw insertErr;
          syncedProductId = newProd?.id || null;
          results.push({ id: syncedProductId, listing_id: listing.listing_id, action: "inserted" });
        }

        // Keep site_content.product_color_variants in sync with real Etsy colors only
        if (syncedProductId) {
          try {
            const { data: regRow } = await supabase
              .from("site_content")
              .select("data")
              .eq("id", "product_color_variants")
              .maybeSingle();
            const currentReg: Record<string, any> =
              regRow?.data && typeof regRow.data === "object" ? { ...regRow.data } : {};
            if (realColorVariants.length > 0) {
              currentReg[syncedProductId] = realColorVariants;
            } else {
              delete currentReg[syncedProductId];
            }
            await supabase.from("site_content").upsert({
              id: "product_color_variants",
              data: currentReg,
              updated_at: new Date().toISOString(),
            });
          } catch (regErr) {
            console.warn("Could not update product_color_variants registry:", regErr);
          }
        }
      } catch (itemErr: any) {
        console.error(`Error syncing listing ${listing.listing_id}:`, itemErr);
        errors.push({ listing_id: listing.listing_id, error: itemErr.message });
      }
    }

    if (results.length === 0 && errors.length > 0) {
      const firstErr = errors[0]?.error || "Database insert failed";
      return NextResponse.json(
        {
          success: false,
          error: `Database sync failed: ${firstErr}. Supabase me 'products' table nahi mili — pehle SQL Editor me schema run karein.`,
          syncedCount: 0,
          errorsCount: errors.length,
          errors,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Successfully processed ${results.length} listings from Etsy!`,
      syncedCount: results.length,
      errorsCount: errors.length,
      results,
      errors,
    });
  } catch (error: any) {
    console.error("Error in POST /api/etsy/sync:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to sync Etsy listings" },
      { status: 500 }
    );
  }
}
