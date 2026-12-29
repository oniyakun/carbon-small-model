"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowLeft, ChevronRight, MessageCircle } from "lucide-react";
import { MODES } from "@/lib/config";
import type { FollowUp, MyAnswerSummary, NotificationRecord, QuestionRecord } from "@/lib/types";
import { formatDate, getFollowUp } from "@/lib/utils";
import { AnswerImage } from "./AnswerTools";
import { LockedMessage, PromptMedia } from "./MessageTools";
import { preferenceText, promptCaption } from "@/lib/messages";
import { EmptyState, Loading, PageIntro, SearchBox, type Act } from "./SecondaryUi";
import "./secondary.css";

interface AnswerPage {
  items: MyAnswerSummary[];
  nextOffset: number | null;
}

async function readAction<T>(action: string, payload: Record<string, unknown>, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }), signal,
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "读取失败");
  return result.data as T;
}

type Selection = Pick<FollowUp, "answerId" | "questionId"> & Partial<Pick<FollowUp, "notificationId" | "unread">>;

function Conversation({ selected, deviceId, onBack, act }: {
  selected: Selection;
  act: Act;
  deviceId: string;
  onBack: () => void;
}) {
  const [turns, setTurns] = useState<QuestionRecord[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const focus = useRef<HTMLElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    back.current?.closest(".view-scroll")?.scrollTo({ top: 0 });
    const controller = new AbortController();
    void readAction<QuestionRecord[]>("my_answer_conversation", { answerId: selected.answerId }, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setTurns(data); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message || "读取失败"); });
    return () => controller.abort();
  }, [selected, retry]);

  useEffect(() => {
    if (!turns || !focus.current || opened.current) return;
    opened.current = true;
    focus.current.scrollIntoView({ block: selected.notificationId ? "center" : "nearest" });
    if (selected.notificationId && selected.unread) {
      void act("notif_read", { id: selected.notificationId }).catch(() => undefined);
    }
  }, [turns, selected, act]);

  return (
    <>
      <button type="button" ref={back} className="sec-back" onClick={onBack}>
        <ArrowLeft size={17} /> 我的回答
      </button>
      <h1 className="sr-only">完整对话记录</h1>
      {error ? <p role="alert">{error} <button type="button" className="ghost-btn small"
        onClick={() => { setError(""); setRetry((n) => n + 1); }}>重试</button></p>
        : !turns ? <Loading>正在读取对话…</Loading>
        : <WorkerTranscript turns={turns} deviceId={deviceId} focus={focus} targetId={selected.questionId} />}
    </>
  );
}

export function WorkerTranscript({ turns, deviceId, focus, targetId, replying }: {
  turns: QuestionRecord[];
  deviceId: string;
  focus?: RefObject<HTMLElement | null>;
  targetId?: string;
  replying?: string;
}) {
  return <div className="message-list my-conversation">
    {turns.map((turn, index) => {
      const answer = turn.answer;
      const mine = answer?.worker_device_id === deviceId;
      const target = turn.id === targetId;
      const previous = turns[index - 1]?.answer;
      const followsMine = previous?.worker_device_id === deviceId &&
        Date.parse(previous.created_at) <= Date.parse(turn.created_at);
      return (
        <article key={turn.id} ref={target ? focus : null} className="chat-turn">
          {followsMine && (
            <div className="answer-follow-up" data-target={target}>对方的后续</div>
          )}
          <div className="message-user" data-mine="false">
            <PromptMedia message={turn} conceal />
            {promptCaption(turn) && <div className="user-bubble">{promptCaption(turn)}</div>}
            <div className="mode-chip">
              {preferenceText(turn, true)} · <time dateTime={turn.created_at}>{formatDate(turn.created_at)}</time>
            </div>
          </div>
          {answer ? <div className="answer-block" data-mine={mine}>
            <div className="answer-meta">
              <strong>{mine ? "我的回答" : answer.worker_name}</strong>
              <time dateTime={answer.created_at}>{formatDate(answer.created_at)}</time>
            </div>
            {(answer.text || answer.speech_text) && <p className="answer-text">{answer.text || answer.speech_text}</p>}
            {answer.media_locked && <LockedMessage />}
            {answer.image_url && <div className="answer-media">
              <AnswerImage src={answer.image_url} alt="回答图片" blur={answer.blur} />
            </div>}
            {answer.audio_url && <div className="chat-audio-card">
              <audio controls src={answer.audio_url} preload="metadata" aria-label="语音回答" />
            </div>}
          </div> : turn.id === replying ? null : <p className="sec-muted-note">{turn.status === "cancelled" ? "提问者已取消" :
            turn.status === "expired" ? "问题已结束" : "等待回答"}</p>}
        </article>
      );
    })}
  </div>;
}

export function MyAnswersView({ deviceId, answered, initialTarget, notifications, act }: {
  deviceId: string;
  answered: number;
  initialTarget: FollowUp | null;
  notifications: NotificationRecord[];
  act: Act;
}) {
  const [items, setItems] = useState<MyAnswerSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [selected, setSelected] = useState<Selection | null>(initialTarget);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState({ start: 0 });
  const lastSelected = useRef<HTMLButtonElement | null>(null);
  const scrollTop = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    void readAction<AnswerPage>("my_answers", { offset: offset.start }, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setItems((previous) => {
          const entries = new Map(previous.map((item) => [item.answer_id, item]));
          for (const item of page.items) entries.set(item.answer_id, item);
          return Array.from(entries.values());
        });
        setNext(page.nextOffset);
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message || "读取失败"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offset, answered]);

  useEffect(() => {
    if (selected || !lastSelected.current) return;
    lastSelected.current.closest(".view-scroll")?.scrollTo({ top: scrollTop.current });
    lastSelected.current.focus({ preventScroll: true });
    lastSelected.current = null;
  }, [selected]);

  const followUps = new Map<string, FollowUp>();
  for (const item of notifications) {
    const follow = getFollowUp(item);
    if (follow && !followUps.has(follow.answerId)) followUps.set(follow.answerId, follow);
  }
  const current = selected && followUps.get(selected.answerId);
  const needle = query.trim().toLowerCase();
  const filtered = items.filter((item) =>
    `${item.question_text} ${item.answer_text}`.toLowerCase().includes(needle));

  return (
    <section className="view-page sec-page my-answers-page">
      <div hidden={!!selected}>
        <PageIntro title="我的回答" description="在这里翻翻你答过的题，点开就能看完整对话。" />
        <SearchBox query={query} onChange={setQuery} placeholder={next === null ? "搜索问题或回答" : "搜索已加载的问题或回答"} />
        <div className="sec-stack">
          {filtered.map((item) => (
            <button type="button" key={item.answer_id} className="my-answer-entry" onClick={(event) => {
              lastSelected.current = event.currentTarget;
              scrollTop.current = event.currentTarget.closest(".view-scroll")?.scrollTop ?? 0;
              setSelected(followUps.get(item.answer_id) ?? { answerId: item.answer_id, questionId: item.question_id });
            }}>
              <span>
                <strong>{item.question_text}</strong>
                <small>{item.answer_text || `[${MODES[item.mode].shortLabel}回答]`}</small>
              </span>
              <time dateTime={item.created_at}>
                {followUps.get(item.answer_id)?.unread && <span className="follow-up-flag">有后续</span>}
                {formatDate(item.created_at)}
              </time>
              <ChevronRight size={17} aria-hidden />
            </button>
          ))}
        </div>
        {!loading && !error && !filtered.length && <EmptyState icon={<MessageCircle size={24} />}
          title={needle ? "没有匹配的回答" : "还没有回答记录"}
          text={needle ? "试试其他关键词。" : "去工位接一道题吧，答完就能在这里看到它。"} />}
        {loading ? <Loading>正在读取回答…</Loading> : <>
          {error && <p role="alert">{error}</p>}
          {(error || next !== null) && <button type="button" className="ghost-btn small sec-more"
            onClick={() => { setError(""); setLoading(true); setOffset({ start: next ?? 0 }); }}>
            {error ? "重试" : "加载更多"}
          </button>}
        </>}
      </div>
      {current?.unread && current.notificationId !== selected?.notificationId && (
        <button type="button" className="follow-up-jump" onClick={() => setSelected(current)}>
          有新后续，点击查看 <ChevronRight size={14} />
        </button>
      )}
      {selected && <Conversation key={selected.questionId} selected={selected} deviceId={deviceId}
        act={act} onBack={() => setSelected(null)} />}
    </section>
  );
}
