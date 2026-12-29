"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, MessageCircle, Search } from "lucide-react";
import type { MyAnswerSummary, QuestionRecord } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import "./secondary.css";

async function readAction<T>(action: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }), signal,
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "读取失败");
  return result.data as T;
}

export function MyAnswersView() {
  const [items, setItems] = useState<MyAnswerSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [selected, setSelected] = useState<MyAnswerSummary | null>(null);
  const [turns, setTurns] = useState<QuestionRecord[] | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const request = selected
      ? readAction<QuestionRecord[]>("my_answer_conversation", { answerId: selected.answer_id }, controller.signal)
      : readAction<{ items: MyAnswerSummary[]; nextOffset: number | null }>("my_answers", { offset: 0 }, controller.signal);
    void request.then((result) => {
      if (controller.signal.aborted) return;
      if (Array.isArray(result)) setTurns(result);
      else { setItems(result.items); setNext(result.nextOffset); }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "读取失败");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, retry]);

  async function loadMore() {
    if (next === null || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await readAction<{ items: MyAnswerSummary[]; nextOffset: number | null }>("my_answers", { offset: next });
      setItems((current) => [...current, ...page.items]);
      setNext(page.nextOffset);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "读取失败");
    } finally { setLoading(false); }
  }

  const filtered = items.filter((item) => `${item.question_text} ${item.answer_text}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <main className="view-page sec-page my-answers-page">
      {selected ? <>
        <button className="ghost-btn small" onClick={() => { setSelected(null); setTurns(null); }}><ArrowLeft size={15} /> 返回我的回答</button>
        <h1>对话记录</h1>
        <p className="my-answers-hint">这条回答所在对话的完整记录。</p>
        <div className="message-list my-conversation">
          {turns?.map((turn) => <article key={turn.id} className="chat-turn">
            <div className="message-user">
              <div className="user-bubble">{turn.text}</div>
            </div>
            {turn.answer && <div className="answer-block">
              <div className="answer-meta">
                <strong>{turn.answer.id === selected.answer_id ? "我的回答" : turn.answer.worker_name}</strong>
              </div>
              {(turn.answer.text || turn.answer.speech_text) && <p className="answer-text">{turn.answer.text || turn.answer.speech_text}</p>}
              {turn.answer.image_url && <div className="answer-media"><img src={turn.answer.image_url} alt="回答图片" /></div>}
              {turn.answer.audio_url && <div className="chat-audio-card"><audio controls src={turn.answer.audio_url} preload="metadata" /></div>}
            </div>}
          </article>)}
        </div>
      </> : <>
        <h1>我的回答</h1>
        <p className="my-answers-hint">查看你作为碳基小模型完成的回答和对话记录。</p>
        <label className="sec-search"><Search size={17} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索已加载的回答" aria-label="搜索已加载的回答" />
        </label>
        <div className="sec-stack">
          {filtered.map((item) => <button key={item.answer_id} className="my-answer-entry" onClick={() => { setTurns(null); setSelected(item); }}>
            <span><strong>{item.question_text}</strong><small>{item.answer_text || "图片或语音回答"}</small><time>{formatDate(item.created_at)}</time></span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>)}
        </div>
        {!loading && !error && !filtered.length && <div className="sec-empty"><MessageCircle size={22} />
          <strong>{query ? "没有匹配的回答" : "还没有回答记录"}</strong>
          <p>{query ? "试试其他关键词。" : "完成一次值班回答后，记录会出现在这里。"}</p>
        </div>}
        {next !== null && <button className="ghost-btn small" disabled={loading} onClick={() => void loadMore()}>加载更多</button>}
      </>}
      {loading && <p className="my-answers-hint" role="status">正在读取…</p>}
      {error && <p role="alert">{error} <button className="ghost-btn small" onClick={() => setRetry((n) => n + 1)}>重试</button></p>}
    </main>
  );
}
