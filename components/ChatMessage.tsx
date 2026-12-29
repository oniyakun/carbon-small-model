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
import type { AnswerRecord, QuestionRecord } from "@/lib/types";
import { MODES } from "@/lib/config";
import { cn } from "@/lib/utils";

const MODE_ICONS = {
  normal: MessageCircle,
  photo: ImageIcon,
  draw: Brush,
  voice: Mic,
} satisfies Record<QuestionRecord["mode"], typeof MessageCircle>;

interface ChatMessageProps {
  question: QuestionRecord;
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

export function ChatMessage({
  question,
  onRate,
  onSuper,
  onReport,
  onProject,
  onShare,
  onCopy,
}: ChatMessageProps) {
  const answer = question.answer;
  const mode = MODES[question.mode] ?? MODES.normal;
  const ModeIcon = MODE_ICONS[question.mode] ?? MessageCircle;
  const duration = answer ? formatDuration(answer, question) : null;
  const answerMark = (answer?.worker_name || "碳基小模型").trim().slice(0, 1) || "碳";

  return (
    <article className="chat-turn">
      <div className="message-user">
        <div>
          <div className="user-bubble">{question.text}</div>
          <div className="chat-user-meta">
            <span className="mode-chip">
              <ModeIcon size={13} />
              {mode.shortLabel} · 算力档位 {question.thinking_level}
            </span>
          </div>
        </div>
      </div>

      {answer ? (
        <div className="answer-block chat-answer">
          <span className="text-mark" aria-hidden="true">{answerMark}</span>
          <div className="answer-content">
            <div className="answer-meta">
              <strong>{answer.worker_name || "碳基小模型"}</strong>
              {answer.is_demo && <span className="demo-badge">演示值班员</span>}
              {duration && <span>思考了 {duration}</span>}
            </div>

            {answer.text && (
              <p className="answer-text">{answer.text}</p>
            )}

            {answer.image_url && (
              <div className="answer-media">
                <img
                  src={answer.image_url}
                  alt={question.mode === "draw" ? "碳基小模型绘制的作品" : "碳基小模型的图片回答"}
                  loading="lazy"
                />
              </div>
            )}

            {answer.audio_url && (
              <div className="chat-audio-card">
                <span className="text-mark sm" aria-hidden="true">{answerMark}</span>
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

            <div className="answer-actions">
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
            </div>
          </div>
        </div>
      ) : question.status === "expired" ? (
        <div className="chat-expired">
          <Ban size={16} />
          这次没有等到碳基小模型的回答。可以再问一次，或者换你上场。
        </div>
      ) : null}
    </article>
  );
}
