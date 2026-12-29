"use client";

/* eslint-disable @next/next/no-img-element */

import {
  ArrowUp,
  Brain,
  Brush,
  Check,
  ArrowDown, BookOpen, ChevronDown, ChevronRight, Heart,
  Copy,
  Dices,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageCircle,
  Mic,
  Plus,
  RotateCcw,
  Share2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
} from "react";
import { Modal } from "./Ui";
import { motion, useReducedMotion } from "motion/react";
import { SPRING, pageTransition } from "@/lib/motion";
import { AnchoredPanel } from "./AnchoredPanel";
import {
  MODES,
  MODE_ORDER,
  PROMPTS,
  REPORT_REASONS,
  THINKING_LABELS,
  PRICES,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
  type Mode,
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
  onOpenProjects: (id?: string) => void;
  notify: (message: string, type?: "ok" | "error") => void;
  selectedRoom: string | null;
  targetQuestion?: string;
  onRoomStarted: (roomId: string) => void;
}

const SUGGESTIONS = [
  { Icon: Heart, label: "聊聊今天", prompt: "今天有点累，可以陪我聊一会儿吗？", mode: "normal" },
  { Icon: Brush, label: "画一张图", prompt: "画一只正在值班的碳基小模型。", mode: "draw" },
  { Icon: BookOpen, label: "讲个故事", prompt: "给我讲一个只有三句话的悬疑故事。", mode: "normal" },
] as const;

const MODE_HINTS = {
  photo: "想让对方拍一张什么照片？",
  draw: "描述一下你想让对方画的内容",
  voice: "想听对方说点什么？",
};

const MODE_ICONS = {
  normal: MessageCircle,
  photo: ImageIcon,
  draw: Brush,
  voice: Mic,
} satisfies Record<Mode, typeof MessageCircle>;

function getErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "操作失败，请稍后再试";
}

const swallowHandledError = () => undefined;

function CarbonSignal({ assigned }: { assigned: boolean }) {
  return (
    <svg
      className={cn("carbon-signal", assigned && "is-assigned")}
      viewBox="0 0 76 30"
      aria-hidden="true"
    >
      <path className="signal-track" d="M2 15 H12 L17 11 L22 19 L28 5 L35 25 L41 10 L47 18 L53 13 L58 15 H74" />
      <path className="signal-wave" d="M2 15 H12 L17 11 L22 19 L28 5 L35 25 L41 10 L47 18 L53 13 L58 15 H74" />
    </svg>
  );
}

function WaitState({
  question,
  hasWorkers,
  onGoWorker,
}: {
  question: QuestionRecord;
  hasWorkers: boolean;
  onGoWorker: () => void;
}) {
  const assigned = question.status === "assigned";
  return (
    <div className="chat-wait-card" role="status">
      <CarbonSignal assigned={assigned} />
      {assigned ? "有人接下了你的问题，正在回答…" : hasWorkers ? "正在匹配值班的碳基小模型…" : "正在等待碳基小模型上线…"}
      {!assigned && !hasWorkers && <button onClick={onGoWorker}>我去值班</button>}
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
    if (!preview) return;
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
    anchor.download = `${PRODUCT_NAME}-${question.id.slice(0, 8)}.${preview.startsWith("data:image/webp") ? "webp" : "png"}`;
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
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    try {
      await act("report_answer", {
        answerId: answer.id,
        reason,
        block,
        blockOnly,
      });
      notify(blockOnly ? "已屏蔽这位模型" : block ? "已提交举报并屏蔽这位模型" : "举报已提交", "ok");
      onClose();
    } catch {
      swallowHandledError();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open title={blockOnly ? "屏蔽这位模型？" : "举报回答"} onClose={onClose} dismissible={!submitting}>
        <p>{blockOnly ? "屏蔽后，这位模型将不再回答你的问题。可以在设置里解除屏蔽。" : "问题：" + truncate(question.text, 48)}</p>
        {!blockOnly && (
          <div className="field">
            <label htmlFor="report-reason">举报原因</label>
            <select
              id="report-reason"
              disabled={submitting}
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
            disabled={submitting}
            onChange={(event) => setBlock(event.target.checked)}
          />
          <span>同时屏蔽这位模型</span>
        </label>}
        <div className="modal-actions">
          <button className="ghost-btn" disabled={submitting} onClick={onClose}>取消</button>
          <button
            className="pill-btn danger"
            disabled={submitting}
            onClick={() => void submit()}
          >
            {submitting && <Loader2 size={15} className="spin" />}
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
  onOpenProjects,
  notify,
  targetQuestion,
  selectedRoom,
  onRoomStarted,
}: ChatViewProps) {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<Mode>("normal");
  const [level, setLevel] = useState(3);
  const [text, setText] = useState("");
  const [panel, setPanel] = useState<"mode" | "level" | null>(null);
  const [sending, setSending] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  type Target = { question: QuestionRecord; answer: AnswerRecord };
  const [reportTarget, setReportTarget] = useState<(Target & { blockOnly: boolean }) | null>(null);
  const [shareTarget, setShareTarget] = useState<Target | null>(null);
  const [projectTarget, setProjectTarget] = useState<Target | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [adultPrompt, setAdultPrompt] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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
  const ModeIcon = MODE_ICONS[mode];
  const hasWorkers = state.online.workers > 0;
  const hasTurns = visibleQuestions.length > 0;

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

  async function submitQuestion(confirmed?: string) {
    const cleanText = confirmed ?? text.trim();
    if (sending || !cleanText) return;
    if (state.device.credits < modeConfig.cost) {
      setRevealOpen(true);
      return;
    }
    if (modeConfig.adult && !state.device.adult && !confirmed) {
      setAdultPrompt(cleanText);
      return;
    }
    setSending(true);
    try {
      const result = await act("ask", {
        text: cleanText, mode, level,
        newRoom: !selectedRoom,
        roomId: selectedRoom,
        context: visibleQuestions.filter((q) => q.answer).slice(-3).map((q) => q.id),
      }) as { roomId: string };
      setText("");
      followEnd.current = true;
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      onRoomStarted(result.roomId);
      textareaRef.current?.focus({ preventScroll: true });
    } catch {
      // Keep the question in the composer when sending fails.
    } finally {
      setSending(false);
    }
  }

  const runAction = async (
    action: string,
    payload: Record<string, unknown>,
    success?: string,
  ) => {
    if (pendingAction) return;
    setPendingAction(action);
    try {
      const data = await act(action, payload);
      if (success) notify(success);
      return data;
    } catch {
      return;
    } finally {
      setPendingAction(null);
    }
  };

  const handleRate = (answer: AnswerRecord, value: "up" | "down" | "none") => {
    void runAction("rate", { answerId: answer.id, value });
  };

  const handleSuper = (answer: AnswerRecord) => {
    if (state.device.credits < PRICES.superLike) return setRevealOpen(true);
    void runAction("super", { answerId: answer.id }, "已送出超级赞");
  };

  const handleProject = async (question: QuestionRecord, answer: AnswerRecord) => {
    const data = await runAction("create_project", {
      questionId: question.id,
      answerId: answer.id,
      title: truncate(question.text, 24),
    }) as { project_id: string } | undefined;
    if (data) {
      setProjectTarget(null);
      onOpenProjects(data.project_id);
    }
  };

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      notify("回答已复制");
    } catch {
      notify("复制失败，请手动选择文本", "error");
    }
  };

  const randomPrompt = () => {
    const pool = PROMPTS[mode].filter((prompt) => prompt !== text);
    setText(pool[Math.floor(Math.random() * pool.length)]);
    textareaRef.current?.focus();
  };

  const modeButton = useRef<HTMLButtonElement>(null);
  const levelButton = useRef<HTMLButtonElement>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  const [confirming, setConfirming] = useState(false);

  const confirmAdult = async () => {
    if (confirming) return;
    setConfirming(true);
    try {
      await act("set_adult");
      setAdultPrompt(null);
      if (adultPrompt) await submitQuestion(adultPrompt);
    } catch {
      swallowHandledError();
    } finally {
      setConfirming(false);
    }
  };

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
              <div className="chat-turn-group" key={question.id}
                ref={question.id === targetQuestion ? targetRef : undefined}>
                <ChatMessage
                  question={question}
                  reveal={!settledAnswerIds.has(question.id)}
                  busy={pendingAction !== null}
                  onRate={handleRate}
                  onSuper={handleSuper}
                  onReport={(question, answer, blockOnly) =>
                    setReportTarget({ question, answer, blockOnly: Boolean(blockOnly) })}
                  onProject={(question, answer) => setProjectTarget({ question, answer })}
                  onShare={(question, answer) => setShareTarget({ question, answer })}
                  onCopy={(content) => void handleCopy(content)}
                />
                {!question.answer && question.status !== "expired" && (
                  <RiseIn distance={10}>
                    <WaitState question={question} hasWorkers={hasWorkers} onGoWorker={onGoWorker} />
                  </RiseIn>
                )}
                {question.status === "expired" && question.id === visibleQuestions.at(-1)?.id && (
                  <div className="chat-retry-row">
                    <button className="ghost-btn small" disabled={sending} onClick={() => {
                      setMode(question.mode);
                      setLevel(question.thinking_level);
                      setText(question.text);
                      textareaRef.current?.focus();
                    }}><RotateCcw size={14} /> 重新编辑</button>
                    <button className="ghost-btn small" onClick={onGoWorker}>去值班</button>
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
            <h1>今天想问人类什么？</h1>
          </motion.div>
        )}
        {showLatest && hasTurns && (
          <button className="icon-btn jump-latest" aria-label="滚动到最新消息"
            onClick={() => {
              followEnd.current = true;
              if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            }}><ArrowDown size={18} /></button>
        )}
        <motion.div className="composer-box" layout={reduce ? false : "position"}
          layoutDependency={hasTurns} transition={{ layout: SPRING.snappy }}>
          <textarea
            ref={textareaRef}
            value={text}
            maxLength={200}
            rows={1}
            readOnly={sending}
            placeholder={mode === "normal" ? (hasTurns ? "继续提问" : "问问另一位碳基小模型") : MODE_HINTS[mode]}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !window.matchMedia("(pointer: coarse)").matches) {
                event.preventDefault();
                if (text.trim() && !event.repeat) void submitQuestion();
              }
            }}
            aria-label="输入问题"
          />
          <div className="composer-tools">
            <button className={cn("mode-picker-btn", mode !== "normal" && "labeled")} ref={modeButton} disabled={sending}
              onClick={() => setPanel(panel === "mode" ? null : "mode")}
              aria-label="选择输出模式" aria-expanded={panel === "mode"} title="选择回答方式">
              {mode === "normal" ? (
                <motion.span animate={{ rotate: panel === "mode" ? 45 : 0 }} transition={SPRING.snappy}>
                  <Plus size={20} />
                </motion.span>
              ) : <><ModeIcon size={17} />{modeConfig.shortLabel}</>}
            </button>
            <button className="thinking-trigger" ref={levelButton} disabled={sending}
              onClick={() => setPanel(panel === "level" ? null : "level")}
              aria-label="调整算力档位" aria-expanded={panel === "level"} title="调整回答时间">
              <Brain size={17} />
              <motion.span key={level} initial={reduce ? false : { opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}>{THINKING_LABELS[level - 1]}</motion.span>
              <ChevronDown size={13} />
            </button>
            <span className="composer-spacer" />
            {text.length >= 160 && <span className="composer-count">{text.length}/200</span>}
            <button className="icon-btn" onClick={randomPrompt} disabled={sending}
              aria-label="随机来一题" title="随机来一题"><Dices size={19} /></button>
            <motion.button className="send-btn" disabled={sending || !text.trim()} onClick={() => void submitQuestion()}
              whileTap={reduce ? undefined : { scale: .91 }} transition={SPRING.snappy}
              aria-label="发送问题" title={`发送问题，消耗 ${modeConfig.cost} 算力`}>
              {sending ? <Loader2 size={18} className="spin" /> : (
                <motion.span key={text.trim() ? "ready" : "empty"}
                  initial={reduce || !text.trim() ? false : { y: 5, opacity: 0 }}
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
                  setMode(suggestedMode);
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
      <p className="composer-disclaimer">
        {hasTurns ? "每轮可能由不同的人回答，请保护个人隐私。" : PRODUCT_TAGLINE}
      </p>

      {panel === "mode" && (
        <AnchoredPanel anchor={modeButton} label="回答方式" close={closePanel}>
          <div className="chat-panel-head">回答方式</div>
          {MODE_ORDER.map((item) => {
            const config = MODES[item];
            const Icon = MODE_ICONS[item];
            return (
              <button key={item} className="mode-option" aria-pressed={mode === item}
                onClick={() => {
                  setMode(item);
                  closePanel();
                  textareaRef.current?.focus();
                }}>
                <Icon size={17} />
                <span>{config.label}{config.adult && <small>18+</small>}</span>
                <span className="mode-price">{config.cost} 算力</span>
                {mode === item && <Check size={16} />}
              </button>
            );
          })}
          <button className="mode-token-link" onClick={() => { closePanel(); onOpenTokens(); }}>
            剩余 {state.device.credits} 算力 <ChevronRight size={14} />
          </button>
        </AnchoredPanel>
      )}
      {panel === "level" && (
        <AnchoredPanel anchor={levelButton} label="算力档位" close={closePanel}>
          <div className="chat-panel-head">算力档位 · 不额外扣费</div>
          {THINKING_LABELS.map((label, index) => (
            <button className="mode-option budget-option" key={label} aria-pressed={level === index + 1}
              onClick={() => {
                setLevel(index + 1);
                closePanel();
                textareaRef.current?.focus();
              }}>
              <span>{label}</span>
              <span className="mode-price">回答时间 {modeConfig.seconds[index]} 秒</span>
              {level === index + 1 && <Check size={16} />}
            </button>
          ))}
        </AnchoredPanel>
      )}

      {reportTarget && <ReportDialog {...reportTarget} onClose={() => setReportTarget(null)} act={act} notify={notify} />}
      {shareTarget && <ShareDialog {...shareTarget} onClose={() => setShareTarget(null)} act={act} notify={notify} />}

      <Modal open={!!projectTarget} title="建立长期项目？" onClose={() => setProjectTarget(null)} dismissible={!pendingAction}>
        <p>与这位碳基小模型继续对话。新建项目需要 {PRICES.createProject} 算力。</p>
        <div className="modal-actions">
          <button className="ghost-btn" disabled={!!pendingAction} onClick={() => setProjectTarget(null)}>取消</button>
          <button className="pill-btn" disabled={!!pendingAction} onClick={() => {
            if (projectTarget) void handleProject(projectTarget.question, projectTarget.answer);
          }}>{pendingAction ? "正在建立…" : "继续"}</button>
        </div>
      </Modal>

      <Modal open={revealOpen} title="可用算力不足" onClose={() => setRevealOpen(false)}>
        <p>当前还剩 {state.device.credits} 算力。你可以去值班，回答问题赚取算力。</p>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={onOpenTokens}>查看算力</button>
          <button className="pill-btn" onClick={onGoWorker}>去值班</button>
        </div>
      </Modal>
      <Modal open={!!adultPrompt} title="确认已满 18 周岁" onClose={() => setAdultPrompt(null)} dismissible={!confirming}>
        <p>图片和语音模式仅限成年人使用。请确认你已满 18 周岁，并同意不发送色情、暴力或违法内容。</p>
        <div className="modal-actions">
          <button className="ghost-btn" disabled={confirming} onClick={() => setAdultPrompt(null)}>取消</button>
          <button className="pill-btn" disabled={confirming} onClick={() => void confirmAdult()}>
            {confirming ? "正在确认…" : "确认并发送"}
          </button>
        </div>
      </Modal>
    </main>
  );
}

export default ChatView;
