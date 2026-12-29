"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import type { AppState, QuestionRecord } from "@/lib/types";
import { appendHistory } from "@/lib/queue";
import type { Act } from "./useActions";

type Page = { questions: QuestionRecord[]; more: boolean };

export function useChatArchive(state: AppState | null, act: Act, setSnapshot: Dispatch<SetStateAction<AppState | null>>) {
  const [busy, setBusy] = useState(false);
  const more = state?.archive?.more ?? state?.moreQuestions;
  const device = state?.device.id;

  function merge(page: Page, paging: boolean) {
    setSnapshot(base => base && base.device.id === device && base.device.adult === state?.device.adult &&
      base.device.restricted === state.device.restricted
      ? appendHistory(base, page.questions, paging ? page.more : undefined) : base);
  }

  async function load() {
    const cursor = state?.archive?.cursor ?? state?.feedCursor ?? state?.questions.at(-1)?.id;
    if (!cursor || !device || busy || !more || cursor.startsWith("sending:")) return;
    setBusy(true);
    try {
      const page = await act("older_questions", { cursor }) as Page;
      merge(page, true);
    } catch {
      // The shared action handler displays the error.
    } finally {
      setBusy(false);
    }
  }

  async function locate(questionId: string) {
    const question = state?.questions.find(q => q.id === questionId);
    if (question?.answer) return question.room_id;
    const page = await act("answer_room", { questionId }) as Page;
    merge(page, false);
    return page.questions.find(q => q.id === questionId)?.room_id;
  }
  return { older: more ? { load, busy } : undefined, locate };
}
