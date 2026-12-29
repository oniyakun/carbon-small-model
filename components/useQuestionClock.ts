import { useEffect, useMemo, useState } from "react";
import { expirePending, questionCutoff } from "@/lib/queue";
import type { AppState } from "@/lib/types";

// Keep one alarm for the nearest deadline, even when multiple rooms are waiting.
// A missed Realtime event or a failed state refresh must not leave a spinner running.
export function useQuestionClock(state: AppState | null, refresh: () => Promise<void>) {
  const [now, setNow] = useState(Date.now);
  const questions = state?.questions;
  const timed = useMemo(() => questions && expirePending(questions, now), [questions, now]);
  const cutoff = timed?.reduce((first, q) => Math.min(first, questionCutoff(q)), Infinity);
  useEffect(() => {
    if (cutoff === undefined || !Number.isFinite(cutoff)) return;
    function check() {
      const time = Date.now();
      setNow(time);
      if (time >= cutoff! && !document.hidden) void refresh();
    }
    const timer = window.setTimeout(check, Math.max(0, cutoff - Date.now()) + 20);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [cutoff, refresh]);
  return state && timed && timed !== questions ? { ...state, questions: timed } : state;
}
