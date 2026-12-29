"use client";

import { useEffect, useRef, useState } from "react";
import { PRESENCE_TOPIC } from "@/lib/realtime-topics";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import type { AppState } from "@/lib/types";

type Activity = { working: boolean; waiting: boolean };
type Peers = AppState["online"] & { key: string };

function joinLobby(key: string, activity: () => Activity, update: (counts: Peers | null) => void) {
  const client = getBrowserSupabase();
  const channel = client.channel(PRESENCE_TOPIC, { config: { presence: { key } } });
  let active = true;
  let connected = false;
  let tracked = false;
  let retry: number | undefined;

  // Idle readers only listen. A change publishes two flags, never user IDs,
  // names, messages or the number of questions submitted by an individual.
  function publish() {
    window.clearTimeout(retry);
    if (!active || !connected) return;
    const next = activity();
    const present = next.working || next.waiting;
    if (!tracked && !present) return;
    tracked = present;
    const request = present ? channel.track(next) : channel.untrack();
    void request.catch(() => "error").then((status) => {
      if (!active || !connected || status === "ok" || activity() !== next) return;
      tracked = true;
      retry = window.setTimeout(publish, 10_000);
    });
  }

  channel.on("presence", { event: "sync" }, () => {
    if (!active) return;
    let workers = 0;
    let askers = 0;
    for (const [id, tabs] of Object.entries(channel.presenceState<Activity>())) {
      if (id === key) continue;
      if (tabs.some((tab) => tab.working === true)) workers++;
      if (tabs.some((tab) => tab.waiting === true)) askers++;
    }
    update({ key, workers, askers });
  }).subscribe((status) => {
    if (!active) return;
    connected = status === "SUBSCRIBED";
    tracked = false;
    if (connected) publish();
    else update(null);
  });

  return {
    publish,
    leave() {
      active = false;
      window.clearTimeout(retry);
      return client.removeChannel(channel);
    },
  };
}

export function useLiveCounts(snapshot: AppState | null, state: AppState | null, visible: boolean) {
  const key = snapshot?.presenceKey;
  const working = Boolean(snapshot?.worker.online);
  const waiting = Boolean(state?.questions.some((q) => !q.id.startsWith("sending:") &&
    (q.status === "queued" || q.status === "assigned")));
  const [others, setOthers] = useState<Peers | null>(null);
  const activity = useRef<Activity>({ working, waiting });
  const lobby = useRef<ReturnType<typeof joinLobby> | null>(null);
  const leaving = useRef<Promise<unknown> | undefined>(undefined);

  useEffect(() => {
    activity.current = { working, waiting };
    lobby.current?.publish();
  }, [working, waiting]);

  useEffect(() => {
    if (!visible || !key) return;
    let disposed = false;
    // Supabase reuses channels by topic. Finish leaving before rejoining,
    // including when a tab quickly moves to the background and back.
    void Promise.resolve(leaving.current).then(() => {
      if (disposed) return;
      lobby.current = joinLobby(key, () => activity.current, (next) => {
        setOthers((prev) => prev && next && prev.key === next.key &&
          prev.workers === next.workers && prev.askers === next.askers ? prev : next);
      });
    }).catch(() => { if (!disposed) setOthers(null); });

    return () => {
      disposed = true;
      if (lobby.current) leaving.current = lobby.current.leave().catch(() => undefined);
      lobby.current = null;
    };
  }, [key, visible]);

  if (!state || !visible || !others || others.key !== key) return state?.online;
  // Apply local changes immediately without waiting for the socket echo.
  return {
    workers: others.workers + Number(state.worker.online),
    askers: others.askers + Number(state.questions.some((q) => q.status === "queued" || q.status === "assigned")),
  };
}
