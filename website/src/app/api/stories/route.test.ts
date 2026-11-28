import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/stories", () => ({
  filterStories: vi.fn().mockResolvedValue([]),
  submitStory: vi.fn().mockResolvedValue(42),
}));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1"), createRateLimiter: vi.fn(() => () => false) }));
vi.mock("@/lib/posthog-server", () => ({ captureServerEvent: vi.fn() }));

import { GET, POST } from "./route";
import { filterStories, submitStory } from "@/lib/stories";

const baseBody = {
  author_name: "Иван",
  quote: "Всё получилось",
  body: "Длинный текст истории",
  product_slug: "cozy-shelter",
  city: "Минск",
  country: "BY",
};

function makeRequest(method: string, body?: unknown, search?: string): NextRequest {
  return new NextRequest(`http://localhost/api/stories${search ?? ""}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
  });
}

describe("GET /api/stories", () => {
  beforeEach(() => vi.clearAllMocks());

  it("calls filterStories with no filters when no params", async () => {
    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    expect(filterStories).toHaveBeenCalledWith({ product_slug: undefined, country: undefined });
  });

  it("normalizes an ISO country filter", async () => {
    await GET(makeRequest("GET", undefined, "?product_slug=cozy-shelter&country=by"));
    expect(filterStories).toHaveBeenCalledWith({ product_slug: "cozy-shelter", country: "BY" });
  });

  it("rejects malformed country filters", async () => {
    expect((await GET(makeRequest("GET", undefined, "?country=BEL"))).status).toBe(400);
  });
});

describe("POST /api/stories", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects missing required data before writing", async () => {
    const { author_name: _, ...noName } = baseBody;
    const res = await POST(makeRequest("POST", noName));
    expect(res.status).toBe(400);
    expect(submitStory).not.toHaveBeenCalled();
  });

  it("rejects non-object and invalid coordinate input", async () => {
    expect((await POST(makeRequest("POST", null))).status).toBe(400);
    expect((await POST(makeRequest("POST", { ...baseBody, lat: 999, lng: 27 }))).status).toBe(400);
    expect(submitStory).not.toHaveBeenCalled();
  });

  it("rejects unknown products and unsafe photo hosts", async () => {
    expect((await POST(makeRequest("POST", { ...baseBody, product_slug: "unknown" }))).status).toBe(400);
    expect((await POST(makeRequest("POST", { ...baseBody, photo_url: "https://example.test/photo.jpg" }))).status).toBe(400);
  });

  it("writes a valid submission and never includes Telegram in its public response", async () => {
    const res = await POST(makeRequest("POST", { ...baseBody, telegram: "@private" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 42 });
    expect(vi.mocked(submitStory).mock.calls[0][0].telegram).toBe("@private");
  });

  it("offsets valid coordinates by a finite distance", async () => {
    const res = await POST(makeRequest("POST", { ...baseBody, lat: 53.9, lng: 27.5 }));
    expect(res.status).toBe(201);
    const submitted = vi.mocked(submitStory).mock.calls[0][0];
    expect(submitted.lat).not.toBe(53.9);
    expect(submitted.lng).not.toBe(27.5);
    expect(Number.isFinite(submitted.lat)).toBe(true);
    expect(Number.isFinite(submitted.lng)).toBe(true);
  });
});