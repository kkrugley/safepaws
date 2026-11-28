import type { Metadata } from "next";
import { pageAlternates } from "@/lib/metadata";
import { getPublishedStories } from "@/lib/stories";
import { StoriesClient } from "./StoriesClient";

// Stories and statistics are refreshed without waiting for a full deployment.
export const revalidate = 60;

export const metadata: Metadata = {
  alternates: pageAlternates("/stories"),
};

export default async function StoriesPage() {
  const initialStories = await getPublishedStories().catch(() => []);
  return <StoriesClient initialStories={initialStories} />;
}
