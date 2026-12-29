"use client";

/* eslint-disable @next/next/no-img-element */

import {
  ArrowUp,
  Brain,
  Brush,
  Check,
  ChevronDown,
  CircleStop,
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
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  MODES,
  MODE_ORDER,
  PROMPTS,
  REPORT_REASONS,
  THINKING_LABELS,
  WAIT_LINES,
  type Mode,
} from "@/lib/config";
import type { AnswerRecord, AppState, QuestionRecord } from "@/lib/types";
import { cn, formatTime, modelColors, truncate } from "@/lib/utils";
import { ChatMessage } from "./ChatMessage";
import "./chat.css";

interface ChatViewProps {
  state: AppState;
  act: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  refresh: () => Promise<void>;
  onGoWorker: () => void;
  onOpenTokens: () => void;
  onOpenProjects: (id?: string) => void;
  notify: (message: string, type?: "ok" | "error") => void;
  startFreshRoom?: boolean;
}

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

function WaitState({
  question,
  hasWorkers,
  onGoWorker,
  onDemo,
  busy,
}: {
  question: QuestionRecord;
  hasWorkers: boolean;
  onGoWorker: () => void;
  onDemo: () => void;
  busy: boolean;
}) {
  const [lineIndex, setLineIndex] = useState(0);
  const lines = WAIT_LINES[question.mode] ?? WAIT_LINES.normal;

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLineIndex((value) => (value + 1) % lines.length);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [lines.length]);

  return (
    <div className="chat-wait-card">
      <div className="chat-wait-head">
        <span className="text-mark thinking-mark" aria-hidden="true">碳</span>
        <div>
          <strong>{lines[lineIndex]}</strong>
          <span>
            {question.status === "assigned"
              ? "一位碳基小模型已接单，正在组织输出"
              : hasWorkers
                ? "模型池正在按先后顺序派单"
                : "模型池目前安静得有点可疑"}
          </span>
        </div>
        <div className="thinking-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </div>
      <div className="chat-wait-bar">
        <i />
      </div>
      {!hasWorkers && (
        <div className="chat-no-worker">
          <div>
            <Sparkles size={16} />
            <span>没有真人值班？可以先看看演示值班员，也可以亲自上场赚算力。</span>
          </div>
          <div className="row wrap">
            <button className="ghost-btn small" onClick={onGoWorker}>
              换我当模型
            </button>
            <button
              className="pill-btn small"
              disabled={busy}
              onClick={onDemo}
            >
              {busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              演示模型回答
            </button>
          </div>
        </div>
      )}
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
    const lastIndex = result.length - 1;
    let last = result[lastIndex];
    while (context.measureText(`${last}…`).width > maxWidth && last.length > 1) {
      last = last.slice(0, -1);
    }
    if (last.length < text.length) result[lastIndex] = `${last.slice(0, -1)}…`;
  }
  return result;
}

function drawShareCard(question: QuestionRecord, answer: AnswerRecord) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const colors = modelColors(answer.worker_color);

  const background = context.createLinearGradient(0, 0, 1200, 630);
  background.addColorStop(0, "#111216");
  background.addColorStop(1, colors[0]);
  context.fillStyle = background;
  context.fillRect(0, 0, 1200, 630);

  context.globalAlpha = 0.16;
  context.fillStyle = "#ffffff";
  for (let index = 0; index < 8; index += 1) {
    context.beginPath();
    context.arc(1030 + (index % 3) * 38, 80 + index * 65, 110 + index * 8, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;

  context.fillStyle = "rgba(255,255,255,.76)";
  context.font = "600 25px system-ui, sans-serif";
  context.fillText("碳基小模型", 74, 86);
  context.fillStyle = "rgba(255,255,255,.46)";
  context.font = "400 21px system-ui, sans-serif";
  context.fillText("100% 碳基参数 · 0% 硅基算力", 220, 86);

  context.fillStyle = "rgba(255,255,255,.10)";
  context.beginPath();
  context.roundRect(74, 126, 1052, 93, 28);
  context.fill();
  context.fillStyle = "rgba(255,255,255,.78)";
  context.font = "500 29px system-ui, sans-serif";
  context.fillText(
    wrapCanvasText(context, question.text, 940, 1)[0] || question.text,
    112,
    184,
  );

  context.fillStyle = "rgba(255,255,255,.94)";
  context.beginPath();
  context.roundRect(74, 246, 1052, 290, 32);
  context.fill();

  context.fillStyle = "#16171b";
  context.font = "650 27px system-ui, sans-serif";
  context.fillText(`回答来自 · ${answer.worker_name || "匿名碳基模型"}`, 116, 312);

  context.fillStyle = "#25262b";
  context.font = "500 34px system-ui, sans-serif";
  const lines = wrapCanvasText(
    context,
    answer.text || "这是一段来自真实碳基小模型的回答。",
    920,
    4,
  );
  lines.forEach((line, index) => {
    context.fillText(line, 116, 376 + index * 48);
  });

  context.fillStyle = "rgba(255,255,255,.72)";
  context.font = "450 22px system-ui, sans-serif";
  context.fillText("最古老，也最新鲜的人工智能。", 74, 586);
  return canvas.toDataURL("image/png");
}

function ShareDialog({
  question,
  answer,
  onClose,
  act,
  notify,
}: ShareDialogProps) {
  const [preview, setPreview] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setPreview(drawShareCard(question, answer));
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
    anchor.download = `碳基小模型-${question.id.slice(0, 8)}.png`;
    anchor.click();
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="modal-card wide share-dialog" role="dialog" aria-modal="true" aria-label="分享碳基回答">
        <div className="share-head">
          <div>
            <span className="share-kicker">碳基模型输出认证书</span>
            <h2>把这份回答分享出去</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={19} />
          </button>
        </div>
        <div className="share-preview">
          {preview ? <img src={preview} alt="分享卡片预览" /> : <div className="skeleton" />}
        </div>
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
                  `我问了碳基小模型：“${truncate(question.text, 70)}”`,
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
                      title: "碳基小模型的回答",
                      text: truncate(question.text, 70),
                      url: shareUrl,
                    });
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
      </div>
    </div>
  );
}

interface ReportDialogProps {
  question: QuestionRecord;
  answer: AnswerRecord;
  blockOnly: boolean;
  onClose: () => void;
  act: ChatViewProps["act"];
  refresh: ChatViewProps["refresh"];
  notify: ChatViewProps["notify"];
}

function ReportDialog({
  question,
  answer,
  blockOnly,
  onClose,
  act,
  refresh,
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
      });
      await refresh();
      notify(block ? "已提交并禁用该模型" : "举报已提交，运营会尽快核对", "ok");
      onClose();
    } catch {
      swallowHandledError();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="举报回答">
        <h2>{blockOnly ? "禁用这位碳基模型？" : "举报这条回答"}</h2>
        <p>
          问题：“{truncate(question.text, 48)}”。请选择最符合实际情况的原因。
        </p>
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
        <label className="check-row">
          <input
            type="checkbox"
            checked={block}
            disabled={blockOnly}
            onChange={(event) => setBlock(event.target.checked)}
          />
          <span>同时停止该模型继续回答我的问题</span>
        </label>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={onClose}>取消</button>
          <button
            className={cn("pill-btn", !blockOnly && "danger")}
            disabled={submitting}
            onClick={() => void submit()}
          >
            {submitting && <Loader2 size={15} className="spin" />}
            {blockOnly ? "确认禁用" : "提交举报"}
          </button>
        </div>
      </div>
    </div>
  );
}

function RevealDialog({
  deviceCredits,
  onGoWorker,
  onOpenTokens,
  onClose,
}: {
  deviceCredits: number;
  onGoWorker: () => void;
  onOpenTokens: () => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal-card reveal-card" role="dialog" aria-modal="true" aria-label="碳基小模型揭示">
        <div className="reveal-avatar">
          <span className="text-mark xl" aria-hidden="true">碳</span>
          <span className="reveal-label">100% 碳基参数</span>
        </div>
        <h2>你的算力余额见底了。</h2>
        <p className="reveal-lead">
          其实，你一直在和真实的人类聊天。这里没有 GPU 集群，
          只有一群认真扮演 AI 的碳基小模型。
        </p>
        <div className="reveal-balance">
          <span>当前余额</span>
          <strong>{deviceCredits} 算力</strong>
        </div>
        <p>下一轮，换你当模型。回答一个真实问题，就能赚回算力。</p>
        <div className="reveal-actions">
          <button className="pill-btn" onClick={onGoWorker}>
            <Sparkles size={17} /> 换我当模型
          </button>
          <button className="ghost-btn" onClick={onOpenTokens}>查看算力中心</button>
          <button className="text-btn reveal-later" onClick={onClose}>先等等</button>
        </div>
      </div>
    </div>
  );
}

export function ChatView({
  state,
  act,
  refresh,
  onGoWorker,
  onOpenTokens,
  onOpenProjects,
  notify,
  startFreshRoom = false,
}: ChatViewProps) {
  const [mode, setMode] = useState<Mode>("normal");
  const [level, setLevel] = useState(3);
  const [text, setText] = useState("");
  const [modeOpen, setModeOpen] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [forceNewRoom, setForceNewRoom] = useState(startFreshRoom);
  const [sending, setSending] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    question: QuestionRecord;
    answer: AnswerRecord;
    blockOnly: boolean;
  } | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    question: QuestionRecord;
    answer: AnswerRecord;
  } | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [adultPrompt, setAdultPrompt] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const questions = useMemo(() => {
    const roomQuestions = state.room_id
      ? state.questions.filter((question) => question.room_id === state.room_id)
      : [];
    return [...roomQuestions].sort(
      (left, right) => Date.parse(left.created_at) - Date.parse(right.created_at),
    );
  }, [state.questions, state.room_id]);

  const visibleQuestions = useMemo(
    () => (forceNewRoom ? [] : questions),
    [forceNewRoom, questions],
  );

  const latestPending = useMemo(
    () =>
      [...visibleQuestions]
        .reverse()
        .find(
          (question) =>
            question.status === "queued" || question.status === "assigned",
        ) ?? null,
    [visibleQuestions],
  );

  const modeConfig = MODES[mode];
  const ModeIcon = MODE_ICONS[mode];
  const hasWorkers = state.online.workers > 0;
  const currentSeconds = modeConfig.seconds[Math.max(0, Math.min(4, level - 1))];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [forceNewRoom, latestPending?.status, visibleQuestions.length]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(160, textarea.scrollHeight)}px`;
  }, [text]);

  const contextIds = useMemo(
    () =>
      visibleQuestions
        .filter((question) => question.status === "answered")
        .slice(-3)
        .map((question) => question.id),
    [visibleQuestions],
  );

  const submitQuestion = useCallback(
    async (options?: {
      demo?: boolean;
      overrideText?: string;
      adultConfirmed?: boolean;
    }) => {
      const cleanText = (options?.overrideText ?? text).trim();
      if (!cleanText) {
        notify("先说点什么吧", "error");
        return;
      }
      if (cleanText.length > 200) {
        notify("问题最多 200 个字符", "error");
        return;
      }
      if (modeConfig.adult && !state.device.adult && !options?.adultConfirmed) {
        setAdultPrompt(true);
        return;
      }
      if (state.device.credits < modeConfig.cost) {
        setRevealOpen(true);
        return;
      }
      setSending(true);
      setDemoBusy(Boolean(options?.demo));
      try {
        await act("ask", {
          text: cleanText,
          mode,
          level,
          demo: Boolean(options?.demo),
          newRoom: forceNewRoom,
          roomId: forceNewRoom ? null : state.room_id,
          context: contextIds,
        });
        if (!options?.demo) {
          setText("");
          setForceNewRoom(false);
        }
        await refresh();
      } catch {
        swallowHandledError();
      } finally {
        setSending(false);
        setDemoBusy(false);
      }
    },
    [
      act,
      contextIds,
      forceNewRoom,
      level,
      mode,
      modeConfig,
      notify,
      refresh,
      state.device.adult,
      state.device.credits,
      state.room_id,
      text,
    ],
  );

  const demoAnswerFor = async (question: QuestionRecord) => {
    if (state.device.credits < MODES[question.mode].cost) {
      setRevealOpen(true);
      return;
    }
    setDemoBusy(true);
    try {
      await act("ask", {
        text: question.text,
        mode: question.mode,
        level: question.thinking_level,
        demo: true,
        newRoom: false,
        roomId: question.room_id,
        context: contextIds,
      });
      await refresh();
      notify("演示值班员已输出回答", "ok");
    } catch {
      swallowHandledError();
    } finally {
      setDemoBusy(false);
    }
  };

  const runAction = async (
    action: string,
    payload: Record<string, unknown>,
    success?: string,
  ) => {
    try {
      await act(action, payload);
      await refresh();
      if (success) notify(success, "ok");
    } catch {
      swallowHandledError();
    }
  };

  const handleRate = (answer: AnswerRecord, value: "up" | "down" | "none") => {
    void runAction("rate", { answerId: answer.id, value });
  };

  const handleSuper = (answer: AnswerRecord) => {
    if (state.device.credits < 1) {
      setRevealOpen(true);
      return;
    }
    void runAction("super", { answerId: answer.id }, "已送出超级赞，模型算力 +1");
  };

  const handleProject = async (question: QuestionRecord, answer: AnswerRecord) => {
    if (state.device.credits < 10) {
      setRevealOpen(true);
      return;
    }
    try {
      const result = (await act("create_project", {
        questionId: question.id,
        answerId: answer.id,
        title: truncate(question.text, 24),
      })) as { project_id?: string } | undefined;
      await refresh();
      notify("长期项目已建立，可以继续聊了", "ok");
      if (result?.project_id) onOpenProjects(result.project_id);
      else onOpenProjects();
    } catch {
      swallowHandledError();
    }
  };

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      notify("回答已复制", "ok");
    } catch {
      notify("复制失败，请手动选择文本", "error");
    }
  };

  const randomPrompt = () => {
    const pool = PROMPTS[mode];
    const next = pool[Math.floor(Math.random() * pool.length)];
    setText(next);
    textareaRef.current?.focus();
  };

  const startNewRoom = () => {
    setForceNewRoom(true);
    setText("");
    textareaRef.current?.focus();
    notify("已准备新对话，发送第一条问题后生效", "ok");
  };

  const confirmAdult = async () => {
    try {
      await act("set_adult", {});
      await refresh();
      setAdultPrompt(false);
      notify("已确认年龄，可以继续发送", "ok");
      if (text.trim()) void submitQuestion({ adultConfirmed: true });
    } catch {
      swallowHandledError();
    }
  };

  return (
    <div className="chat-view">
      <div className="view-scroll" onClick={() => {
        setModeOpen(false);
        setThinkingOpen(false);
      }}>
        <div className="view-inner chat-inner">
          {visibleQuestions.length === 0 ? (
            <section className="empty-hero chat-empty">
              <div className="empty-hero-inner">
                <div className="tagline-pill">
                  <i />
                  100% 碳基参数 · 0% 硅基算力
                </div>
                <div className="chat-hero-wordmark">碳基小模型</div>
                <h1>今天想问点什么？</h1>
                <p>由真实碳基小模型为你生成回答，也会认真露馅。</p>
                <div className="chat-suggestion-row">
                  {["用三句话安慰今天有点累的人", "画一只正在值班的碳基小模型", "讲一个三句话悬疑故事"].map(
                    (suggestion, index) => (
                      <button
                        key={suggestion}
                        className="chat-suggestion"
                        onClick={() => {
                          setMode(index === 1 ? "draw" : "normal");
                          setText(suggestion);
                          textareaRef.current?.focus();
                        }}
                      >
                        {index === 1 ? <Brush size={15} /> : <Sparkles size={15} />}
                        {suggestion}
                      </button>
                    ),
                  )}
                </div>
                <div className="chat-live-stats">
                  <span><i /> {state.online.workers} 位模型值班中</span>
                  <span>{state.online.askers} 位人类正在排队</span>
                </div>
              </div>
            </section>
          ) : (
            <div className="message-list">
              {visibleQuestions.map((question) => {
                const isLatest = question.id === visibleQuestions.at(-1)?.id;
                return (
                  <div key={question.id}>
                    {question.answer && (
                      <div className="chat-turn-time">
                        <span>第 {(visibleQuestions.indexOf(question) || 0) + 1} 轮</span>
                        <span>{formatTime(question.created_at)}</span>
                      </div>
                    )}
                    <ChatMessage
                      question={question}
                      onRate={handleRate}
                      onSuper={handleSuper}
                      onReport={(targetQuestion, answer, blockOnly) =>
                        setReportTarget({
                          question: targetQuestion,
                          answer,
                          blockOnly: Boolean(blockOnly),
                        })
                      }
                      onProject={(targetQuestion, answer) =>
                        void handleProject(targetQuestion, answer)
                      }
                      onShare={(targetQuestion, answer) =>
                        setShareTarget({ question: targetQuestion, answer })
                      }
                      onCopy={(content) => void handleCopy(content)}
                    />
                    {!question.answer &&
                      question.status !== "expired" &&
                      isLatest && (
                        <div className="chat-pending-wrap">
                          <WaitState
                            question={question}
                            hasWorkers={hasWorkers}
                            onGoWorker={onGoWorker}
                            onDemo={() => void demoAnswerFor(question)}
                            busy={demoBusy}
                          />
                        </div>
                      )}
                    {!question.answer &&
                      question.status === "expired" &&
                      isLatest && (
                        <div className="chat-retry-row">
                          <button
                            className="ghost-btn small"
                            onClick={() => void submitQuestion({ overrideText: question.text })}
                          >
                            <RotateCcw size={14} /> 再问一次
                          </button>
                          <button className="ghost-btn small" onClick={onGoWorker}>
                            换我当模型
                          </button>
                        </div>
                      )}
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>
      </div>

      <div className="composer-wrap" onClick={(event) => event.stopPropagation()}>
        <div className="composer">
          {!hasWorkers && !latestPending && (
            <div className="chat-model-pool-notice">
              <span>
                <CircleStop size={15} />
                真人模型池暂时空闲
              </span>
              <button onClick={onGoWorker}>去值班赚算力 →</button>
            </div>
          )}
          <div className="composer-box">
            {modeOpen && (
              <div className="popover left mode-popover">
                <div className="mode-popover-title">
                  <span>选择碳基输出方式</span>
                  <small>算力越高，模型越有耐心</small>
                </div>
                {MODE_ORDER.map((item) => {
                  const config = MODES[item];
                  const Icon = MODE_ICONS[item];
                  const unavailable = state.device.credits < config.cost;
                  return (
                    <button
                      key={item}
                      className={cn("mode-option", mode === item && "active")}
                      onClick={() => {
                        setMode(item);
                        setModeOpen(false);
                      }}
                    >
                      <span
                        className="mode-option-icon"
                        style={{ "--mode-color": config.color } as CSSProperties}
                      >
                        <Icon size={18} />
                      </span>
                      <span>
                        <strong>
                          {config.label}
                          {config.adult && <em className="adult-tag">18+</em>}
                        </strong>
                        <span>{config.description}</span>
                      </span>
                      <span className={cn("mode-option-cost", unavailable && "short")}>
                        {config.cost} 算力
                      </span>
                    </button>
                  );
                })}
                <button className="mode-token-link" onClick={onOpenTokens}>
                  我的算力：{state.device.credits} · 前往算力中心
                </button>
              </div>
            )}

            {thinkingOpen && (
              <div className="popover left thinking-popover">
                <div className="thinking-pop-head">
                  <span>
                    <Brain size={17} />
                    碳基算力档位
                  </span>
                  <strong>{THINKING_LABELS[level - 1]}</strong>
                </div>
                <input
                  className="range"
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={level}
                  onChange={(event) => setLevel(Number(event.target.value))}
                  aria-label="碳基算力档位"
                />
                <div className="range-labels">
                  {THINKING_LABELS.map((label) => (
                    <span key={label} className={label === THINKING_LABELS[level - 1] ? "active" : ""}>
                      {label}
                    </span>
                  ))}
                </div>
                <p>
                  最多等待 {currentSeconds} 秒。
                  {level >= 4
                    ? " 模型会多花几秒假装深度推理，但不额外收费。"
                    : " 这只是时间预算，不是真实 GPU 温度。"}
                </p>
              </div>
            )}

            <textarea
              ref={textareaRef}
              value={text}
              maxLength={200}
              rows={1}
              placeholder={`向碳基小模型提问${mode !== "normal" ? `（${modeConfig.shortLabel}模式）` : ""}…`}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void submitQuestion();
                }
              }}
              aria-label="输入问题"
            />

            <div className="composer-tools">
              <button
                className={cn("tool-btn", modeOpen && "active")}
                onClick={() => {
                  setModeOpen((value) => !value);
                  setThinkingOpen(false);
                }}
                aria-label="选择输出模式"
                aria-expanded={modeOpen}
              >
                <Plus size={21} />
              </button>
              <button
                className="mode-picker-btn"
                onClick={() => {
                  setModeOpen((value) => !value);
                  setThinkingOpen(false);
                }}
                style={{ "--mode-color": modeConfig.color } as CSSProperties}
              >
                <ModeIcon size={16} />
                <span>{modeConfig.shortLabel}</span>
                <small>{modeConfig.cost} 算力</small>
                <ChevronDown size={13} />
              </button>
              <div className="composer-spacer" />
              <button
                className="tool-btn"
                onClick={randomPrompt}
                aria-label="随机来一题"
                title="随机来一题"
              >
                <Dices size={19} />
              </button>
              <button
                className={cn("thinking-trigger", thinkingOpen && "active")}
                onClick={() => {
                  setThinkingOpen((value) => !value);
                  setModeOpen(false);
                }}
                aria-label="调整算力档位"
                aria-expanded={thinkingOpen}
              >
                <Brain size={17} />
                <span>{THINKING_LABELS[level - 1]}</span>
              </button>
              <button
                className="send-btn"
                disabled={sending || !text.trim()}
                onClick={() => void submitQuestion()}
                aria-label="发送问题"
              >
                {sending && !demoBusy ? (
                  <Loader2 size={18} className="spin" />
                ) : (
                  <ArrowUp size={20} />
                )}
              </button>
            </div>
            <div className="composer-foot">
              <span>{`${text.length}/200 字 · 真人模型可能说错，但不会偷偷训练你`}</span>
              <button
                className="composer-new-chat"
                onClick={startNewRoom}
                disabled={visibleQuestions.length === 0}
              >
                <Plus size={13} /> 新对话
              </button>
            </div>
          </div>
          <p className="composer-disclaimer">
            碳基小模型由真实用户扮演，请勿透露敏感个人信息。
          </p>
        </div>
      </div>

      {reportTarget && (
        <ReportDialog
          question={reportTarget.question}
          answer={reportTarget.answer}
          blockOnly={reportTarget.blockOnly}
          onClose={() => setReportTarget(null)}
          act={act}
          refresh={refresh}
          notify={notify}
        />
      )}
      {shareTarget && (
        <ShareDialog
          question={shareTarget.question}
          answer={shareTarget.answer}
          onClose={() => setShareTarget(null)}
          act={act}
          notify={notify}
        />
      )}
      {revealOpen && (
        <RevealDialog
          deviceCredits={state.device.credits}
          onGoWorker={() => {
            setRevealOpen(false);
            onGoWorker();
          }}
          onOpenTokens={() => {
            setRevealOpen(false);
            onOpenTokens();
          }}
          onClose={() => setRevealOpen(false)}
        />
      )}
      {adultPrompt && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card adult-card" role="dialog" aria-modal="true" aria-label="成人内容确认">
            <div className="adult-icon">
              <ShieldAlert size={24} />
            </div>
            <h2>需要确认已满 18 周岁</h2>
            <p>
              图片与语音消息属于成人功能。继续前请确认你已成年，
              并同意不发送色情、暴力或违法内容。
            </p>
            <div className="modal-actions">
              <button className="ghost-btn" onClick={() => setAdultPrompt(false)}>返回</button>
              <button className="pill-btn" onClick={() => void confirmAdult()}>
                我确认已满 18 周岁
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ChatView;
