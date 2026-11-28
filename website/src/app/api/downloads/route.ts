import { NextRequest, NextResponse } from "next/server";
import { logDownload } from "@/lib/stats";
import { captureServerEvent } from "@/lib/posthog-server";
import { getAvailableProducts } from "@/data/products";
import { getClientIp, createRateLimiter } from "@/lib/rate-limit";

const rateLimiter = createRateLimiter(20, 60_000);
const DOWNLOADABLE_SLUGS = new Set(getAvailableProducts().filter((product) => product.downloads.length > 0).map((product) => product.slug));

export async function POST(req: NextRequest) {
  if (rateLimiter(getClientIp(req))) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  let value: unknown;
  try { value = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  const productSlug = (value as Record<string, unknown>).product_slug;
  if (typeof productSlug !== "string" || !DOWNLOADABLE_SLUGS.has(productSlug)) return NextResponse.json({ error: "Invalid product_slug" }, { status: 400 });

  try {
    await logDownload(productSlug);
    captureServerEvent("download_recorded", { product_slug: productSlug });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[/api/downloads POST]", error);
    return NextResponse.json({ error: "Failed to record download" }, { status: 500 });
  }
}