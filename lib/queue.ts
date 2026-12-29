import type { AppState, QuestionRecord } from "./types";

export function isWaiting(q: Pick<QuestionRecord, "status" | "answer">) {
  return !q.answer && (q.status === "queued" || q.status === "assigned");
}

// The first page also includes live questions older than the page boundary.
// They must not advance the history cursor or hide any intervening rows.
export function firstPromptPage<T extends Pick<QuestionRecord, "id" | "status">>(rows: T[]) {
  const recent = rows.slice(0, 60);
  return {
    recent,
    olderPending: rows.slice(60).filter(isWaiting),
    moreQuestions: rows.length > 60,
    feedCursor: recent.at(-1)?.id,
  };
}

export function assignmentDeadline(q: Pick<QuestionRecord, "status" | "deadline">) {
  if (q.status !== "assigned" || !q.deadline) return Infinity;
  const end = Date.parse(q.deadline);
  return Number.isFinite(end) ? end : Infinity;
}

// The newest page can contain a reply to a much older question. Fresh rows
// supersede every copy cached while paging through earlier conversations.
export function keepArchive(previous: AppState | null, next: AppState): AppState {
  if (!previous?.archive || !next.moreQuestions || previous.device.id !== next.device.id ||
      previous.device.adult !== next.device.adult || previous.device.restricted !== next.device.restricted) return next;
  const ids = new Set(next.questions.map(q => q.id));
  const old = previous.questions.filter(q => !ids.has(q.id) && !isWaiting(q));
  return { ...next, questions: next.questions.concat(old), archive: previous.archive };
}

export function appendHistory(base: AppState, rows: QuestionRecord[], more?: boolean): AppState {
  const ids = new Set(base.questions.map(q => q.id));
  const finished = new Map(rows.filter(q => q.answer || q.status === "cancelled").map(q => [q.id, q]));
  const current = base.questions.map(q => isWaiting(q) ? finished.get(q.id) ?? q : q);
  const cursor = base.archive?.cursor ?? base.feedCursor ?? base.questions.at(-1)?.id;
  return { ...base,
    questions: current.concat(rows.filter(q => !ids.has(q.id))),
    archive: { cursor: more === undefined ? cursor : rows.at(-1)?.id, more: more ?? base.archive?.more ?? !!base.moreQuestions },
  };
}
