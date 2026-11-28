const WORKER_URL = "https://turnstile-siteverify-safepaws.pkrugley.workers.dev";
const TIMEOUT_MS = 8_000;

export async function verifyTurnstileToken(token: string): Promise<{ success: boolean }> {
  if (!token || token.length > 4096) return { success: false };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      signal: controller.signal,
    });
    if (!res.ok) return { success: false };
    const data: unknown = await res.json();
    return typeof data === "object" && data !== null && (data as { success?: unknown }).success === true
      ? { success: true }
      : { success: false };
  } finally {
    clearTimeout(timeout);
  }
}