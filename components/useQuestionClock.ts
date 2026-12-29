import { useEffect } from "react";
import { assignmentDeadline } from "@/lib/queue";
import type { AppState } from "@/lib/types";

// Only the server can finish a task. On a worker timeout, ask it to hand off
// the question instead of expiring the asker's message in the browser.
export function useQuestionClock(state: AppState | null, refresh: () => Promise<void>) {
  const cutoff = state?.questions.reduce((first, q) => Math.min(first, assignmentDeadline(q)), Infinity);
  useEffect(() => {
    if (cutoff === undefined || !Number.isFinite(cutoff)) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) void refresh();
    }, Math.max(0, cutoff - Date.now()) + 200);
    return () => window.clearTimeout(timer);
  }, [cutoff, refresh]);
}
