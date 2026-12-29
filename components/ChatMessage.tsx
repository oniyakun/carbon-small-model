"use client";

import { memo, useRef, useState } from "react";
import { AnswerImage } from "./AnswerTools";
import { LockedMessage, PromptMedia } from "./MessageTools";
import { preferenceText, promptCaption } from "@/lib/messages";
import { AnchoredPanel } from "./AnchoredPanel";

import {
  Ban,
  Copy,
  Flag,
  Ellipsis,
  Heart,
  Share2,
  Star,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { AnswerRecord, QuestionRecord } from "@/lib/types";
import { thinkingLabel } from "@/lib/config";
import { EASE_OUT, RISE, riseTransition, SPRING } from "@/lib/motion";
import { cn, formatTime } from "@/lib/utils";

interface ChatMessageProps {
  question: QuestionRecord;
  reveal?: boolean;
  busy: boolean;
  onRate: (answer: AnswerRecord, value: "up" | "down" | "none") => void;
  onSuper: (answer: AnswerRecord) => void;
  onReport: (question: QuestionRecord, answer: AnswerRecord, blockOnly?: boolean) => void;
  favorite: boolean;
  recipientName?: string;
  onFavorite: (answer: AnswerRecord) => void;
  onShare: (question: QuestionRecord, answer: AnswerRecord) => void;
  onCopy: (text: string) => void;
}

function formatDuration(answer: AnswerRecord, question: QuestionRecord) {
  if (answer.draw_ms) {
    return `${Math.max(1, Math.round(answer.draw_ms / 1000))} 秒`;
  }
  if (answer.duration_secs) return `${answer.duration_secs} 秒`;
  if (answer.created_at && question.assigned_at) {
    return `${Math.max(1, Math.round((Date.parse(answer.created_at) - Date.parse(question.assigned_at)) / 1000))} 秒`;
  }
  return null;
}

const SEGMENT_BREAK = "。！？!?…；;：:";

function splitSegments(text: string) {
  const segments: string[] = [];
  let current = "";
  for (const char of text) {
    current += char;
    if (segments.length < 15 && SEGMENT_BREAK.includes(char)) {
      segments.push(current);
      current = "";
    }
  }
  if (current) segments.push(current);
  return segments.length ? segments : [text];
}

function AnswerText({ text, reveal }: { text: string; reveal: boolean }) {
  const reduce = useReducedMotion();
  const segments = reveal && !reduce ? splitSegments(text) : [text];
  const step = Math.min(0.085, 1.1 / Math.max(1, segments.length));

  if (!reveal || reduce) return <p className="answer-text">{text}</p>;
  return (
    <p className="answer-text">
      {segments.map((segment, index) => (
        <motion.span
          key={`${index}-${segment.slice(0, 4)}`}
          initial={reveal && !reduce ? { opacity: 0, filter: "blur(3px)" } : false}
          animate={{ opacity: 1, filter: "blur(0px)" }}
          transition={{
            duration: 0.52,
            ease: EASE_OUT,
            delay: reveal && !reduce ? 0.16 + index * step : 0,
          }}
        >
          {segment}
        </motion.span>
      ))}
    </p>
  );
}

export const ChatMessage = memo(function ChatMessage({
  question,
  reveal = false,
  busy,
  onRate,
  onSuper,
  onReport,
  favorite,
  recipientName,
  onFavorite,
  onShare,
  onCopy,
}: ChatMessageProps) {
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const closeMore = () => {
    moreButton.current?.focus({ preventScroll: true });
    setMore(false);
  };
  const answer = question.answer;
  const reduce = useReducedMotion();
  const preference = preferenceText(question, false);
  const duration = answer ? formatDuration(answer, question) : null;
  const workerName = (answer?.worker_name || "碳基小模型").trim();
  const showDemoBadge = Boolean(answer?.is_demo) && !workerName.includes("演示");
  const actionDelay = reveal && !reduce && answer?.text
    ? 0.55 + Math.min(1.1, Math.max(0, splitSegments(answer.text).length - 1) * 0.085)
    : 0;

  return (
    <article className="chat-turn">
      <motion.div
        className="message-user"
        initial={
          reduce || !reveal ? false : { opacity: 0, x: RISE.md, scale: 0.98 }
        }
        animate={{ opacity: 1, x: 0, scale: 1 }}
        transition={SPRING.snappy}
      >
        <PromptMedia message={question} />
        {promptCaption(question) && <div className="user-bubble">{promptCaption(question)}</div>}
        <div className="mode-chip">
          {preference && <><span>{preference}</span><span aria-hidden="true">·</span></>}
          <span>{question.requested_worker_id ? `指定 · ${recipientName ?? "喜欢的小模型"}` : "思考强度 · " + thinkingLabel(question.thinking_level)}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={question.created_at}>{formatTime(question.created_at)}</time>
        </div>
      </motion.div>

      {answer ? (
        <motion.div
          className="answer-block"
          initial={reduce || !reveal ? false : { opacity: 0, y: RISE.sm }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduce ? { duration: 0.2 } : riseTransition}
        >
          <div className="answer-meta">
            <strong>{workerName}</strong>
            {!answer.is_demo && <motion.button type="button" className="favorite-heart" aria-pressed={favorite}
              aria-label={`喜欢小模型 ${workerName}`} title={favorite ? "已添加为喜欢的小模型" : "添加为喜欢的小模型"}
              onClick={() => onFavorite(answer)} whileTap={reduce ? undefined : { scale: .83 }}>
              <motion.span key={String(favorite)} initial={reduce ? false : { scale: favorite ? .6 : 1 }}
                animate={{ scale: 1 }} transition={SPRING.snappy}>
                <Heart size={15} fill={favorite ? "currentColor" : "none"} />
              </motion.span>
            </motion.button>}
            {showDemoBadge && <span className="demo-badge">演示</span>}
            {duration && <span>思考了 {duration}</span>}
          </div>

          {reveal && !reduce && (
            <motion.div
              className="answer-ink-stroke"
              aria-hidden="true"
              initial={{ scaleX: 0, opacity: 0.75 }}
              animate={{ scaleX: 1, opacity: 0 }}
              transition={{ duration: 0.7, ease: EASE_OUT }}
            />
          )}

          {answer.text && <AnswerText text={answer.text} reveal={reveal} />}

          {answer.media_locked && <LockedMessage />}
          {answer.image_url && (
            <motion.div
              className="answer-media"
              initial={reduce || !reveal ? false : { opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={
                reduce ? { duration: 0.2 } : { ...riseTransition, delay: 0.14 }
              }
            >
              <AnswerImage
                src={answer.image_url}
                alt={answer.draw_ms != null ? "碳基小模型绘制的作品" : "碳基小模型的图片回答"}
                blur={answer.blur}
              />
            </motion.div>
          )}

          {answer.audio_url && (
            <div className="chat-audio-card">
              <div>
                <strong>
                  {answer.voice_effect > 0 ? `变声效果 ${answer.voice_effect}` : "原声"}
                </strong>
                <span>
                  {answer.speech_text || "来自碳基小模型的一段语音回答"}
                </span>
              </div>
              <audio controls src={answer.audio_url} preload="metadata" />
            </div>
          )}

          <motion.div
            className="answer-actions"
            initial={reduce || !reveal ? false : { opacity: 0, visibility: "hidden" }}
            animate={{ opacity: 1, visibility: "visible" }}
            transition={{ duration: 0.32, ease: EASE_OUT, delay: actionDelay }}
          >
            {(answer.text || answer.speech_text) && (
              <button className="answer-action" title="复制回答" aria-label="复制回答"
                onClick={() => onCopy(answer.text || answer.speech_text || "")}>
                <Copy size={16} />
              </button>
            )}
            {(["up", "down"] as const).map((rating) => {
              const positive = rating === "up";
              const label = positive ? "赞同这个回答" : "不赞同这个回答";
              const Icon = positive ? ThumbsUp : ThumbsDown;
              return (
                <button key={rating} className="answer-action" title={label} aria-label={label}
                  aria-pressed={answer.my_rating === rating}
                  onClick={() => onRate(answer, answer.my_rating === rating ? "none" : rating)}>
                  <Icon size={16} />
                  {(positive ? answer.up_count : answer.down_count) || null}
                </button>
              );
            })}
            <button className={cn("answer-action super", answer.my_super_count > 0 && "active")}
              title="超级赞，消耗 1 算力" aria-label="超级点赞，花费 1 算力" disabled={busy}
              onClick={() => onSuper(answer)}>
              <Star size={16} fill={answer.my_super_count > 0 ? "currentColor" : "none"} />
              {answer.super_count || null}
            </button>
            <button className="answer-action" title="分享" aria-label="分享" onClick={() => onShare(question, answer)}>
              <Share2 size={16} />
            </button>
            <button className="answer-action" ref={moreButton} onClick={() => setMore(!more)}
              title="更多操作" aria-label="更多操作" aria-expanded={more}><Ellipsis size={18} /></button>
            {more && (
              <AnchoredPanel anchor={moreButton} label="回答操作" close={() => setMore(false)}>
                {!answer.is_demo && (
                  <button onClick={() => { closeMore(); onFavorite(answer); }}>
                    <Heart size={16} fill={favorite ? "currentColor" : "none"} />添加为喜欢的小模型
                  </button>
                )}
                <button onClick={() => { closeMore(); onReport(question, answer); }}><Flag size={16} />举报回答</button>
                <button onClick={() => { closeMore(); onReport(question, answer, true); }}><Ban size={16} />屏蔽这位模型</button>
              </AnchoredPanel>
            )}
          </motion.div>
        </motion.div>
      ) : question.status === "cancelled" && question.cancelled_at ? (
        <div className="chat-expired">
          <Ban size={15} aria-hidden="true" />
          <span>{question.requested_worker_id ? "委托已撤回" : "已取消回答" + (question.cancel_refund ? `，已退回 ${question.cancel_refund} 算力` : "，已接题不退算力")}</span>
        </div>
      ) : question.status === "expired" ? (
        <div className="chat-expired">
          <Ban size={15} aria-hidden="true" />
          <span>这道历史问题已结束，没有收到回答。</span>
        </div>
      ) : null}
    </article>
  );
});
