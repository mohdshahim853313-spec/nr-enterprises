import type { MetadataRoute } from "next";
import { supabase } from "@/lib/supabase";
import { fetchBlogsFromSupabase, getAllBlogs } from "@/lib/blogsData";
import { getAllLandingPages } from "@/lib/landingPagesData";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://nrenterprisesart.com";

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/collections`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/blog`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/landing`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/checkout`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/login`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${baseUrl}/signup`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${baseUrl}/about`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/legacy`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/process`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.6,
    },
  ];

  // Dynamic Blog Routes (Static + Supabase CMS)
  const staticBlogs = getAllBlogs();
  const cmsBlogs = await fetchBlogsFromSupabase().catch(() => []);
  const seenBlogSlugs = new Set<string>();
  const blogRoutes: MetadataRoute.Sitemap = [...cmsBlogs, ...staticBlogs]
    .filter((blog) => {
      const key = String(blog.slug || blog.id || "").trim();
      if (!key || seenBlogSlugs.has(key)) return false;
      seenBlogSlugs.add(key);
      return true;
    })
    .map((blog) => ({
      url: `${baseUrl}/blog/${blog.slug || blog.id}`,
      lastModified: blog.publishDate && !Number.isNaN(Date.parse(blog.publishDate))
        ? new Date(blog.publishDate)
        : new Date(),
      changeFrequency: "weekly",
      priority: 0.85,
    }));

  // Dynamic Landing Page Routes
  const landingRoutes: MetadataRoute.Sitemap = getAllLandingPages().map((lp) => ({
    url: `${baseUrl}/landing/${lp.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: 0.85,
  }));

  try {
    const { data: products, error: prodErr } = await supabase
      .from("products")
      .select("id, created_at")
      .eq("status", "published");

    if (prodErr) {
      console.error("Sitemap products query error:", prodErr.message);
    }

    if (products && products.length > 0) {
      const productRoutes: MetadataRoute.Sitemap = products.map((product) => ({
        url: `${baseUrl}/product/${product.id}`,
        lastModified: product.created_at
          ? new Date(product.created_at)
          : new Date(),
        changeFrequency: "weekly",
        priority: 0.8,
      }));

      return [...staticRoutes, ...blogRoutes, ...landingRoutes, ...productRoutes];
    }
  } catch (error) {
    console.error("Error generating dynamic sitemap:", error);
  }

  return [...staticRoutes, ...blogRoutes, ...landingRoutes];
}
