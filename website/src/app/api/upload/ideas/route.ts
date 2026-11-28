import { NextRequest, NextResponse } from "next/server";
import { detectMimeType } from "@/lib/mime-check";
import { getClientIp, createRateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_BYTES = 4 * 1024 * 1024;
const rateLimiter = createRateLimiter(5, 60_000);

export async function POST(req: NextRequest) {
  const userkey = process.env.VGY_ADDITIONAL_API;
  if (!userkey) return NextResponse.json({ error: "Upload not configured" }, { status: 503 });
  if (rateLimiter(getClientIp(req))) return NextResponse.json({ error: "Too many uploads. Try again in a minute." }, { status: 429, headers: { "Retry-After": "60" } });

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 64 * 1024) return NextResponse.json({ error: "Файл больше 4 МБ" }, { status: 413 });

  let file: File;
  try {
    const incoming = await req.formData();
    const candidate = incoming.get("file");
    if (!candidate || typeof candidate === "string") return NextResponse.json({ error: "No file provided" }, { status: 400 });
    file = candidate;
  } catch {
    return NextResponse.json({ error: "Invalid upload" }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_BYTES) return NextResponse.json({ error: "Файл больше 4 МБ" }, { status: 413 });
  const detectedMime = await detectMimeType(file);
  if (!detectedMime || !ALLOWED_TYPES.includes(detectedMime)) return NextResponse.json({ error: "Допустимые форматы: JPG, PNG, WEBP, GIF" }, { status: 400 });

  const body = new FormData();
  body.append("file", file);
  body.append("userkey", userkey);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const vgy = await fetch("https://vgy.me/upload", { method: "POST", body, signal: controller.signal });
    if (!vgy.ok) return NextResponse.json({ error: "Ошибка загрузки на хостинг" }, { status: 502 });
    const data: unknown = await vgy.json();
    const image = typeof data === "object" && data !== null ? (data as { image?: unknown; error?: unknown }).image : undefined;
    if (typeof image !== "string" || !(image.startsWith("https://i.vgy.me/"))) return NextResponse.json({ error: "Ошибка загрузки на хостинг" }, { status: 502 });
    return NextResponse.json({ url: image });
  } catch (error) {
    console.error("[/api/upload/ideas] VGY unavailable", error);
    return NextResponse.json({ error: "Ошибка загрузки на хостинг" }, { status: 502 });
  } finally { clearTimeout(timeout); }
}