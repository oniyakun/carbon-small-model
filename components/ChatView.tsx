"use client";

/* eslint-disable @next/next/no-img-element */

import {
  ArrowUp,
  Brush,
  Check,
  ArrowDown, BookOpen, Heart,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  RotateCcw,
  Share2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
} from "react";
import { Modal } from "./Ui";
import type { useChatSession } from "./useChatSession";
import type { Change } from "@/lib/optimistic";
import { motion, useReducedMotion } from "motion/react";
import { SPRING, pageTransition } from "@/lib/motion";
import { ModelPicker } from "./ModelPicker";
import { ThinkingControl } from "./ThinkingControl";
import { AttachmentPreview, MediaButtons, MessageTextarea, PreferencePicker } from "./MessageTools";
import { mediaMode, promptCaption, promptLabel } from "@/lib/messages";
import { isWaiting } from "@/lib/queue";
import {
  MODES,
  PROMPTS,
  REPORT_REASONS,
  PRICES,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
} from "@/lib/config";
import type { AnswerRecord, AppState, QuestionRecord } from "@/lib/types";
import { compressCanvas } from "@/lib/image-input";
import { cn, truncate } from "@/lib/utils";
import { ChatMessage } from "./ChatMessage";
import { RiseIn } from "./Motion";
import "./chat.css";

interface ChatViewProps {
  state: AppState;
  act: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  onGoWorker: () => void;
  onOpenTokens: () => void;
  notify: (message: string, type?: "ok" | "error") => void;
  session: ReturnType<typeof useChatSession>;
  pending: Change[];
}

const SUGGESTIONS = [
  { Icon: Heart, label: "陪我聊聊", prompt: "今天有点累，可以陪我聊一会儿吗？", mode: "normal" },
  { Icon: Brush, label: "画一张图", prompt: "画一只假装在认真上班的小猫。", mode: "photo" },
  { Icon: BookOpen, label: "来个故事", prompt: "给我讲一个只有三句话的悬疑故事。", mode: "normal" },
] as const;

function getErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "操作失败，请稍后再试";
}

const swallowHandledError = () => undefined;

const QUEUE_THOUGHTS = [
  "正在思考中",
  "超级思考中",
  "正在翻找脑内小纸条",
  "给脑细胞开个小会",
  "正在给灵感热身",
  "脑回路绕了个小弯",
  "正在召唤聪明脑袋",
  "让我再琢磨一下",
];

function WaitState({
  question,
  onCancel,
}: {
  question: QuestionRecord;
  onCancel: () => void;
}) {
  const assigned = question.status === "assigned";
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(() => Math.floor(Math.random() * QUEUE_THOUGHTS.length));

  useEffect(() => {
    if (assigned || reduce) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const step = 1 + Math.floor(Math.random() * (QUEUE_THOUGHTS.length - 1));
      setIndex((current) => (current + step) % QUEUE_THOUGHTS.length);
    }, 4600);
    return () => window.clearInterval(timer);
  }, [assigned, reduce]);

  const message = assigned ? "正在认真回答" : QUEUE_THOUGHTS[index];
  return (
    <div className="chat-wait-card">
      <span className="sr-only" role="status">
        {assigned ? "已有碳基小模型接题，正在回答" : "等待碳基小模型接题，关闭页面也能继续等待"}
      </span>
      <span className="thought-line" aria-hidden>
        <i className="thought-dot" />
        <motion.span key={message} initial={reduce ? false : { y: 3, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }} className="thought-label">{message}…</motion.span>
      </span>
      <button type="button" className="cancel-question" onClick={onCancel}
        title={assigned ? "已经有人接题，取消不退算力" : `取消后自动退回 ${question.reward} 算力`}>
        取消回答
      </button>
    </div>
  );
}

interface ShareDialogProps {
  question: QuestionRecord;
  answer: AnswerRecord;
  onClose: () => void;
  act: ChatViewProps["act"];
  notify: ChatViewProps["notify"];
}

function wrapCanvasText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
) {
  const result: string[] = [];
  let line = "";
  for (const char of text.replace(/\s+/g, " ")) {
    const candidate = line + char;
    if (context.measureText(candidate).width > maxWidth && line) {
      result.push(line);
      line = char;
      if (result.length >= maxLines) break;
    } else {
      line = candidate;
    }
  }
  if (result.length < maxLines && line) result.push(line);
  if (result.length === maxLines) {
    if (result.join("") === text.replace(/\s+/g, " ")) return result;
    const lastIndex = result.length - 1;
    let last = result[lastIndex];
    while (context.measureText(`${last}…`).width > maxWidth && last.length > 1) {
      last = Array.from(last).slice(0, -1).join("");
    }
    result[lastIndex] = `${last}…`;
  }
  return result;
}

function drawShareCard(question: QuestionRecord, answer: AnswerRecord) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.fillStyle = "#191919";
  context.fillRect(0, 0, 1200, 630);
  context.fillStyle = "#eee";
  context.font = "600 31px system-ui, sans-serif";
  context.fillText(PRODUCT_NAME, 64, 75);
  context.textAlign = "right";
  context.font = "400 22px system-ui, sans-serif";
  context.fillStyle = "#aaa";
  context.fillText(PRODUCT_TAGLINE, 1136, 75);
  context.fillStyle = "#333";
  context.fillRect(64, 110, 1072, 2);
  context.font = "400 32px system-ui, sans-serif";
  const prompt = wrapCanvasText(context, question.text, 870, 1)[0];
  const bubbleWidth = Math.min(945, context.measureText(prompt).width + 66);
  context.beginPath();
  context.roundRect(1136 - bubbleWidth, 156, bubbleWidth, 88, 38);
  context.fill();
  context.fillStyle = "#eee";
  context.fillText(prompt, 1103, 210);
  context.textAlign = "left";
  context.font = "500 27px system-ui, sans-serif";
  context.fillStyle = "#aaa";
  context.fillText(`碳基小模型 · ${answer.worker_name || "匿名用户"}`, 64, 323);
  context.fillStyle = "#f4f4f4";
  context.font = "400 36px system-ui, sans-serif";
  const lines = wrapCanvasText(context,
    answer.text || (answer.image_url ? "［图片回答］" : "［语音回答］"), 1060, 4);
  lines.forEach((line, index) => context.fillText(line, 64, 394 + index * 57));
  return compressCanvas(canvas);
}

function ShareDialog({
  question,
  answer,
  onClose,
  act,
  notify,
}: ShareDialogProps) {
  const [preview, setPreview] = useState("");
  const [previewFailed, setPreviewFailed] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const card = drawShareCard(question, answer);
        if (!card) throw new Error();
        setPreview(card);
      } catch {
        setPreviewFailed(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [answer, question]);

  const create = async () => {
    if (!preview || creating) return;
    setCreating(true);
    try {
      const result = (await act("create_share", {
        questionId: question.id,
        answerId: answer.id,
        imageDataUrl: preview,
      })) as { id?: string } | undefined;
      if (!result?.id) throw new Error("分享页生成失败");
      const url = `${window.location.origin}/s/${result.id}`;
      setShareUrl(url);
      notify("分享卡片已生成", "ok");
    } catch (error) {
      if (error instanceof Error && error.message === "分享页生成失败") {
        notify(getErrorMessage(error), "error");
      }
    } finally {
      setCreating(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      notify("分享链接已复制", "ok");
    } catch {
      notify("复制失败，请手动选择链接", "error");
    }
  };

  const downloadCard = () => {
    if (!preview) return;
    const anchor = document.createElement("a");
    anchor.href = preview;
    anchor.download = `${PRODUCT_NAME}-${question.id.slice(0, 8)}.jpg`;
    anchor.click();
  };

  return (
    <Modal open wide title="分享回答" onClose={onClose} className="share-dialog" dismissible={!creating}>
        <p>生成链接后，任何人都可以查看这条问答。{(answer.image_url || answer.audio_url) && "原始图片和语音不会公开。"}</p>
        {previewFailed ? <p role="alert">预览生成失败，请关闭后重试。</p> : <div className="share-preview">
          {preview ? <img src={preview} alt="分享卡片预览" /> : <div className="skeleton" />}
        </div>}
        {!shareUrl ? (
          <div className="row wrap share-create-row">
            <button
              className="ghost-btn"
              disabled={!preview}
              onClick={downloadCard}
            >
              <Download size={16} /> 下载图片
            </button>
            <button
              className="pill-btn share-create-btn"
              disabled={!preview || creating}
              onClick={() => void create()}
            >
              {creating ? <Loader2 size={17} className="spin" /> : <Share2 size={17} />}
              {creating ? "正在生成公开卡片…" : "生成公开分享页"}
            </button>
          </div>
        ) : (
          <div className="share-result">
            <div className="share-link-row">
              <Link2 size={17} />
              <code>{shareUrl}</code>
              <button className="ghost-btn small" onClick={() => void copyLink()}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "已复制" : "复制"}
              </button>
            </div>
            <div className="row wrap">
              <a className="pill-btn small" href={shareUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> 打开分享页
              </a>
              <a
                className="ghost-btn small"
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(
                  `我在${PRODUCT_NAME}问了一个真人：“${truncate(question.text, 70)}”`,
                )}&url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Share2 size={14} /> 分享到 X
              </a>
              <button
                className="ghost-btn small"
                onClick={() => {
                  if (navigator.share) {
                    void navigator.share({
                      title: `${PRODUCT_NAME} · 来自碳基小模型的回答`,
                      text: truncate(question.text, 70),
                      url: shareUrl,
                    }).catch((error) => { if (error.name !== "AbortError") void copyLink(); });
                  } else {
                    void copyLink();
                  }
                }}
              >
                <Share2 size={14} /> 系统分享
              </button>
            </div>
          </div>
        )}
    </Modal>
  );
}

interface ReportDialogProps {
  question: QuestionRecord;
  answer: AnswerRecord;
  blockOnly: boolean;
  onClose: () => void;
  act: ChatViewProps["act"];
  notify: ChatViewProps["notify"];
}

function ReportDialog({
  question,
  answer,
  blockOnly,
  onClose,
  act,
  notify,
}: ReportDialogProps) {
  const [reason, setReason] = useState(blockOnly ? "不再与该模型对话" : REPORT_REASONS.answer[0]);
  const [block, setBlock] = useState(true);
  const submit = async () => {
    onClose();
    try {
      await act("report_answer", {
        answerId: answer.id,
        reason,
        block,
        blockOnly,
      });
      notify(blockOnly ? "已屏蔽这位模型" : block ? "已提交举报并屏蔽这位模型" : "举报已提交", "ok");
    } catch {
      swallowHandledError();
    }
  };

  return (
    <Modal open title={blockOnly ? "屏蔽这位模型？" : "举报回答"} onClose={onClose}>
        <p>{blockOnly ? "屏蔽后，这位模型将不再回答你的问题。可以在设置里解除屏蔽。" : "问题：" + truncate(question.text, 48)}</p>
        {!blockOnly && (
          <div className="field">
            <label htmlFor="report-reason">举报原因</label>
            <select
              id="report-reason"
              className="select"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            >
              {REPORT_REASONS.answer.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
        )}
        {!blockOnly && <label className="check-row">
          <input
            type="checkbox"
            checked={block}
            onChange={(event) => setBlock(event.target.checked)}
          />
          <span>同时屏蔽这位模型</span>
        </label>}
        <div className="modal-actions">
          <button className="ghost-btn" onClick={onClose}>取消</button>
          <button
            className="pill-btn danger"
            onClick={() => void submit()}
          >
            {blockOnly ? "确认屏蔽" : "提交举报"}
          </button>
        </div>
    </Modal>
  );
}

export function ChatView({
  state,
  act,
  onGoWorker,
  onOpenTokens,
  notify,
  session,
  pending,
}: ChatViewProps) {
  const reduce = useReducedMotion();
  const { roomId: selectedRoom, questionId: targetQuestion, draft, sending, failed, edit } = session;
  const { preference, text, level, file, recipient } = draft;
  const models = useMemo(() => new Map((state.favorites ?? []).map(model => [model.id, model])), [state.favorites]);
  const selectedModel = recipient ? models.get(recipient) : undefined;
  const savingModel = pending.some(c => c.action === "add_favorite_model" && c.payload.workerId === recipient);
  const unavailable = !!recipient && !selectedModel?.available;
  const mode = mediaMode(file);
  const hasContent = !!promptLabel(text, file);
  const setText = (text: string) => edit({ text });
  const setLevel = (level: number) => edit({ level });
  const [panel, setPanel] = useState<"level" | null>(null);
  const favoriteLock = useRef(false);
  type Target = { question: QuestionRecord; answer: AnswerRecord };
  const [reportTarget, setReportTarget] = useState<(Target & { blockOnly: boolean }) | null>(null);
  const [shareTarget, setShareTarget] = useState<Target | null>(null);
  const [favoriteTarget, setFavoriteTarget] = useState<AnswerRecord | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<QuestionRecord | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [pasting, setPasting] = useState(false);
  const submitLock = useRef(false);
  const composerHintId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLDivElement>(null);
  const followEnd = useRef(true);
  const [showLatest, setShowLatest] = useState(false);

  const visibleQuestions = useMemo(() => state.questions
    .filter((question) => question.room_id === selectedRoom)
    .sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at)),
    [selectedRoom, state.questions]);
  const [settledAnswerIds] = useState(() =>
    new Set(visibleQuestions.filter((q) => q.answer).map((q) => q.id)));
  const modeConfig = MODES[mode];
  const hasTurns = visibleQuestions.length > 0;
  const cancelling = (id: string) => pending.some(c =>
    c.action === "cancel_question" && c.payload.questionId === id);
  // Optimistic cancellation hides the wait card before the server confirms it.
  const waiting = visibleQuestions.some(q => isWaiting(q) || cancelling(q.id));
  const canSend = hasContent && !pasting && !sending && !waiting && !savingModel && !unavailable;
  const waitingHint = "可以先写好下一条，收到回答或取消后再发送";

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const list = listRef.current;
    if (!scroll || !list) return;
    if (targetRef.current) {
      followEnd.current = false;
      targetRef.current.scrollIntoView({ block: "center" });
    } else {
      scroll.scrollTop = scroll.scrollHeight;
    }
    const observer = new ResizeObserver(() => {
      if (followEnd.current) scroll.scrollTop = scroll.scrollHeight;
      setShowLatest(scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 110);
    });
    observer.observe(list);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [hasTurns, targetQuestion]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    function resize() {
      if (!textarea) return;
      textarea.style.height = "auto";
      textarea.style.height = textarea.scrollHeight + "px";
    }
    resize();
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== previous) {
        previous = entry.contentRect.width;
        resize();
      }
    });
    let previous = 0;
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [text]);

  function submitQuestion() {
    if (!canSend || submitLock.current) return;
    if (!recipient && state.device.credits < modeConfig.cost) {
      setRevealOpen(true);
      return;
    }
    followEnd.current = true;
    const context = visibleQuestions.filter(q => q.answer &&
      (!q.requested_worker_id || q.requested_worker_id === recipient)).slice(-3).map(q => q.id);
    submitLock.current = true;
    void session.send(act, context).finally(() => { submitLock.current = false; });
    textareaRef.current?.focus({ preventScroll: true });
  }

  async function cancel(question: QuestionRecord) {
    if (!isWaiting(question) || cancelling(question.id)) return;
    setCancelTarget(null);
    try {
      const receipt = await act("cancel_question", {
        questionId: question.id, status: question.status, assignedAt: question.assigned_at,
      }) as { refund: number; already: boolean };
      notify(question.requested_worker_id ? "委托已撤回" : receipt.already ? "这道题已取消" : receipt.refund > 0
        ? `已取消，已退回 ${receipt.refund} 算力` : "已取消回答");
    } catch {
      // useActions restores the pending state and reloads any just-arrived answer.
    }
  }

  const handleRate = useCallback((answer: AnswerRecord, value: "up" | "down" | "none") => {
    void act("rate", { answerId: answer.id, value }).catch(swallowHandledError);
  }, [act]);

  const handleSuper = useCallback((answer: AnswerRecord) => {
    if (state.device.credits < PRICES.superLike) return setRevealOpen(true);
    void act("super", { answerId: answer.id }).catch(swallowHandledError);
  }, [act, state.device.credits]);

  const handleFavorite = useCallback((answer: AnswerRecord) => {
    if (models.has(answer.worker_device_id)) return notify("Ta 已经是你喜欢的小模型了");
    if (state.device.credits < PRICES.favoriteModel) return setRevealOpen(true);
    setFavoriteTarget(answer);
  }, [models, notify, state.device.credits]);

  async function saveFavorite() {
    const answer = favoriteTarget;
    if (!answer || favoriteLock.current) return;
    setFavoriteTarget(null);
    if (models.has(answer.worker_device_id)) return notify("Ta 已经是你喜欢的小模型了");
    favoriteLock.current = true;
    try {
      await act("add_favorite_model", { workerId: answer.worker_device_id, answerId: answer.id });
      notify("已添加，点发送键旁的小模型选择器就能找 Ta 聊");
    } catch {
      // useActions drops the optimistic heart and restores the debit.
    } finally {
      favoriteLock.current = false;
    }
  }
  const handleShare = useCallback((question: QuestionRecord, answer: AnswerRecord) => {
    setShareTarget({ question, answer });
  }, []);
  const handleReport = useCallback((question: QuestionRecord, answer: AnswerRecord, blockOnly = false) => {
    setReportTarget({ question, answer, blockOnly });
  }, []);
  const handleCopy = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      notify("回答已复制");
    } catch {
      notify("复制失败，请手动选择文本", "error");
    }
  }, [notify]);

  const randomPrompt = () => {
    const pool = PROMPTS[preference === "any" ? "normal" : preference].filter((prompt) => prompt !== text);
    setText(pool[Math.floor(Math.random() * pool.length)]);
    textareaRef.current?.focus();
  };

  const closePanel = useCallback(() => setPanel(null), []);

  return (
    <main className={cn("chat-view", !hasTurns && "chat-view-empty")}>
      {hasTurns && (
        <div className="view-scroll chat-scroll" ref={scrollRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            const far = el.scrollHeight - el.scrollTop - el.clientHeight > 110;
            followEnd.current = !far;
            setShowLatest(far);
          }}>
          <div className="message-list chat-inner" ref={listRef} role="log" aria-label="对话记录">
            {visibleQuestions.map((question) => (
              <div className="chat-turn-group" key={session.localKeys[question.id] ?? question.id}
                ref={question.id === targetQuestion ? targetRef : undefined}>
                <ChatMessage
                  question={question}
                  reveal={!settledAnswerIds.has(question.id)}
                  busy={pending.some((change) => change.action === "super" && change.payload.answerId === question.answer?.id)}
                  onRate={handleRate}
                  onSuper={handleSuper}
                  onReport={handleReport}
                  recipientName={question.requested_worker_id ? models.get(question.requested_worker_id)?.name : undefined}
                  favorite={!!question.answer && models.has(question.answer.worker_device_id)}
                  onFavorite={handleFavorite}
                  onShare={handleShare}
                  onCopy={handleCopy}
                />
                {cancelling(question.id) ? (
                  <span className="sending-line" role="status">正在取消…</span>
                ) : question.id.startsWith("sending:") ? (
                  <span className="sending-line" role="status">正在发送…</span>
                ) : isWaiting(question) && (
                  <RiseIn distance={10}>
                    {question.requested_worker_id ? (
                      <div className="chat-wait-card direct-wait">
                        <span role="status" className="truncate">等「{models.get(question.requested_worker_id)?.name || "小模型"}」回复</span>
                        <button type="button" className="cancel-question" onClick={() => void cancel(question)}>撤回委托</button>
                      </div>
                    ) : <WaitState question={question} onCancel={() => {
                      if (question.status === "assigned") setCancelTarget(question);
                      else void cancel(question);
                    }} />}
                  </RiseIn>
                )}
                {(question.status === "expired" || (question.status === "cancelled" && question.cancelled_at)) &&
                  question.id === visibleQuestions.at(-1)?.id && (
                  <div className="chat-retry-row">
                    <button className="ghost-btn small" disabled={sending || pasting} onClick={() => {
                      const file = question.request_image_url || question.request_audio_url ? {
                        sourceQuestionId: question.id,
                        imageDataUrl: question.request_image_url ?? undefined,
                        audioDataUrl: question.request_audio_url ?? undefined,
                      } : undefined;
                      edit({ preference: question.reply_preference ?? question.mode, level: question.thinking_level,
                        text: promptCaption(question), file, recipient: question.requested_worker_id ?? undefined });
                      textareaRef.current?.focus();
                    }}><RotateCcw size={14} /> 重新编辑</button>
                    <button className="ghost-btn small" onClick={onGoWorker}>我来答</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="composer-wrap">
        {!hasTurns && (
          <motion.div className="chat-welcome" initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }} transition={pageTransition}>
            <h1>今天想问<span className="human-note">人类<svg aria-hidden viewBox="0 0 68 10">
              <motion.path d="M2 7 Q27 -1 66 4" initial={{ pathLength: reduce ? 1 : 0 }}
                animate={{ pathLength: 1 }} transition={{ duration: .5, delay: .18 }} />
            </svg></span>什么？</h1>
          </motion.div>
        )}
        {showLatest && hasTurns && (
          <button className="icon-btn jump-latest" aria-label="滚动到最新消息"
            onClick={() => {
              followEnd.current = true;
              if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            }}><ArrowDown size={18} /></button>
        )}
        {failed && (
          <button className="failed-draft" type="button" disabled={pasting} onClick={session.recover}>
            <RotateCcw size={14} /> <span className="truncate">恢复草稿「{promptLabel(failed.text, failed.file)}」</span>
          </button>
        )}
        <motion.div className="composer-box" layout={reduce ? false : "position"}
          layoutDependency={hasTurns} transition={{ layout: SPRING.snappy }}>
          <AttachmentPreview file={file} remove={() => edit({ file: undefined })} />
          {file && <div className="attachment-cost">{recipient ? "使用 1 次委托附件额度" : `本次提问消耗 ${modeConfig.cost} 算力`}</div>}
          <MessageTextarea
            ref={textareaRef} device={state.device} act={act} notify={notify}
            file={file} setFile={file => edit({ file })} onPasting={setPasting}
            value={text}
            maxLength={200}
            rows={1}
            placeholder={file ? "补充一句话（选填）" : waiting ? "先写下一个问题…" : selectedModel ? `问问${selectedModel.name}…` : hasTurns ? "继续提问" : "问问另一位碳基小模型"}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !window.matchMedia("(pointer: coarse)").matches) {
                event.preventDefault();
                if (!event.repeat) submitQuestion();
              }
            }}
            aria-label="输入问题"
            aria-describedby={waiting ? composerHintId : undefined}
          />
          <div className="composer-tools">
            <MediaButtons device={state.device} act={act} notify={notify} disabled={pasting} setFile={file => edit({ file })} />
            <PreferencePicker value={preference} change={preference => edit({ preference })} />
            {!recipient && <ThinkingControl level={level} mode={mode} open={panel === "level"}
              onChange={setLevel} onToggle={() => setPanel(panel === "level" ? null : "level")}
              onClose={closePanel} />}
            <span className="composer-spacer" />
            {text.length >= 160 && <span className="composer-count">{text.length}/200</span>}
            <ModelPicker models={state.favorites ?? []} recipient={recipient} choose={id => {
              edit({ recipient: id });
              textareaRef.current?.focus({ preventScroll: true });
            }} randomPrompt={randomPrompt} />
            <motion.button className="send-btn" disabled={!canSend} onClick={submitQuestion}
              whileTap={reduce ? undefined : { scale: .91 }} transition={SPRING.snappy}
              aria-label="发送问题" title={waiting ? waitingHint : recipient ? `发送给${selectedModel?.name ?? "指定模型"}` : `发送问题，消耗 ${modeConfig.cost} 算力`}>
              {sending || pasting ? <Loader2 size={18} className="spin" /> : (
                <motion.span key={canSend ? "ready" : "empty"}
                  initial={reduce || !canSend ? false : { y: 5, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }} transition={SPRING.snappy}>
                  <ArrowUp size={21} />
                </motion.span>
              )}
            </motion.button>
          </div>
        </motion.div>
        {!hasTurns && (
          <div className="chat-suggestion-row">
            {SUGGESTIONS.map(({ Icon, label, prompt, mode: suggestedMode }, index) => (
              <RiseIn key={label} distance={10} delay={0.06 * index}>
                <button className="chat-suggestion" disabled={sending} onClick={() => {
                  edit({ preference: suggestedMode });
                  setText(prompt);
                  textareaRef.current?.focus();
                }}>
                  <Icon size={16} />{label}
                </button>
              </RiseIn>
            ))}
          </div>
        )}
      </div>
      <p id={composerHintId} className="composer-disclaimer" aria-live="polite">
        {waiting ? waitingHint : unavailable ? "这位小模型暂时不能接收委托，请切换小模型" :
          recipient ? "消息将送到对方的「收到的委托」，不参与随机匹配" :
          hasTurns ? "碳基小模型也可能犯错误，请仔细检查回答" : PRODUCT_TAGLINE}
      </p>

      {reportTarget && <ReportDialog {...reportTarget} onClose={() => setReportTarget(null)} act={act} notify={notify} />}
      {shareTarget && <ShareDialog {...shareTarget} onClose={() => setShareTarget(null)} act={act} notify={notify} />}

      <Modal open={!!favoriteTarget} title="添加为喜欢的小模型" onClose={() => setFavoriteTarget(null)}>
        <p>花 {PRICES.favoriteModel} 算力添加「{favoriteTarget?.worker_name}」。以后在发送键旁选中 Ta，就能直接发委托。</p>
        <p className="favorite-note">Ta 会收到匿名提醒，不会看到是谁添加的。</p>
        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={() => setFavoriteTarget(null)}>取消</button>
          <button type="button" className="pill-btn" onClick={() => void saveFavorite()}>确认添加</button>
        </div>
      </Modal>

      <Modal open={!!cancelTarget} title="要取消回答吗？" onClose={() => setCancelTarget(null)}>
        <p>已经有碳基小模型在回答了。现在取消会结束对方的作答，本次提问的 {cancelTarget?.reward} 算力不退回。</p>
        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={() => setCancelTarget(null)}>继续等待</button>
          <button type="button" className="pill-btn danger" onClick={() => cancelTarget && void cancel(cancelTarget)}>确认取消</button>
        </div>
      </Modal>
      <Modal open={revealOpen} title="可用算力不足" onClose={() => setRevealOpen(false)}>
        <p>当前还剩 {state.device.credits} 算力。回答别人的问题，就能赚到算力。</p>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={onOpenTokens}>查看算力</button>
          <button className="pill-btn" onClick={onGoWorker}>我来答</button>
        </div>
      </Modal>
    </main>
  );
}

export default ChatView;
