import { NextRequest, NextResponse } from "next/server";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { captureServerEvent } from "@/lib/posthog-server";
import { getProduct } from "@/data/products";
import { getClientIp, createRateLimiter } from "@/lib/rate-limit";

const MAILERLITE_API_KEY = process.env.MAILERLITE_API ?? "";
const MAILERLITE_GROUP_ID = process.env.MAILERLITE_GROUP_ID ?? "";
const rateLimiter = createRateLimiter(5, 60_000);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  if (!MAILERLITE_API_KEY) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  if (rateLimiter(getClientIp(req))) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });

  let body: Record<string, unknown>;
  try {
    const value: unknown = await req.json();
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
    body = value as Record<string, unknown>;
  } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const productSlug = typeof body.productSlug === "string" ? body.productSlug : undefined;
  const token = typeof body["cf-turnstile-response"] === "string" ? body["cf-turnstile-response"] : "";
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return NextResponse.json({ error: "Invalid email" }, { status: 422 });
  if (productSlug && !getProduct(productSlug)) return NextResponse.json({ error: "Invalid product" }, { status: 400 });

  try {
    if (!(await verifyTurnstileToken(token)).success) return NextResponse.json({ error: "Bot verification failed" }, { status: 403 });
  } catch (error) {
    console.error("[/api/notify-subscribe CAPTCHA]", error);
    return NextResponse.json({ error: "Bot verification unavailable" }, { status: 503 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch("https://connect.mailerlite.com/api/subscribers", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${MAILERLITE_API_KEY}` },
      body: JSON.stringify({ email, fields: productSlug ? { product_interest: productSlug } : {}, groups: MAILERLITE_GROUP_ID ? [MAILERLITE_GROUP_ID] : [], status: "active" }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.error("[notify-subscribe] MailerLite status", res.status);
      return NextResponse.json({ error: "Subscription failed" }, { status: 502 });
    }
  } catch (error) {
    console.error("[notify-subscribe] MailerLite unavailable", error);
    return NextResponse.json({ error: "Subscription failed" }, { status: 502 });
  } finally { clearTimeout(timeout); }

  captureServerEvent("notification_subscribed", { product_slug: productSlug ?? null });
  return NextResponse.json({ ok: true });
}