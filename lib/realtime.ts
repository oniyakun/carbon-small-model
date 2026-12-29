import { createAdminClient } from "./supabase/admin";

export const REALTIME_TOPIC = "carbon-small-model:refresh";

export async function broadcastRefresh() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            topic: REALTIME_TOPIC,
            event: "refresh",
            payload: { at: Date.now() },
          },
        ],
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
