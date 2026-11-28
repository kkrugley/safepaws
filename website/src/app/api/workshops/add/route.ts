import { NextRequest, NextResponse } from "next/server";
import { getClientIp, createRateLimiter } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { captureServerEvent } from "@/lib/posthog-server";
import { SERVICE_TYPES, submitManualWorkshop, type ServiceType } from "@/lib/workshops";

const rateLimiter = createRateLimiter(5, 60_000);
const MAX_BODY_BYTES = 50_000;
const FIELD_LIMITS = { name: 120, contact: 300, website: 300, comment: 1000, city: 100, country: 2 } as const;
type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord { return typeof value === "object" && value !== null && !Array.isArray(value); }
function text(body: JsonRecord, field: keyof typeof FIELD_LIMITS, required = false): string | undefined {
  const value = body[field];
  if (value == null || value === "") { if (required) throw new Error(`Missing field: ${field}`); return undefined; }
  if (typeof value !== "string") throw new Error(`Invalid field: ${field}`);
  const trimmed = value.trim();
  if (!trimmed && required) throw new Error(`Missing field: ${field}`);
  if (trimmed.length > FIELD_LIMITS[field]) throw new Error(`Field too long: ${field}`);
  return trimmed || undefined;
}
function coordinate(body: JsonRecord, field: "lat" | "lng", min: number, max: number): number | undefined {
  const value = body[field];
  if (value == null || value === "") return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid field: ${field}`);
  return value;
}
function validateUrl(value: string, field: string): void {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`Invalid field: ${field}`);
}

export async function POST(req: NextRequest) {
  if (rateLimiter(getClientIp(req))) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  let body: JsonRecord;
  try { const value: unknown = await req.json(); if (!isRecord(value)) throw new Error(); body = value; } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const token = typeof body["cf-turnstile-response"] === "string" ? body["cf-turnstile-response"] : "";
  try { if (!(await verifyTurnstileToken(token)).success) return NextResponse.json({ error: "Bot verification failed" }, { status: 403 }); } catch (error) { console.error("[/api/workshops/add CAPTCHA]", error); return NextResponse.json({ error: "Bot verification unavailable" }, { status: 503 }); }

  try {
    const name = text(body, "name", true)!;
    const contact = text(body, "contact", true)!;
    const website = text(body, "website");
    const comment = text(body, "comment");
    const city = text(body, "city", true)!;
    const country = text(body, "country")?.toUpperCase();
    const lat = coordinate(body, "lat", -90, 90);
    const lng = coordinate(body, "lng", -180, 180);
    if (country && !/^[A-Z]{2}$/.test(country)) throw new Error("Invalid field: country");
    if ((lat == null) !== (lng == null)) throw new Error("Coordinates must be sent together");
    if (/^https?:\/\//i.test(contact)) validateUrl(contact, "contact");
    if (website) validateUrl(website, "website");
    if (!Array.isArray(body.services) || body.services.length === 0 || body.services.some((service) => typeof service !== "string" || !SERVICE_TYPES.includes(service as ServiceType))) throw new Error("Select at least one valid service");
    const services = [...new Set(body.services as ServiceType[])];
    const id = await submitManualWorkshop({ name, contact, website, services, comment, city, country, lat, lng });
    captureServerEvent("workshop_created", { city, services });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && /^(Missing|Invalid|Field too long|Coordinates|Select)/.test(error.message)) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[/api/workshops/add POST]", error);
    return NextResponse.json({ error: "Failed to submit workshop" }, { status: 500 });
  }
}