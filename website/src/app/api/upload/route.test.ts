import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1"), createRateLimiter: vi.fn(() => () => false) }));

function makeFile(opts: { type?: string; size?: number; name?: string }): File {
  const { type = "image/jpeg", size = 1024, name = "photo.jpg" } = opts;
  const content = new Uint8Array(size);
  if (type === "image/jpeg" && size >= 3) content.set([0xff, 0xd8, 0xff]);
  if (type === "image/png" && size >= 8) content.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new File([content], name, { type });
}

function makeUploadRequest(file: File | null): NextRequest {
  const form = new FormData();
  if (file) form.append("file", file);
  return new NextRequest("http://localhost/api/upload", { method: "POST", body: form });
}

describe("POST /api/upload", () => {
  const originalEnv = process.env.VGY_API;
  beforeEach(() => { process.env.VGY_API = "test-api-key"; });
  afterEach(() => { process.env.VGY_API = originalEnv; vi.restoreAllMocks(); });

  it("returns 503 when VGY_API env is not set", async () => {
    delete process.env.VGY_API;
    const { POST } = await import("./route");
    expect((await POST(makeUploadRequest(makeFile({})))).status).toBe(503);
  });

  it("rejects missing, unsupported, and oversized files", async () => {
    const { POST } = await import("./route");
    expect((await POST(makeUploadRequest(null))).status).toBe(400);
    expect((await POST(makeUploadRequest(makeFile({ type: "text/plain", name: "hack.txt" })))).status).toBe(400);
    expect((await POST(makeUploadRequest(makeFile({ size: 5 * 1024 * 1024 })))).status).toBe(413);
  });

  it("returns a validated VGY URL on successful upload", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ image: "https://i.vgy.me/abc.jpg" }) }));
    const { POST } = await import("./route");
    const res = await POST(makeUploadRequest(makeFile({ size: 500 * 1024 })));
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe("https://i.vgy.me/abc.jpg");
  });

  it("rejects an invalid hosting response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: true }) }));
    const { POST } = await import("./route");
    expect((await POST(makeUploadRequest(makeFile({ type: "image/png", size: 100 })))).status).toBe(502);
  });
});