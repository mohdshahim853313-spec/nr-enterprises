const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");
require("dotenv").config({ path: ".env.local" });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const CF_ACCOUNT_ID = process.env.R2_ACCOUNT_ID || "53443e780b38ad84188fc66fde027734";
const CF_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const R2_BUCKET = process.env.R2_BUCKET_NAME || "nr-enterprises-images";
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL || "https://pub-db60f56a06c145df998914e4af409d77.r2.dev";

if (!SUPABASE_URL || !SUPABASE_KEY || !CF_API_TOKEN) {
  console.error("Missing SUPABASE_URL, SUPABASE_KEY, or CLOUDFLARE_API_TOKEN");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const urlCache = new Map();

let totalUploaded = 0;
let totalSkipped = 0;
let totalFailed = 0;
let totalBytes = 0;

async function fetchBufferWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = res.headers.get("content-type") || "image/webp";
      const buf = Buffer.from(await res.arrayBuffer());
      return { buf, contentType };
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
}

async function uploadToR2WithRetry(key, buf, contentType, retries = 3) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/r2/buckets/${R2_BUCKET}/objects/${key}`;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${CF_API_TOKEN}`,
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
        body: buf,
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`R2 HTTP ${res.status}: ${txt.slice(0, 200)}`);
      }
      return true;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
}

async function migrateSingleUrl(url, folderName, idx) {
  if (!url || typeof url !== "string") return url;
  if (url.includes(R2_PUBLIC_URL) || url.includes(".r2.dev")) {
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
    const { buf, contentType } = await fetchBufferWithRetry(url);
    totalBytes += buf.length;

    const hash = crypto.createHash("md5").update(url).digest("hex").slice(0, 10);
    const safeFolder = String(folderName || "misc").replace(/[^a-zA-Z0-9_-]/g, "_");
    const ext = contentType.includes("png") ? "png" : contentType.includes("jpeg") || contentType.includes("jpg") ? "jpg" : "webp";
    const key = `products/${safeFolder}/${idx}-${hash}.${ext}`;

    await uploadToR2WithRetry(key, buf, contentType);

    const publicUrl = `${R2_PUBLIC_URL}/${key}`;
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
  console.log(`\nFound ${products.length} products to migrate to Cloudflare R2.`);

  for (let pIdx = 0; pIdx < products.length; pIdx++) {
    const p = products[pIdx];
    const imgs = Array.isArray(p.images) ? p.images : [];
    const folder = p.sku || `prod_${p.id}`;

    const needsUpdate = imgs.some((u) => u && !u.includes(".r2.dev") && u.startsWith("http"));
    if (!needsUpdate) {
      totalSkipped += imgs.length;
      continue;
    }

    const newImages = await runPool(imgs, 6, (u, idx) => migrateSingleUrl(u, folder, idx));

    let updErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await supabase.from("products").update({ images: newImages }).eq("id", p.id);
        updErr = res.error;
        if (!updErr) break;
      } catch (e) {
        updErr = e;
      }
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
    if (updErr) console.error(`  [ERR] Product ${p.id}:`, updErr.message);

    if ((pIdx + 1) % 10 === 0 || pIdx === products.length - 1) {
      console.log(
        `[${pIdx + 1}/${products.length}] R2 Uploaded: ${totalUploaded} | Skipped: ${totalSkipped} | Failed: ${totalFailed} | Data: ${(totalBytes / 1048576).toFixed(1)} MB`
      );
    }
  }
}

async function replaceUrlsDeep(node, folder, counter) {
  if (typeof node === "string") {
    if (node.startsWith("http") && node.includes("supabase.co/storage")) {
      return await migrateSingleUrl(node, folder, counter.val++);
    }
    return node;
  }
  if (Array.isArray(node)) {
    const out = [];
    for (const item of node) out.push(await replaceUrlsDeep(item, folder, counter));
    return out;
  }
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = await replaceUrlsDeep(v, folder, counter);
    return out;
  }
  return node;
}

async function migrateSiteContent() {
  const { data: rows, error } = await supabase.from("site_content").select("id, data");
  if (error || !rows) return;

  for (const row of rows) {
    const str = JSON.stringify(row.data || {});
    if (!str.includes("supabase.co/storage")) continue;

    console.log(`\nMigrating storage URLs in site_content '${row.id}'...`);
    const counter = { val: 0 };
    const updatedData = await replaceUrlsDeep(row.data, `site_${row.id}`, counter);
    const { error: updErr } = await supabase.from("site_content").update({ data: updatedData }).eq("id", row.id);
    if (updErr) console.error(`Failed site_content '${row.id}':`, updErr.message);
    else console.log(`Updated site_content '${row.id}' successfully.`);
  }
}

(async () => {
  try {
    const start = Date.now();
    await migrateProducts();
    await migrateSiteContent();
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    console.log("\n=== CLOUDFLARE R2 MIGRATION COMPLETE ===");
    console.log(`Time: ${secs}s | Uploaded: ${totalUploaded} | Skipped: ${totalSkipped} | Failed: ${totalFailed}`);
    console.log(`Total Stored in Cloudflare R2: ${(totalBytes / 1048576).toFixed(2)} MB`);
  } catch (err) {
    console.error("FATAL ERROR:", err);
    process.exit(1);
  }
})();
