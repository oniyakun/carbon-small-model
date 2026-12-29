"use client";

/* eslint-disable @next/next/no-img-element */

import {
  Ban,
  Brush,
  Copy,
  Flag,
  FolderPlus,
  Image as ImageIcon,
  MessageCircle,
  Mic,
  Share2,
  Star,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { AnswerRecord, QuestionRecord } from "@/lib/types";
import { MODES } from "@/lib/config";
import { EASE_OUT, RISE, riseTransition } from "@/lib/motion";
import { cn, formatTime } from "@/lib/utils";

const MODE_ICONS = {
  normal: MessageCircle,
  photo: ImageIcon,
  draw: Brush,
  voice: Mic,
} satisfies Record<QuestionRecord["mode"], typeof MessageCircle>;

interface ChatMessageProps {
  question: QuestionRecord;
  reveal?: boolean;
  onRate: (answer: AnswerRecord, value: "up" | "down" | "none") => void;
  onSuper: (answer: AnswerRecord) => void;
  onReport: (question: QuestionRecord, answer: AnswerRecord, blockOnly?: boolean) => void;
  onProject: (question: QuestionRecord, answer: AnswerRecord) => void;
  onShare: (question: QuestionRecord, answer: AnswerRecord) => void;
  onCopy: (text: string) => void;
}

function formatDuration(answer: AnswerRecord, question: QuestionRecord) {
  if (question.mode === "draw" && answer.draw_ms) {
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
    if (SEGMENT_BREAK.includes(char)) {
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

export function ChatMessage({
  question,
  reveal = false,
  onRate,
  onSuper,
  onReport,
  onProject,
  onShare,
  onCopy,
}: ChatMessageProps) {
  const answer = question.answer;
  const reduce = useReducedMotion();
  const mode = MODES[question.mode] ?? MODES.normal;
  const ModeIcon = MODE_ICONS[question.mode] ?? MessageCircle;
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
          reduce ? { opacity: 0 } : { opacity: 0, x: RISE.md, scale: 0.98 }
        }
        animate={{ opacity: 1, x: 0, scale: 1 }}
        transition={
          reduce
            ? { duration: 0.2 }
            : { type: "spring", stiffness: 172, damping: 22, mass: 0.8 }
        }
      >
        <div className="user-bubble">{question.text}</div>
        <div className="mode-chip">
          <ModeIcon size={12} aria-hidden="true" />
          <span>{mode.shortLabel}</span>
          <span aria-hidden="true">·</span>
          <span>算力档位 {question.thinking_level}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={question.created_at}>{formatTime(question.created_at)}</time>
        </div>
      </motion.div>

      {answer ? (
        <motion.div
          className="answer-block"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: RISE.sm }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduce ? { duration: 0.2 } : riseTransition}
        >
          <div className="answer-meta">
            <strong>{workerName}</strong>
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

          {answer.image_url && (
            <motion.div
              className="answer-media"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={
                reduce ? { duration: 0.2 } : { ...riseTransition, delay: 0.14 }
              }
            >
              <img
                src={answer.image_url}
                alt={question.mode === "draw" ? "碳基小模型绘制的作品" : "碳基小模型的图片回答"}
                loading="lazy"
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
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.32, ease: EASE_OUT, delay: actionDelay }}
          >
              {(answer.text || answer.speech_text) && (
                <button
                  className="answer-action"
                  onClick={() => onCopy(answer.text || answer.speech_text || "")}
                  aria-label="复制回答"
                >
                  <Copy size={14} /> 复制
                </button>
              )}
              <button
                className={cn(
                  "answer-action",
                  answer.my_rating === "up" && "active",
                )}
                onClick={() =>
                  onRate(answer, answer.my_rating === "up" ? "none" : "up")
                }
                aria-label="赞同这个回答"
                aria-pressed={answer.my_rating === "up"}
              >
                <ThumbsUp size={14} /> {answer.up_count || "赞"}
              </button>
              <button
                className={cn(
                  "answer-action",
                  answer.my_rating === "down" && "active",
                )}
                onClick={() =>
                  onRate(answer, answer.my_rating === "down" ? "none" : "down")
                }
                aria-label="不赞同这个回答"
                aria-pressed={answer.my_rating === "down"}
              >
                <ThumbsDown size={14} /> {answer.down_count || "踩"}
              </button>
              <button
                className={cn(
                  "answer-action super",
                  answer.my_super_count > 0 && "active",
                )}
                onClick={() => onSuper(answer)}
                aria-label="超级点赞，花费 1 算力"
              >
                <Star
                  size={14}
                  fill={answer.my_super_count > 0 ? "currentColor" : "none"}
                />
                超级赞
                {answer.super_count > 0 && ` ${answer.super_count}`}
              </button>
              <button
                className="answer-action"
                onClick={() => onShare(question, answer)}
              >
                <Share2 size={14} /> 分享
              </button>
              {!answer.is_demo && (
                <button
                  className="answer-action"
                  onClick={() => onProject(question, answer)}
                >
                  <FolderPlus size={14} /> 长期项目
                </button>
              )}
              <button
                className="answer-action"
                onClick={() => onReport(question, answer)}
              >
                <Flag size={14} /> 举报
              </button>
              <button
                className="answer-action danger-quiet"
                onClick={() => onReport(question, answer, true)}
              >
                <Ban size={14} /> 禁用
              </button>
          </motion.div>
        </motion.div>
      ) : question.status === "expired" ? (
        <div className="chat-expired">
          <Ban size={15} aria-hidden="true" />
          <span>这次没有等到碳基小模型的回答。可以再问一次，或者换你上场。</span>
        </div>
      ) : null}
    </article>
  );
}
