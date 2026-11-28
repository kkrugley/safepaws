import { PostHog } from "posthog-node";

let posthogClient: PostHog | null = null;

function getPostHogClient(): PostHog | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token) return null;

  if (!posthogClient) {
    posthogClient = new PostHog(token, {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
      flushAt: 1,
      flushInterval: 0,
    });
  }
  return posthogClient;
}

/** Analytics must never change the result of a user-facing mutation. */
export function captureServerEvent(event: string, properties: Record<string, unknown> = {}): void {
  try {
    getPostHogClient()?.capture({
      distinctId: "anonymous",
      event,
      properties,
    });
  } catch (error) {
    console.warn("[posthog] event was not captured", error);
  }
}