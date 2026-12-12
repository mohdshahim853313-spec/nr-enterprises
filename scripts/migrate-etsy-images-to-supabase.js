const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");
const { createClient } = require("@supabase/supabase-js");
require("dotenv").config({ path: ".env.local" });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const BUCKET_NAME = "product-images";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const urlCache = new Map();
let totalOriginalBytes = 0;
let totalCompressedBytes = 0;
let totalUploaded = 0;
let totalSkipped = 0;
let totalFailed = 0;

async function ensureBucket() {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  const exists = (buckets || []).some((b) => b.name === BUCKET_NAME);
  if (!exists) {
    const { error: createErr } = await supabase.storage.createBucket(BUCKET_NAME, {
      public: true,
      fileSizeLimit: 10485760,
    });
    if (createErr) throw createErr;
    console.log(`Created public Supabase bucket: ${BUCKET_NAME}`);
  } else {
    console.log(`Using existing Supabase bucket: ${BUCKET_NAME}`);
  }
}

async function fetchWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

async function migrateSingleUrl(url, folderName, idx) {
  if (!url || typeof url !== "string") return url;
  if (url.includes("supabase.co")) {
    totalSkipped++;
    return url;
  }
  if (!url.startsWith("http")) {
    totalSkipped++;
    return url;
  }
  if (urlCache.has(url)) {
    return urlCache.get(url);
  }

  try {
    const rawBuf = await fetchWithRetry(url);
    totalOriginalBytes += rawBuf.length;

    const webpBuf = await sharp(rawBuf)
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .webp({ quality: 78, effort: 4 })
      .toBuffer();

    totalCompressedBytes += webpBuf.length;

    const hash = crypto.createHash("md5").update(url).digest("hex").slice(0, 10);
    const safeFolder = String(folderName || "misc").replace(/[^a-zA-Z0-9_-]/g, "_");
    const storagePath = `${safeFolder}/${idx}-${hash}.webp`;

    let uploadErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await supabase.storage
          .from(BUCKET_NAME)
          .upload(storagePath, webpBuf, {
            contentType: "image/webp",
            cacheControl: "31536000",
            upsert: true,
          });
        uploadErr = res.error;
        if (!uploadErr) break;
      } catch (e) {
        uploadErr = e;
      }
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }

    if (uploadErr) throw uploadErr;

    const { data: pubData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storagePath);
    const publicUrl = pubData.publicUrl;
    urlCache.set(url, publicUrl);
    totalUploaded++;
    return publicUrl;
  } catch (err) {
    totalFailed++;
    console.warn(`  [WARN] Failed ${url}: ${err.message}`);
    return url;
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < items.length) {
      const i = nextIdx++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function migrateProducts() {
  const { data: products, error } = await supabase
    .from("products")
    .select("id, name, sku, images")
    .order("id", { ascending: true });

  if (error) throw error;
  console.log(`\nFound ${products.length} products to check/migrate.`);

  for (let pIdx = 0; pIdx < products.length; pIdx++) {
    const p = products[pIdx];
    const imgs = Array.isArray(p.images) ? p.images : [];
    const folder = p.sku || `prod_${p.id}`;

    const needsImgUpdate = imgs.some((u) => u && !u.includes("supabase.co") && u.startsWith("http"));

    if (!needsImgUpdate) {
      totalSkipped += imgs.length;
      continue;
    }

    const newImages = await runPool(imgs, 4, (u, idx) => migrateSingleUrl(u, folder, idx));

    let updErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await supabase
          .from("products")
          .update({ images: newImages })
          .eq("id", p.id);
        updErr = res.error;
        if (!updErr) break;
      } catch (e) {
        updErr = e;
      }
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }

    if (updErr) {
      console.error(`  [ERR] Updating product ${p.id}:`, updErr.message);
    }

    if ((pIdx + 1) % 10 === 0 || pIdx === products.length - 1) {
      const origMB = (totalOriginalBytes / 1048576).toFixed(1);
      const compMB = (totalCompressedBytes / 1048576).toFixed(1);
      console.log(
        `[${pIdx + 1}/${products.length}] Uploaded: ${totalUploaded} | Skipped: ${totalSkipped} | Failed: ${totalFailed} | Size: ${origMB} MB -> ${compMB} MB`
      );
    }
  }
}

async function replaceUrlsDeep(node, folder, counter) {
  if (typeof node === "string") {
    if (node.includes("etsystatic.com")) {
      return await migrateSingleUrl(node, folder, counter.val++);
    }
    return node;
  }
  if (Array.isArray(node)) {
    const out = [];
    for (const item of node) {
      out.push(await replaceUrlsDeep(item, folder, counter));
    }
    return out;
  }
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = await replaceUrlsDeep(v, folder, counter);
    }
    return out;
  }
  return node;
}

async function migrateSiteContentHome() {
  const { data: row, error } = await supabase
    .from("site_content")
    .select("id, data")
    .eq("id", "home")
    .maybeSingle();

  if (error || !row?.data) return;

  const str = JSON.stringify(row.data);
  if (!str.includes("etsystatic.com")) {
    console.log("\nsite_content 'home' already has 0 etsystatic URLs.");
    return;
  }

  console.log("\nMigrating etsystatic URLs inside site_content 'home'...");
  const counter = { val: 0 };
  const updatedData = await replaceUrlsDeep(row.data, "site_home", counter);

  const { error: updErr } = await supabase
    .from("site_content")
    .update({ data: updatedData })
    .eq("id", "home");

  if (updErr) {
    console.error("Failed updating site_content home:", updErr.message);
  } else {
    console.log("Updated site_content 'home' successfully.");
  }
}

(async () => {
  try {
    const start = Date.now();
    await ensureBucket();
    await migrateProducts();
    await migrateSiteContentHome();
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    console.log("\n=== MIGRATION COMPLETE ===");
    console.log(`Time: ${secs}s`);
    console.log(`Uploaded: ${totalUploaded} | Skipped: ${totalSkipped} | Failed: ${totalFailed}`);
    console.log(
      `Original: ${(totalOriginalBytes / 1048576).toFixed(2)} MB -> Compressed WebP: ${(totalCompressedBytes / 1048576).toFixed(2)} MB`
    );
  } catch (err) {
    console.error("FATAL ERROR:", err);
    process.exit(1);
  }
})();
