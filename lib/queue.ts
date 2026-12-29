import type { QuestionRecord } from "./types";

export function queueSeconds(level: number) {
  return [30, 45, 60, 75, 90][level - 1] ?? 60;
}

// Older sessions can contain a 30-minute expiry. Bound it using the original
// send time. Once a worker claims a question only the answer deadline matters.
export function questionCutoff(q: Pick<QuestionRecord, "status" | "created_at" | "thinking_level" | "expires_at" | "deadline">) {
  if (q.status === "assigned" && q.deadline) {
    const answerEnd = Date.parse(q.deadline);
    if (Number.isFinite(answerEnd)) return answerEnd;
  }
  if (q.status !== "queued" && q.status !== "assigned") return Infinity;
  const max = Date.parse(q.created_at) + queueSeconds(q.thinking_level) * 1000;
  const expires = Date.parse(q.expires_at);
  if (!Number.isFinite(max)) return Number.isFinite(expires) ? expires : 0;
  return Number.isFinite(expires) ? Math.min(max, expires) : max;
}

export function expirePending(questions: QuestionRecord[], time: number) {
  if (!questions.some(q => questionCutoff(q) <= time)) return questions;
  return questions.map(q => questionCutoff(q) <= time ? { ...q, status: "expired" as const } : q);
}
