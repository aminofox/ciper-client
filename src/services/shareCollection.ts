import { serializeCollection } from "@/services/importExport";
import type { Collection } from "@/types/request";

export async function shareCollectionSnapshot(input: {
  relayUrl: string;
  collection: Collection;
  permission: "view-only" | "edit";
}): Promise<string> {
  if (!input.relayUrl.trim()) {
    throw new Error("Relay URL is required before creating a share link.");
  }

  const response = await fetch(input.relayUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      permission: input.permission,
      snapshot: JSON.parse(serializeCollection(input.collection)),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || data.message || "Failed to create share link.");
  }

  return data.shortUrl || data.shareUrl || data.url;
}
