"use client";

import { useCallback, useRef, useState } from "react";
import type { ReplyPreference } from "@/lib/types";
import { mediaMode, promptLabel, type Attachment } from "@/lib/messages";
import type { Act } from "./useActions";

export type ChatDraft = { recipient?: string; text: string; preference: ReplyPreference; level: number; file?: Attachment };

type Entry = {
  draft: ChatDraft;
  sending?: boolean;
  failed?: ChatDraft;
};

type Session = {
  key: number;
  roomId: string | null;
  questionId?: string;
  localKeys: Record<string, string>;
  entries: Record<string, Entry>;
};

const blank: ChatDraft = { text: "", preference: "any", level: 3 };
const initial: Session = { key: 0, roomId: null, localKeys: {}, entries: {} };
const start = "new";

// A draft belongs to a conversation, not to the mounted tab. Replacing a
// temporary room ID must never navigate away from a subsequently opened chat.
export function useChatSession() {
  const [session, setSession] = useState(initial);
  const serial = useRef(0);
  const scope = useRef(0);
  const key = session.roomId ?? start;
  const entry = session.entries[key];
  const draft = entry?.draft ?? blank;

  const reset = useCallback(() => {
    scope.current++;
    setSession((s) => ({ ...initial, key: s.key + 1 }));
  }, []);

  const select = useCallback((roomId: string | null, questionId?: string, recipient?: string | null) => {
    setSession((s) => {
      const entries = { ...s.entries };
      if (roomId === null && !s.roomId) delete entries[start];
      // Reopening a direct chat must not silently switch the next send to a stranger.
      if (roomId && recipient && !entries[roomId]) entries[roomId] = { draft: { ...blank, recipient } };
      return { roomId, key: s.key + 1, questionId, entries, localKeys: {} };
    });
  }, []);

  function edit(patch: Partial<ChatDraft>) {
    setSession((s) => {
      const entry = s.entries[key];
      const draft = { ...(entry?.draft ?? blank), ...patch };
      return { ...s, entries: { ...s.entries, [key]: { ...entry, draft } } };
    });
  }

  function recover() {
    setSession((s) => {
      const entry = s.entries[key];
      if (!entry?.failed) return s;
      const next = { ...entry, draft: entry.failed, failed: entry.draft.text || entry.draft.file ? entry.draft : undefined };
      return { ...s, entries: { ...s.entries, [key]: next } };
    });
  }

  async function send(act: Act, context: string[]) {
    const text = promptLabel(draft.text, draft.file);
    if (!text || entry?.sending) return;
    const epoch = scope.current;
    const localId = "sending:" + ++serial.current;
    const roomId = session.roomId ?? localId;
    // Preferences and attachments belong to this turn only.
    const nextDraft: ChatDraft = { text: "", preference: "any", level: draft.level, recipient: draft.recipient };
    setSession((s) => {
      const entries = { ...s.entries };
      delete entries[key];
      entries[roomId] = { draft: nextDraft, failed: entry?.failed, sending: true };
      return { ...s, roomId, questionId: undefined, entries };
    });

    try {
      const result = await act("ask", {
        ...draft.file, text, mode: mediaMode(draft.file), preference: draft.preference,
        level: draft.level, recipient: draft.recipient, roomId: session.roomId, newRoom: !session.roomId,
        context, localId,
      }) as { roomId: string; questionId: string };
      if (scope.current !== epoch) return;
      setSession((s) => {
        const entries = { ...s.entries };
        const current = entries[roomId];
        delete entries[roomId];
        entries[result.roomId] = { ...current, sending: false };
        const localKeys = { ...s.localKeys, [result.questionId]: localId };
        return { ...s, entries, localKeys, roomId: s.roomId === roomId ? result.roomId : s.roomId };
      });
    } catch {
      if (scope.current !== epoch) return;
      setSession((s) => {
        const entries = { ...s.entries };
        const current = entries[roomId];
        delete entries[roomId];
        const newer = entries[key] ?? current;
        entries[key] = newer && newer.draft !== nextDraft
          ? { draft: newer.draft, failed: draft }
          : { draft, failed: current?.failed };
        return { ...s, entries, roomId: s.roomId === roomId ? session.roomId : s.roomId };
      });
    }
  }

  return {
    key: session.key, roomId: session.roomId, questionId: session.questionId, localKeys: session.localKeys,
    draft, sending: !!entry?.sending, failed: entry?.failed, edit, recover, send, reset, select,
  };
}
