"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, MessageCircle } from "lucide-react";
import { MODES } from "@/lib/config";
import type { MyAnswerSummary, QuestionRecord } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { AnswerImage } from "./AnswerTools";
import { EmptyState, Loading, PageIntro, SearchBox } from "./SecondaryUi";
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

function Conversation({ selected, deviceId, onBack }: {
  selected: MyAnswerSummary;
  deviceId: string;
  onBack: () => void;
}) {
  const [turns, setTurns] = useState<QuestionRecord[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const focus = useRef<HTMLElement>(null);
  const back = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    back.current?.closest(".view-scroll")?.scrollTo({ top: 0 });
    const controller = new AbortController();
    void readAction<QuestionRecord[]>("my_answer_conversation", { answerId: selected.answer_id }, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setTurns(data); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message || "读取失败"); });
    return () => controller.abort();
  }, [selected, retry]);

  useEffect(() => {
    if (turns) focus.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  return (
    <>
      <button type="button" ref={back} className="sec-back" onClick={onBack}>
        <ArrowLeft size={17} /> 我的回答
      </button>
      <h1 className="sr-only">完整对话记录</h1>
      {error ? <p role="alert">{error} <button type="button" className="ghost-btn small"
        onClick={() => { setError(""); setRetry((n) => n + 1); }}>重试</button></p>
        : !turns ? <Loading>正在读取对话…</Loading>
        : <div className="message-list my-conversation">
          {turns.map((turn) => {
            const answer = turn.answer;
            const mine = answer?.worker_device_id === deviceId;
            return (
              <article key={turn.id} ref={turn.id === selected.question_id ? focus : null} className="chat-turn">
                <div className="message-user">
                  <div className="user-bubble">{turn.text}</div>
                  <div className="mode-chip">
                    {MODES[turn.mode].shortLabel} · <time dateTime={turn.created_at}>{formatDate(turn.created_at)}</time>
                  </div>
                </div>
                {answer ? <div className="answer-block">
                  <div className="answer-meta">
                    <strong>{mine ? "我的回答" : answer.worker_name}</strong>
                    <time dateTime={answer.created_at}>{formatDate(answer.created_at)}</time>
                  </div>
                  {(answer.text || answer.speech_text) && <p className="answer-text">{answer.text || answer.speech_text}</p>}
                  {answer.image_url && <div className="answer-media">
                    <AnswerImage src={answer.image_url} alt="回答图片" blur={answer.blur} />
                  </div>}
                  {answer.audio_url && <div className="chat-audio-card">
                    <audio controls src={answer.audio_url} preload="metadata" aria-label="语音回答" />
                  </div>}
                </div> : <p className="sec-muted-note">{turn.status === "expired" ? "问题已超时" : "等待回答"}</p>}
              </article>
            );
          })}
        </div>}
    </>
  );
}

export function MyAnswersView({ deviceId, answered }: { deviceId: string; answered: number }) {
  const [items, setItems] = useState<MyAnswerSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [selected, setSelected] = useState<MyAnswerSummary | null>(null);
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
              setSelected(item);
            }}>
              <span>
                <strong>{item.question_text}</strong>
                <small>{item.answer_text || `[${MODES[item.mode].shortLabel}回答]`}</small>
              </span>
              <time dateTime={item.created_at}>{formatDate(item.created_at)}</time>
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
      {selected && <Conversation selected={selected} deviceId={deviceId} onBack={() => setSelected(null)} />}
    </section>
  );
}
