import { createAdminClient } from "./supabase/admin";
import { deviceTopic, QUEUE_TOPIC } from "./realtime-topics";

export async function broadcastRefresh(deviceIds: string[], queue = false) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return;
  const topics = [...new Set(deviceIds)].map(deviceTopic);
  if (queue) topics.push(QUEUE_TOPIC);
  if (!topics.length) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: topics.map((topic) => ({
            topic,
            event: "refresh",
            payload: { at: Date.now() },
          })),
      }),
      cache: "no-store",
    });
  } catch {
    // Polling remains the fallback if Realtime Broadcast is unavailable.
  }
}

export async function createServerClientSafe() {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}
