import { NextRequest, NextResponse } from "next/server";
import { filterStories, submitStory, type StorySubmission } from "@/lib/stories";
import { getClientIp, createRateLimiter } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { captureServerEvent } from "@/lib/posthog-server";
import { getProduct } from "@/data/products";

const rateLimiter = createRateLimiter(5, 60_000);
const MAX_BODY_BYTES = 50_000;

const FIELD_LIMITS = {
  author_name: 100,
  quote: 300,
  body: 1000,
  product_slug: 100,
  city: 100,
  country: 2,
  telegram: 50,
  photo_url: 300,
  installed_date: 10,
} as const;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(body: JsonRecord, field: keyof typeof FIELD_LIMITS): string | undefined {
  const value = body[field];
  if (value == null || value === "") return undefined;
  if (typeof value !== "string") throw new Error(`Invalid field: ${field}`);
  const trimmed = value.trim();
  if (trimmed.length > FIELD_LIMITS[field]) throw new Error(`Field too long: ${field}`);
  return trimmed || undefined;
}

function requiredString(body: JsonRecord, field: keyof typeof FIELD_LIMITS): string {
  const value = optionalString(body, field);
  if (!value) throw new Error(`Missing field: ${field}`);
  return value;
}

function optionalCoordinate(body: JsonRecord, field: "lat" | "lng", min: number, max: number): number | undefined {
  const value = body[field];
  if (value == null || value === "") return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid field: ${field}`);
  }
  return value;
}

function parseStory(body: JsonRecord): StorySubmission {
  const author_name = requiredString(body, "author_name");
  const quote = requiredString(body, "quote");
  const story = requiredString(body, "body");
  const product_slug = requiredString(body, "product_slug");
  const city = requiredString(body, "city");
  const country = requiredString(body, "country").toUpperCase();
  const telegram = optionalString(body, "telegram");
  const photo_url = optionalString(body, "photo_url");
  const installed_date = optionalString(body, "installed_date");
  const lat = optionalCoordinate(body, "lat", -90, 90);
  const lng = optionalCoordinate(body, "lng", -180, 180);

  if (!getProduct(product_slug)) throw new Error("Invalid field: product_slug");
  if (!/^[A-Z]{2}$/.test(country)) throw new Error("Invalid field: country");
  if ((lat == null) !== (lng == null)) throw new Error("Coordinates must be sent together");
  if (installed_date && (!/^\d{4}-\d{2}-\d{2}$/.test(installed_date) || Number.isNaN(Date.parse(`${installed_date}T00:00:00Z`)))) {
    throw new Error("Invalid field: installed_date");
  }
  if (photo_url) {
    try {
      const url = new URL(photo_url);
      if (url.protocol !== "https:" || url.hostname !== "i.vgy.me") throw new Error();
    } catch {
      throw new Error("Invalid photo_url domain");
    }
  }

  return { author_name, telegram, quote, body: story, photo_url, installed_date, product_slug, city, country, lat, lng };
}

/** GET /api/stories?product_slug=cozy-shelter&country=BY */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const product_slug = searchParams.get("product_slug") ?? undefined;
  const countryParam = searchParams.get("country");
  const country = countryParam && /^[A-Za-z]{2}$/.test(countryParam) ? countryParam.toUpperCase() : undefined;

  if (countryParam && !country) {
    return NextResponse.json({ error: "Invalid country" }, { status: 400 });
  }

  try {
    const stories = await filterStories({ product_slug, country });
    return NextResponse.json(stories);
  } catch (err) {
    console.error("[/api/stories GET]", err);
    return NextResponse.json({ error: "Failed to load stories" }, { status: 500 });
  }
}

/** POST /api/stories — accepts a new pending submission. */
export async function POST(req: NextRequest) {
  if (rateLimiter(getClientIp(req))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request too large" }, { status: 413 });
  }

  let body: JsonRecord;
  try {
    const value: unknown = await req.json();
    if (!isRecord(value)) throw new Error("Invalid JSON body");
    body = value;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const token = typeof body["cf-turnstile-response"] === "string" ? body["cf-turnstile-response"] : "";
  try {
    const verification = await verifyTurnstileToken(token);
    if (!verification.success) return NextResponse.json({ error: "Bot verification failed" }, { status: 403 });
  } catch (error) {
    console.error("[/api/stories CAPTCHA]", error);
    return NextResponse.json({ error: "Bot verification unavailable" }, { status: 503 });
  }

  let submission: StorySubmission;
  try {
    submission = parseStory(body);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid submission" }, { status: 400 });
  }

  if (submission.lat != null && submission.lng != null) {
    const buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    const angle = (buf[0] / 0xffff_ffff) * 2 * Math.PI;
    const distance = 500 + (buf[1] / 0xffff_ffff) * 500;
    const latRad = submission.lat * (Math.PI / 180);
    submission.lat += (distance / 111_000) * Math.cos(angle);
    submission.lng += (distance / (111_000 * Math.max(Math.abs(Math.cos(latRad)), 0.001))) * Math.sin(angle);
  }

  try {
    const id = await submitStory(submission);
    captureServerEvent("story_created", {
      product_slug: submission.product_slug,
      country: submission.country,
      has_photo: Boolean(submission.photo_url),
      has_location: submission.lat != null,
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    console.error("[/api/stories POST]", err);
    return NextResponse.json({ error: "Failed to submit story" }, { status: 500 });
  }
}