import { supabase } from "@/lib/supabase";
import CollectionsClient from "./CollectionsClient";
import { DEFAULT_FILTER_SETTINGS } from "@/lib/filterConfig";

export const dynamic = "force-dynamic";

interface CollectionsPageProps {
  searchParams: Promise<{ color?: string }>;
}

export default async function CollectionsPage({ searchParams }: CollectionsPageProps) {
  const params = await searchParams;
  const initialColor = typeof params?.color === "string" ? params.color.trim() : "";

  let pageContent = null;
  let filterConfig = DEFAULT_FILTER_SETTINGS;
  let initialProducts: any[] = [];
  let initialColorVariants: Record<string, Array<{ color?: string; hex?: string; image?: string }>> = {};
  let initialColorThumbnails: Record<string, Record<string, string>> = {};

  try {
    const [contentRes, filtersRes, productsRes, colorVariantsRes, colorThumbsRes] = await Promise.all([
      supabase.from("site_content").select("data").eq("id", "collections").maybeSingle(),
      supabase.from("site_content").select("data").eq("id", "filter_settings").maybeSingle(),
      supabase.from("products").select("*").order("created_at", { ascending: false }),
      supabase.from("site_content").select("data").eq("id", "product_color_variants").maybeSingle(),
      supabase.from("site_content").select("data").eq("id", "product_color_thumbnails").maybeSingle(),
    ]);

    if (contentRes?.data?.data) {
      pageContent = contentRes.data.data;
    }

    if (filtersRes?.data?.data) {
      filterConfig = {
        types: filtersRes.data.data.types || DEFAULT_FILTER_SETTINGS.types,
        materials: filtersRes.data.data.materials || DEFAULT_FILTER_SETTINGS.materials,
        colors: filtersRes.data.data.colors || DEFAULT_FILTER_SETTINGS.colors,
        patterns: filtersRes.data.data.patterns || DEFAULT_FILTER_SETTINGS.patterns,
        shapes: filtersRes.data.data.shapes || DEFAULT_FILTER_SETTINGS.shapes,
      };
    }

    if (productsRes?.data) {
      initialProducts = productsRes.data;
    }

    if (colorVariantsRes?.data?.data && typeof colorVariantsRes.data.data === "object") {
      initialColorVariants = colorVariantsRes.data.data;
    }

    if (colorThumbsRes?.data?.data && typeof colorThumbsRes.data.data === "object") {
      initialColorThumbnails = colorThumbsRes.data.data;
    }
  } catch (err) {
    console.error("Error loading collections server content:", err);
  }

  return (
    <CollectionsClient
      initialPageContent={pageContent}
      initialFilterConfig={filterConfig}
      initialProducts={initialProducts}
      initialColor={initialColor}
      initialColorVariants={initialColorVariants}
      initialColorThumbnails={initialColorThumbnails}
    />
  );
}