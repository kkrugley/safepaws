import { NextRequest, NextResponse } from "next/server";
import { submitIdea, type IdeaSubmission } from "@/lib/ideas";
import { getClientIp, createRateLimiter } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { captureServerEvent } from "@/lib/posthog-server";

const rateLimiter = createRateLimiter(5, 60_000);
const MAX_BODY_BYTES = 50_000;
const CATEGORIES = new Set(["new-product", "improvement", "other"]);
const LIMITS = { author_name: 100, telegram: 50, title: 200, description: 2000, category: 30, photo_url: 300 } as const;
type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord { return typeof value === "object" && value !== null && !Array.isArray(value); }
function string(body: JsonRecord, field: keyof typeof LIMITS, required = false): string | undefined {
  const value = body[field];
  if (value == null || value === "") {
    if (required) throw new Error(`Missing field: ${field}`);
    return undefined;
  }
  if (typeof value !== "string") throw new Error(`Invalid field: ${field}`);
  const trimmed = value.trim();
  if (!trimmed && required) throw new Error(`Missing field: ${field}`);
  if (trimmed.length > LIMITS[field]) throw new Error(`Field too long: ${field}`);
  return trimmed || undefined;
}

export async function POST(req: NextRequest) {
  if (rateLimiter(getClientIp(req))) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) return NextResponse.json({ error: "Request too large" }, { status: 413 });

  let body: JsonRecord;
  try {
    const value: unknown = await req.json();
    if (!isRecord(value)) throw new Error();
    body = value;
  } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const token = typeof body["cf-turnstile-response"] === "string" ? body["cf-turnstile-response"] : "";
  try {
    if (!(await verifyTurnstileToken(token)).success) return NextResponse.json({ error: "Bot verification failed" }, { status: 403 });
  } catch (error) {
    console.error("[/api/ideas CAPTCHA]", error);
    return NextResponse.json({ error: "Bot verification unavailable" }, { status: 503 });
  }

  let submission: IdeaSubmission;
  try {
    const category = string(body, "category");
    const photo_url = string(body, "photo_url");
    if (category && !CATEGORIES.has(category)) throw new Error("Invalid field: category");
    if (photo_url) {
      const url = new URL(photo_url);
      if (url.protocol !== "https:" || url.hostname !== "i.vgy.me") throw new Error("Invalid photo_url domain");
    }
    submission = { author_name: string(body, "author_name", true)!, telegram: string(body, "telegram"), title: string(body, "title", true)!, description: string(body, "description", true)!, category, photo_url };
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid submission" }, { status: 400 }); }

  try {
    const id = await submitIdea(submission);
    captureServerEvent("idea_created", { category: submission.category, has_photo: Boolean(submission.photo_url) });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    console.error("[/api/ideas POST]", error);
    return NextResponse.json({ error: "Failed to submit idea" }, { status: 500 });
  }
}