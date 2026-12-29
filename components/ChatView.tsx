"use client";

/* eslint-disable @next/next/no-img-element */

import {
  ArrowUp,
  Brush,
  Check,
  ArrowDown, BookOpen, ChevronRight, Heart,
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
import type { useChatSession } from "./useChatSession";
import type { Change } from "@/lib/optimistic";
import { motion, useReducedMotion } from "motion/react";
import { SPRING, pageTransition } from "@/lib/motion";
import { ThinkingControl } from "./ThinkingControl";
import { AnchoredPanel } from "./AnchoredPanel";
import {
  MODES,
  MODE_ORDER,
  PROMPTS,
  REPORT_REASONS,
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
  onStartProject: (answerId: string, questionId: string, title: string) => void;
  notify: (message: string, type?: "ok" | "error") => void;
  session: ReturnType<typeof useChatSession>;
  pending: Change[];
}

const SUGGESTIONS = [
  { Icon: Heart, label: "陪我聊聊", prompt: "今天有点累，可以陪我聊一会儿吗？", mode: "normal" },
  { Icon: Brush, label: "画一张图", prompt: "画一只假装在认真上班的小猫。", mode: "draw" },
  { Icon: BookOpen, label: "来个故事", prompt: "给我讲一个只有三句话的悬疑故事。", mode: "normal" },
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

const REPLY_ACTIVITY: Record<Mode, string> = {
  normal: "正在思考中",
  draw: "正在构思画面",
  photo: "正在准备照片",
  voice: "正在酝酿语气",
};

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

  const message = assigned ? REPLY_ACTIVITY[question.mode] : QUEUE_THOUGHTS[index];
  return (
    <div className="chat-wait-card">
      <span className="sr-only" role="status">
        {assigned ? "已有碳基小模型接题，正在回答" : "排队中，等待碳基小模型接题"}
      </span>
      <span className="thought-line" aria-hidden>
        <i className="thought-dot" />
        <motion.span key={message} initial={reduce ? false : { y: 3, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }} className="thought-label">{message}…</motion.span>
      </span>
      {!assigned && <span className="queue-note" aria-hidden>排队中</span>}
      {!assigned && !hasWorkers && <button onClick={onGoWorker}>换我答题</button>}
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
  onStartProject,
  notify,
  session,
  pending,
}: ChatViewProps) {
  const reduce = useReducedMotion();
  const { roomId: selectedRoom, questionId: targetQuestion, draft, sending, failed, edit } = session;
  const { mode, text, level } = draft;
  const setMode = (mode: Mode) => edit({ mode });
  const setText = (text: string) => edit({ text });
  const setLevel = (level: number) => edit({ level });
  const [panel, setPanel] = useState<"mode" | "level" | null>(null);
  const creatingProject = pending.some((change) => change.action === "create_project");
  type Target = { question: QuestionRecord; answer: AnswerRecord };
  const [reportTarget, setReportTarget] = useState<(Target & { blockOnly: boolean }) | null>(null);
  const [shareTarget, setShareTarget] = useState<Target | null>(null);
  const [projectTarget, setProjectTarget] = useState<Target | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [adultPrompt, setAdultPrompt] = useState(false);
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
  const hasWorkers = state.online.workers > Number(state.worker.online);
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

  function submitQuestion(confirmAdult = false) {
    if (sending || !text.trim()) return;
    if (state.device.credits < modeConfig.cost) {
      setRevealOpen(true);
      return;
    }
    if (modeConfig.adult && !state.device.adult && !confirmAdult) {
      setAdultPrompt(true);
      return;
    }
    setAdultPrompt(false);
    followEnd.current = true;
    const context = visibleQuestions.filter((q) => q.answer).slice(-3).map((q) => q.id);
    void session.send(act, context, confirmAdult);
    textareaRef.current?.focus({ preventScroll: true });
  }

  const handleRate = useCallback((answer: AnswerRecord, value: "up" | "down" | "none") => {
    void act("rate", { answerId: answer.id, value }).catch(swallowHandledError);
  }, [act]);

  const handleSuper = useCallback((answer: AnswerRecord) => {
    if (state.device.credits < PRICES.superLike) return setRevealOpen(true);
    void act("super", { answerId: answer.id }).catch(swallowHandledError);
  }, [act, state.device.credits]);

  const handleProject = useCallback((question: QuestionRecord, answer: AnswerRecord) => {
    setProjectTarget({ question, answer });
  }, []);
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
    const pool = PROMPTS[mode].filter((prompt) => prompt !== text);
    setText(pool[Math.floor(Math.random() * pool.length)]);
    textareaRef.current?.focus();
  };

  const modeButton = useRef<HTMLButtonElement>(null);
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
                  onProject={handleProject}
                  onShare={handleShare}
                  onCopy={handleCopy}
                />
                {question.id.startsWith("sending:") ? (
                  <span className="sending-line" role="status">正在发送…</span>
                ) : !question.answer && question.status !== "expired" && (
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
          <button className="failed-draft" type="button" onClick={session.recover}>
            <RotateCcw size={14} /> <span className="truncate">恢复{MODES[failed.mode].shortLabel}草稿「{failed.text}」</span>
          </button>
        )}
        <motion.div className="composer-box" layout={reduce ? false : "position"}
          layoutDependency={hasTurns} transition={{ layout: SPRING.snappy }}>
          <textarea
            ref={textareaRef}
            value={text}
            maxLength={200}
            rows={1}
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
            <button className={cn("mode-picker-btn", mode !== "normal" && "labeled")} ref={modeButton}
              onClick={() => setPanel(panel === "mode" ? null : "mode")}
              aria-label="选择输出模式" aria-expanded={panel === "mode"} title="选择本次回答方式">
              {mode === "normal" ? (
                <motion.span animate={{ rotate: panel === "mode" ? 45 : 0 }} transition={SPRING.snappy}>
                  <Plus size={20} />
                </motion.span>
              ) : <><ModeIcon size={17} />{modeConfig.shortLabel}</>}
            </button>
            <ThinkingControl level={level} mode={mode} open={panel === "level"}
              onChange={setLevel} onToggle={() => setPanel(panel === "level" ? null : "level")}
              onClose={closePanel} />
            <span className="composer-spacer" />
            {text.length >= 160 && <span className="composer-count">{text.length}/200</span>}
            <button className="icon-btn" onClick={randomPrompt}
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
        {hasTurns ? "碳基小模型也可能犯错误，请仔细检查回答" : PRODUCT_TAGLINE}
      </p>

      {panel === "mode" && (
        <AnchoredPanel anchor={modeButton} label="回答方式" close={closePanel}>
          <div className="chat-panel-head">本次回答方式 · 发完自动切回文字</div>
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

      {reportTarget && <ReportDialog {...reportTarget} onClose={() => setReportTarget(null)} act={act} notify={notify} />}
      {shareTarget && <ShareDialog {...shareTarget} onClose={() => setShareTarget(null)} act={act} notify={notify} />}

      <Modal open={!!projectTarget} title="建立长期项目？" onClose={() => setProjectTarget(null)} dismissible={!creatingProject}>
        <p>与这位碳基小模型继续对话。新建项目需要 {PRICES.createProject} 算力。</p>
        <div className="modal-actions">
          <button className="ghost-btn" disabled={creatingProject} onClick={() => setProjectTarget(null)}>取消</button>
          <button className="pill-btn" disabled={creatingProject} onClick={() => {
            if (!projectTarget || creatingProject) return;
            const { question, answer } = projectTarget;
            onStartProject(answer.id, question.id, truncate(question.text, 24));
          }}>{creatingProject ? "正在建立…" : "继续"}</button>
        </div>
      </Modal>

      <Modal open={revealOpen} title="可用算力不足" onClose={() => setRevealOpen(false)}>
        <p>当前还剩 {state.device.credits} 算力。回答别人的问题，就能赚到算力。</p>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={onOpenTokens}>查看算力</button>
          <button className="pill-btn" onClick={onGoWorker}>我来答</button>
        </div>
      </Modal>
      <Modal open={!!adultPrompt} title="确认已满 18 周岁" onClose={() => setAdultPrompt(false)}>
        <p>图片和语音模式仅限成年人使用。请确认你已满 18 周岁，并同意不发送色情、暴力或违法内容。</p>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={() => setAdultPrompt(false)}>取消</button>
          <button className="pill-btn" onClick={() => submitQuestion(true)}>
            确认并发送
          </button>
        </div>
      </Modal>
    </main>
  );
}

export default ChatView;
