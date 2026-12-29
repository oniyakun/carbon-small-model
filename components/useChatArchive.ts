"use client";

import { useState } from "react";
import type { AppState, QuestionRecord } from "@/lib/types";
import type { Act } from "./useActions";

type Older = { device: string; questions: QuestionRecord[]; more: boolean; media: boolean };

// Read older history only on demand. Live state always takes precedence over cached rows.
export function useChatArchive(current: AppState | null, act: Act) {
  const [saved, setSaved] = useState<Older>();
  const [busy, setBusy] = useState(false);
  const device = current?.device.id;
  const media = !!current?.device.adult && !current.device.restricted;
  const archive = current && saved?.device === device && current.moreQuestions && media === saved?.media
    ? saved : undefined;
  const ids = new Set(current?.questions.map(q => q.id));
  const state = current && archive ? { ...current,
    questions: current.questions.concat(archive.questions.filter(q => !ids.has(q.id))),
  } : current;
  const more = archive ? archive.more : current?.moreQuestions;
  async function load() {
    const cursor = state?.questions.at(-1)?.id;
    if (!cursor || !state || !device || busy || !more || cursor.startsWith("sending:")) return;
    setBusy(true);
    try {
      const page = await act("older_questions", { cursor }) as Pick<Older, "questions" | "more">;
      setSaved({ device, media, more: page.more, questions: [...state.questions.filter(q => !q.id.startsWith("sending:")), ...page.questions] });
    } catch {
      // useActions displays the failure and the cursor remains unchanged.
    } finally {
      setBusy(false);
    }
  }
  return { state, older: more ? { load, busy } : undefined };
}
