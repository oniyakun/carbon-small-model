"use client";

import {
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Copy,
  Download,
  FolderOpen,
  History,
  LoaderCircle,
  MessageCircle,
  Palette,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Shield,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  WalletCards,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MODEL_COLORS,
  MODES,
  MODE_ORDER,
  PRICES,
  REPORT_REASONS,
  type Mode,
} from "@/lib/config";
import type {
  AppState,
  NotificationRecord,
  ProjectDetail,
  ProjectMessage,
  ProjectSummary,
  QuestionRecord,
  ViewName,
} from "@/lib/types";
import { ago, formatDate, formatNumber, modeLabel } from "@/lib/utils";
import "./secondary.css";

type Act = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<unknown>;

function unwrap<T>(result: unknown): T {
  if (
    result &&
    typeof result === "object" &&
    "ok" in result &&
    "data" in result
  ) {
    return (result as { data: T }).data;
  }
  return result as T;
}

function TextAvatar({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <span
      className={`sec-text-avatar sec-text-avatar-${size}`}
      aria-hidden="true"
    >
      碳
    </span>
  );
}

function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="sec-empty">
      <div className="sec-empty-icon">{icon}</div>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}

function PageIntro({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="sec-intro">
      <div>
        {eyebrow ? <span className="sec-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="sec-intro-actions">{actions}</div> : null}
    </header>
  );
}

export function HistoryView({
  state,
  onOpenAsk,
  onOpenAnswer,
}: {
  state: AppState;
  onOpenAsk: (question: QuestionRecord) => void;
  onOpenAnswer?: (question: QuestionRecord) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "answered" | "active">("all");
  const questions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return state.questions.filter((question) => {
      const statusMatch =
        filter === "all" ||
        (filter === "answered" && question.status === "answered") ||
        (filter === "active" &&
          (question.status === "queued" || question.status === "assigned"));
      const textMatch =
        !needle ||
        question.text.toLowerCase().includes(needle) ||
        question.answer?.text.toLowerCase().includes(needle);
      return statusMatch && textMatch;
    });
  }, [filter, query, state.questions]);
  const answered = state.questions.filter((q) => q.status === "answered").length;

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow="云端最近记录"
        title="历史记录"
        description="回看最近 60 条问答。长期保存与跨设备迁移由后续本地存储能力负责。"
        actions={
          <div className="sec-mini-stats">
            <span>
              <History size={14} /> 共 {state.questions.length} 条
            </span>
            <span>
              <Sparkles size={14} /> 已完成 {answered} 条
            </span>
          </div>
        }
      />

      <div className="sec-toolbar">
        <label className="sec-search">
          <Search size={17} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索问题或回答"
            aria-label="搜索历史记录"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="清空搜索"
            >
              <X size={15} />
            </button>
          ) : null}
        </label>
        <div className="segmented" role="group" aria-label="历史状态筛选">
          {(
            [
              ["all", "全部"],
              ["answered", "已回答"],
              ["active", "等待中"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {questions.length === 0 ? (
        <EmptyState
          icon={<MessageCircle size={26} />}
          title={state.questions.length ? "没有匹配的记录" : "还没有提问记录"}
          text={
            state.questions.length
              ? "换个关键词或筛选条件试试。"
              : "去问碳基小模型一个问题，新的记录会出现在这里。"
          }
        />
      ) : (
        <div className="sec-stack">
          {questions.map((question) => (
            <article key={question.id} className="sec-history-card">
              <div className="sec-history-main">
                <div className="sec-card-topline">
                  <span
                    className={`sec-mode-badge mode-${question.mode}`}
                    style={{ "--mode": MODES[question.mode].color } as React.CSSProperties}
                  >
                    {modeLabel(question.mode)}
                  </span>
                  <span className="sec-status">
                    {question.status === "answered"
                      ? "已回答"
                      : question.status === "expired"
                        ? "已超时"
                        : question.status === "assigned"
                          ? "模型正在回答"
                          : "等待值班模型"}
                  </span>
                  <time dateTime={question.created_at}>
                    {formatDate(question.created_at)}
                  </time>
                </div>
                <h2>{question.text}</h2>
                {question.answer ? (
                  <div className="sec-history-answer">
                    <TextAvatar size="sm" />
                    <div>
                      <strong>
                        {question.answer.is_demo
                          ? "演示碳基模型"
                          : question.answer.worker_name || "匿名碳基模型"}
                      </strong>
                      <p>
                        {question.answer.text ||
                          (question.answer.image_url
                            ? "回复了一张图片"
                            : "回复了一段语音")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="sec-history-waiting">
                    {question.status === "expired"
                      ? "这次没有人及时接单，你可以重新提问。"
                      : "答案生成后会自动留在这里。"}
                  </p>
                )}
              </div>
              <div className="sec-history-actions">
                <button
                  type="button"
                  className="ghost-btn small"
                  onClick={() => onOpenAsk(question)}
                >
                  查看对话
                </button>
                {question.answer && onOpenAnswer ? (
                  <button
                    type="button"
                    className="pill-btn small"
                    onClick={() => onOpenAnswer(question)}
                  >
                    查看回答
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

const projectModeOptions: Mode[] = ["normal", "photo", "draw", "voice"];

export function ProjectsView({
  state,
  act,
  refresh,
  notify,
  initialId,
  onConsumed,
}: {
  state: AppState;
  act: Act;
  refresh: () => Promise<void>;
  notify: (message: string, type?: "ok" | "error") => void;
  initialId?: string | null;
  onConsumed?: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftMode, setDraftMode] = useState<Mode>("normal");
  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const [newThreadTitle, setNewThreadTitle] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [reporting, setReporting] = useState<ProjectMessage | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS.answer[0]);
  const [reportBlock, setReportBlock] = useState(false);
  const consumedInitial = useRef<string | null>(null);
  const actRef = useRef(act);
  const refreshRef = useRef(refresh);

  useEffect(() => {
    actRef.current = act;
    refreshRef.current = refresh;
  }, [act, refresh]);

  useEffect(() => {
    if (!initialId || consumedInitial.current === initialId) return;
    consumedInitial.current = initialId;
    setSelectedId(initialId);
    onConsumed?.();
  }, [initialId, onConsumed]);

  const projectVersion = state.projects
    .map((project) => `${project.id}:${project.updated_at}:${project.pending_count}`)
    .join("|");

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const result = await actRef.current("project_get", {
          projectId: selectedId,
        });
        if (cancelled) return;
        const next = unwrap<ProjectDetail>(result);
        setDetail(next);
        setThreadId((current) => {
          if (current && next.threads.some((thread) => thread.id === current)) {
            return current;
          }
          return next.threads[0]?.id ?? null;
        });
      } catch (error) {
        if (!cancelled) {
          notify(
            error instanceof Error ? error.message : "读取项目失败",
            "error",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify, projectVersion, selectedId]);

  async function run(
    key: string,
    action: string,
    payload: Record<string, unknown>,
    success?: string,
  ) {
    setBusy(key);
    try {
      await act(action, payload);
      if (success) notify(success);
      await refreshRef.current();
      if (selectedId) {
        const next = unwrap<ProjectDetail>(
          await actRef.current("project_get", { projectId: selectedId }),
        );
        setDetail(next);
      }
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "操作失败", "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function openProject(project: ProjectSummary) {
    setSelectedId(project.id);
    setThreadId(null);
    setDraft("");
    setNewThreadOpen(false);
    if (project.unread > 0) {
      await refreshRef.current().catch(() => undefined);
    }
  }

  async function sendMessage() {
    if (!detail || !draft.trim()) return;
    const content = draft.trim();
    const ok = await run(
      "send",
      "project_send",
      {
        projectId: detail.project.id,
        threadId: threadId ?? detail.threads[0]?.id,
        text: content,
        mode: draftMode,
      },
    );
    if (ok) setDraft("");
  }

  async function answerMessage(message: ProjectMessage) {
    const content = (answerDrafts[message.id] ?? "").trim();
    if (!content) {
      notify("请先填写模型输出", "error");
      return;
    }
    const ok = await run(
      `answer:${message.id}`,
      "project_answer",
      { messageId: message.id, text: content },
      "项目回复已送达",
    );
    if (ok) {
      setAnswerDrafts((current) => ({ ...current, [message.id]: "" }));
    }
  }

  async function createThread() {
    if (!detail) return;
    const ok = await run(
      "new-thread",
      "project_new_thread",
      {
        projectId: detail.project.id,
        title: newThreadTitle.trim() || "新对话",
      },
      `已新建对话，扣除 ${PRICES.newProjectThread} 算力`,
    );
    if (ok) {
      setNewThreadOpen(false);
      setNewThreadTitle("");
    }
  }

  async function submitReport() {
    if (!detail || !reporting) return;
    const ok = await run(
      "report",
      "project_report",
      {
        projectId: detail.project.id,
        messageId: reporting.id,
        reason: reportReason,
        block: reportBlock,
      },
      "举报已提交",
    );
    if (ok) {
      setReporting(null);
      setReportBlock(false);
    }
  }

  if (selectedId) {
    const summary =
      detail?.project ?? state.projects.find((item) => item.id === selectedId);
    const threads = detail?.threads ?? [];
    const activeThread =
      threads.find((thread) => thread.id === threadId) ?? threads[0] ?? null;
    const messages = (detail?.messages ?? []).filter(
      (message) => !activeThread || message.thread_id === activeThread.id,
    );
    const isOwner = detail?.project.role === "owner";

    return (
      <main className="view-page sec-page sec-project-detail">
        <div className="sec-detail-top">
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setSelectedId(null);
              setDetail(null);
            }}
            aria-label="返回项目列表"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="sec-partner">
            <TextAvatar />
            <div>
              <strong>{summary?.title || "长期项目"}</strong>
              <span>
                与 {summary?.partner_name || "匿名对象"} 持续协作
                {summary?.status === "blocked" ? " · 已停止响应" : ""}
              </span>
            </div>
          </div>
          <div className="sec-detail-actions">
            <button
              type="button"
              className="ghost-btn small"
              disabled={busy === "block"}
              onClick={() => {
                if (window.confirm("确定停止这个项目的双方响应吗？")) {
                  void run(
                    "block",
                    "project_block",
                    { projectId: selectedId },
                    "已停止响应",
                  );
                }
              }}
            >
              <Shield size={14} /> 停止响应
            </button>
            <button
              type="button"
              className="ghost-btn small danger-text"
              disabled={busy === "delete"}
              onClick={() => {
                if (window.confirm("删除后项目会从双方列表中消失，确定继续吗？")) {
                  void run(
                    "delete",
                    "project_delete",
                    { projectId: selectedId },
                    "项目已删除",
                  ).then((ok) => {
                    if (ok) {
                      setSelectedId(null);
                      setDetail(null);
                    }
                  });
                }
              }}
            >
              删除
            </button>
          </div>
        </div>

        <div className="sec-thread-strip">
          <div className="sec-thread-tabs" role="tablist" aria-label="项目对话">
            {threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                role="tab"
                aria-selected={thread.id === activeThread?.id}
                onClick={() => setThreadId(thread.id)}
              >
                {thread.title}
              </button>
            ))}
          </div>
          {isOwner ? (
            <button
              type="button"
              className="ghost-btn small"
              onClick={() => setNewThreadOpen((open) => !open)}
            >
              <MessageCircle size={14} /> 新开对话 · {PRICES.newProjectThread}
            </button>
          ) : null}
        </div>

        {newThreadOpen ? (
          <div className="sec-inline-form">
            <input
              className="input"
              value={newThreadTitle}
              onChange={(event) => setNewThreadTitle(event.target.value)}
              placeholder="给新对话起个名字"
              maxLength={40}
              autoFocus
            />
            <button
              type="button"
              className="pill-btn small"
              disabled={busy === "new-thread"}
              onClick={() => void createThread()}
            >
              {busy === "new-thread" ? (
                <LoaderCircle className="sec-spin" size={14} />
              ) : (
                <Check size={14} />
              )}
              确认创建
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setNewThreadOpen(false)}
              aria-label="取消新建对话"
            >
              <X size={17} />
            </button>
          </div>
        ) : null}

        <section className="sec-chat-panel" aria-live="polite">
          {loading && !detail ? (
            <div className="sec-loading">
              <LoaderCircle className="sec-spin" size={22} /> 正在读取项目…
            </div>
          ) : !messages.length ? (
            <EmptyState
              icon={<FolderOpen size={25} />}
              title="这段对话还是空的"
              text={
                isOwner
                  ? "发来第一条委托，碳基小模型回来后会继续处理。"
                  : "委托方还没有发送新请求。"
              }
            />
          ) : (
            messages.map((message) => {
              const isMine = isOwner
                ? message.role === "owner"
                : message.role === "worker";
              return (
              <article
                key={message.id}
                className={`sec-project-message ${isMine ? "owner" : "worker"}`}
              >
                <div className="sec-message-head">
                  {message.role === "worker" ? (
                    <TextAvatar size="sm" />
                  ) : null}
                  <strong>
                    {message.role === "owner"
                      ? isOwner
                        ? "你的委托"
                        : "委托方请求"
                      : isOwner
                        ? "碳基模型输出"
                        : "你的模型输出"}
                  </strong>
                  <span className="sec-mode-dot">
                    {modeLabel(message.mode)}
                  </span>
                  <time dateTime={message.created_at}>
                    {formatDate(message.created_at)}
                  </time>
                  {message.is_seed ? <em>来自初次问答</em> : null}
                </div>
                <p className="sec-message-text">{message.text}</p>
                {message.status === "cancelled" ? (
                  <p className="sec-muted-note">这条请求已取消。</p>
                ) : message.status === "answered" ? (
                  <div className="sec-project-answer">
                    {message.answer_text ? <p>{message.answer_text}</p> : null}
                    {message.answer_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={message.answer_image_url}
                        alt="项目模型输出图片"
                        loading="lazy"
                      />
                    ) : null}
                    {message.answer_audio_url ? (
                      <div className="sec-project-audio">
                        <Volume2 size={16} />
                        <audio src={message.answer_audio_url} controls preload="metadata" />
                      </div>
                    ) : null}
                    <div className="sec-project-rate">
                      {isOwner ? (
                        <>
                          <button
                            type="button"
                            className={message.rating === "up" ? "active" : ""}
                            onClick={() =>
                              void run(
                                `rate-up:${message.id}`,
                                "project_rate",
                                {
                                  projectId: selectedId,
                                  messageId: message.id,
                                  value:
                                    message.rating === "up" ? "none" : "up",
                                },
                              )
                            }
                            aria-label="点赞这条回复"
                          >
                            <ThumbsUp size={14} /> 赞
                          </button>
                          <button
                            type="button"
                            className={message.rating === "down" ? "active" : ""}
                            onClick={() =>
                              void run(
                                `rate-down:${message.id}`,
                                "project_rate",
                                {
                                  projectId: selectedId,
                                  messageId: message.id,
                                  value:
                                    message.rating === "down" ? "none" : "down",
                                },
                              )
                            }
                            aria-label="点踩这条回复"
                          >
                            <ThumbsDown size={14} />
                          </button>
                          <button
                            type="button"
                            className="super"
                            disabled={busy === `super:${message.id}`}
                            onClick={() =>
                              void run(
                                `super:${message.id}`,
                                "project_super",
                                {
                                  projectId: selectedId,
                                  messageId: message.id,
                                },
                                "超级点赞成功，算力 +1 已送给模型",
                              )
                            }
                          >
                            <Star size={14} /> 超级赞 {message.super_count || ""}
                          </button>
                        </>
                      ) : (
                        <span className="sec-earned">
                          本次输出已结算算力
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setReporting(message);
                          setReportReason(REPORT_REASONS.answer[0]);
                        }}
                      >
                        举报
                      </button>
                    </div>
                  </div>
                ) : !isOwner ? (
                  <div className="sec-answer-box">
                    <textarea
                      className="textarea"
                      maxLength={2000}
                      value={answerDrafts[message.id] ?? ""}
                      onChange={(event) =>
                        setAnswerDrafts((current) => ({
                          ...current,
                          [message.id]: event.target.value,
                        }))
                      }
                      placeholder="像 AI 一样回复这条长期委托…"
                    />
                    <div className="sec-answer-actions">
                      <button
                        type="button"
                        className="ghost-btn small danger-text"
                        onClick={() => {
                          if (window.confirm("确定举报并停止与对方响应吗？")) {
                            setReporting(message);
                            setReportReason(REPORT_REASONS.question[0]);
                            setReportBlock(true);
                          }
                        }}
                      >
                        举报问题
                      </button>
                      <button
                        type="button"
                        className="pill-btn small"
                        disabled={busy === `answer:${message.id}`}
                        onClick={() => void answerMessage(message)}
                      >
                        {busy === `answer:${message.id}` ? (
                          <LoaderCircle className="sec-spin" size={14} />
                        ) : (
                          <Send size={14} />
                        )}
                        发送模型输出
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="sec-project-rate">
                    <span className="sec-waiting-label">
                      <Clock3 size={14} /> 等待碳基小模型回来处理
                    </span>
                    <button
                      type="button"
                      className="danger-text"
                      onClick={() =>
                        void run(
                          `cancel:${message.id}`,
                          "project_cancel",
                          { projectId: selectedId, messageId: message.id },
                          "请求已取消",
                        )
                      }
                    >
                      取消请求
                    </button>
                  </div>
                )}
              </article>
              );
            })
          )}
        </section>

        {isOwner && detail?.project.status === "active" && activeThread ? (
          <div className="sec-project-composer">
            <div className="sec-mode-pills" aria-label="项目回复模式">
              {projectModeOptions.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={draftMode === mode}
                  onClick={() => setDraftMode(mode)}
                >
                  {MODES[mode].shortLabel}
                </button>
              ))}
            </div>
            <div className="sec-composer-row">
              <textarea
                value={draft}
                maxLength={200}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  draftMode === "normal"
                    ? "继续向这位碳基小模型提问…"
                    : `描述你希望它用${modeLabel(draftMode)}完成什么…`
                }
              />
              <button
                type="button"
                className="send-btn"
                disabled={!draft.trim() || busy === "send"}
                onClick={() => void sendMessage()}
                aria-label="发送项目请求"
              >
                {busy === "send" ? (
                  <LoaderCircle className="sec-spin" size={17} />
                ) : (
                  <Send size={17} />
                )}
              </button>
            </div>
            <div className="sec-composer-foot">
              <span>
                对方离线也能保存，回来后继续处理
                {draftMode !== "normal"
                  ? ` · 今日多模态 ${state.device.daily_multimodal_used}/${state.device.daily_multimodal_limit}`
                  : ""}
              </span>
              <span>{draft.length}/200</span>
            </div>
          </div>
        ) : summary?.status === "blocked" ? (
          <div className="sec-blocked-note">
            <Shield size={16} /> 这个项目已停止响应，仅可查看历史记录。
          </div>
        ) : !isOwner && detail ? (
          <div className="sec-blocked-note">
            等待委托方开启下一轮请求，或查看上方待处理委托。
          </div>
        ) : null}

        {reporting ? (
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setReporting(null);
            }}
          >
            <div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="project-report-title"
            >
              <h2 id="project-report-title">举报这条项目内容</h2>
              <p>请选择最符合的原因。我们会记录并审核相关请求。</p>
              <div className="field">
                <label htmlFor="project-report-reason">举报原因</label>
                <select
                  id="project-report-reason"
                  className="select"
                  value={reportReason}
                  onChange={(event) => setReportReason(event.target.value)}
                >
                  {(
                    reporting.role === "owner"
                      ? REPORT_REASONS.answer
                      : REPORT_REASONS.question
                  ).map((reason) => (
                    <option key={reason}>{reason}</option>
                  ))}
                </select>
              </div>
              <label className="sec-checkbox-row">
                <input
                  type="checkbox"
                  checked={reportBlock}
                  onChange={(event) => setReportBlock(event.target.checked)}
                />
                <span>同时停止与该对象响应并结束项目</span>
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    setReporting(null);
                    setReportBlock(false);
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="pill-btn danger"
                  disabled={busy === "report"}
                  onClick={() => void submitReport()}
                >
                  提交举报
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </main>
    );
  }

  const ownerProjects = state.projects.filter((project) => project.role === "owner");
  const workerProjects = state.projects.filter((project) => project.role === "worker");

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow="持续关系 · 跨轮次协作"
        title="长期项目"
        description="把一次问答变成长期委托。对方离线也能留下请求，由同一位碳基小模型继续回应。"
        actions={
          <button
            type="button"
            className="ghost-btn small"
            onClick={() => void refresh()}
          >
            <RefreshCw size={14} /> 刷新
          </button>
        }
      />

      {state.projects.length === 0 ? (
        <EmptyState
          icon={<FolderOpen size={27} />}
          title="还没有长期项目"
          text={`在一次回答下选择“设为长期项目”，即可花 ${PRICES.createProject} 算力建立持续委托。`}
        />
      ) : (
        <div className="sec-project-groups">
          {ownerProjects.length ? (
            <section>
              <div className="sec-section-title">
                <span>我委托的碳基模型</span>
                <em>{ownerProjects.length}</em>
              </div>
              <div className="sec-project-grid">
                {ownerProjects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    className="sec-project-card"
                    onClick={() => void openProject(project)}
                  >
                    <TextAvatar size="lg" />
                    <span className="sec-project-info">
                      <strong>
                        {project.title}
                        {project.unread > 0 ? (
                          <i>{project.unread}</i>
                        ) : null}
                      </strong>
                      <small>与 {project.partner_name} 的长期协作</small>
                      <p>{project.last_text}</p>
                    </span>
                    <span className="sec-project-side">
                      {project.pending_count > 0 ? (
                        <em>{project.pending_count} 条待处理</em>
                      ) : null}
                      <time>{ago(project.updated_at)}</time>
                      <ChevronRight size={18} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {workerProjects.length ? (
            <section>
              <div className="sec-section-title">
                <span>委托我的用户</span>
                <em>{workerProjects.length}</em>
              </div>
              <div className="sec-project-grid">
                {workerProjects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    className="sec-project-card"
                    onClick={() => void openProject(project)}
                  >
                    <span className="sec-user-avatar">
                      {(project.partner_name || "匿").slice(0, 1)}
                    </span>
                    <span className="sec-project-info">
                      <strong>
                        {project.title}
                        {project.unread > 0 ? (
                          <i>{project.unread}</i>
                        ) : null}
                      </strong>
                      <small>来自 {project.partner_name}</small>
                      <p>{project.last_text}</p>
                    </span>
                    <span className="sec-project-side">
                      {project.pending_count > 0 ? (
                        <em>{project.pending_count} 条待回复</em>
                      ) : null}
                      <time>{ago(project.updated_at)}</time>
                      <ChevronRight size={18} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
      <p className="sec-footnote">
        单会话最多保留 100 条消息。项目中的图片、音频与文字由双方设备及云端共同承载。
      </p>
    </main>
  );
}

interface RankingEntry {
  rank: number;
  id?: string;
  name: string;
  mv: number;
  level?: number;
  up: number;
  down: number;
  answered: number;
  superCount?: number;
  score: number;
  me?: boolean;
}

interface RankingResult {
  mode: string;
  period: string;
  list: RankingEntry[];
  mine: RankingEntry;
}

const rankingModes = ["total", ...MODE_ORDER] as const;

export function RankingView({
  state,
  act,
}: {
  state: AppState;
  act: Act;
}) {
  const [period, setPeriod] = useState<"week" | "all">("week");
  const [mode, setMode] = useState<(typeof rankingModes)[number]>("total");
  const [result, setResult] = useState<RankingResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const actRef = useRef(act);
  useEffect(() => {
    actRef.current = act;
  }, [act]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await actRef.current("ranking", { period, mode });
        if (!cancelled) setResult(unwrap<RankingResult>(response));
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "榜单加载失败");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, period, reloadKey]);

  const mine = result?.mine ?? {
    rank: null as unknown as number,
    name: state.device.display_name || "你",
    mv: state.device.model_color,
    up: 0,
    down: 0,
    answered: 0,
    score: 0,
  };

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow="本周最像 AI 的碳基模型"
        title="模型榜单"
        description="不按硅基参数排名，只数真实人类收到的赞。超级赞与完成量都会计入表现分。"
      />

      <div className="stat-grid sec-rank-stats">
        <div className="stat-card">
          <span>累计处理</span>
          <strong>{formatNumber(state.device.stats_answered)}</strong>
        </div>
        <div className="stat-card">
          <span>累计获赞</span>
          <strong>{formatNumber(state.device.stats_likes)}</strong>
        </div>
        <div className="stat-card accent">
          <span>伪推理性能</span>
          <strong>
            {state.device.stats_perf == null
              ? "待测"
              : `${state.device.stats_perf}%`}
          </strong>
        </div>
      </div>

      <div className="sec-rank-controls">
        <div className="segmented" aria-label="榜单周期">
          <button
            type="button"
            aria-pressed={period === "week"}
            onClick={() => setPeriod("week")}
          >
            本周
          </button>
          <button
            type="button"
            aria-pressed={period === "all"}
            onClick={() => setPeriod("all")}
          >
            总榜
          </button>
        </div>
        <div className="sec-mode-pills" aria-label="榜单模式">
          {rankingModes.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={mode === item}
              onClick={() => setMode(item)}
            >
              {item === "total" ? "综合" : MODES[item].shortLabel}
            </button>
          ))}
        </div>
      </div>

      <div className="sec-rank-card card">
        {loading ? (
          <div className="sec-loading">
            <LoaderCircle className="sec-spin" size={22} /> 正在计算碳基性能…
          </div>
        ) : error ? (
          <EmptyState
            icon={<RefreshCw size={24} />}
            title="榜单暂时算不出来"
            text={error}
            action={
              <button
                type="button"
                className="ghost-btn small"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                重试
              </button>
            }
          />
        ) : !result?.list.length ? (
          <EmptyState
            icon={<Sparkles size={24} />}
            title="本周榜单还是空榜"
            text="完成第一单并获得点赞后，你的碳基小模型就会出现在这里。"
          />
        ) : (
          <div className="sec-rank-list">
            {result.list.map((entry) => (
              <div
                key={`${entry.rank}-${entry.id ?? entry.name}`}
                className={`sec-rank-row ${entry.me ? "me" : ""}`}
              >
                <span className={`sec-rank-no top-${entry.rank <= 3 ? entry.rank : "x"}`}>
                  {entry.rank <= 3 ? ["🥇", "🥈", "🥉"][entry.rank - 1] : entry.rank}
                </span>
                <TextAvatar />
                <div className="sec-rank-name">
                  <strong>
                    {entry.name}
                    {entry.me ? <em>我</em> : null}
                  </strong>
                  <small>
                    {MODEL_COLORS[entry.mv]?.name ?? "石墨灰"} · 完成{" "}
                    {entry.answered} 件
                  </small>
                </div>
                <div className="sec-rank-numbers">
                  <span>
                    <ThumbsUp size={13} /> {entry.up}
                  </span>
                  {entry.superCount ? (
                    <span className="gold">
                      <Star size={13} /> {entry.superCount}
                    </span>
                  ) : null}
                  <strong>{entry.score} 分</strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {result && (
        <div className="sec-my-rank">
          <span>我的名次</span>
          <strong>
            {typeof mine.rank === "number" ? `第 ${mine.rank} 名` : "暂未上榜"}
          </strong>
          <small>
            获赞 {mine.up} · 表现分 {mine.score}
          </small>
        </div>
      )}
    </main>
  );
}

const ledgerLabels: Record<string, string> = {
  ask: "发起提问",
  answer_earn: "模型回答奖励",
  super_like: "超级点赞",
  super_like_earn: "收到超级点赞",
  voice_effect: "语音变声效果",
  voice_effect_refund: "变声扣除返还",
  create_project: "创建长期项目",
  project_new_thread: "项目新开对话",
  project_answer_earn: "项目回答奖励",
  project_super_like: "项目超级点赞",
  project_super_like_earn: "项目超级赞奖励",
  rename: "修改模型名称",
  model_color_upgrade: "解锁碳基资历",
  daily_boost: "增加项目多模态额度",
  daily_bonus: "每日碳基津贴",
  signup_bonus: "新模型启动算力",
};

export function TokenView({
  state,
  act,
  notify,
}: {
  state: AppState;
  act: Act;
  notify: (message: string, type?: "ok" | "error") => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const nextColor = MODEL_COLORS[state.device.model_level + 1];

  async function run(
    key: string,
    action: string,
    payload: Record<string, unknown>,
    success: string,
  ) {
    setBusy(key);
    try {
      await act(action, payload);
      notify(success);
    } catch (error) {
      notify(error instanceof Error ? error.message : "操作失败", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow="不可购买 · 不可兑现 · 不可转让"
        title="算力余额"
      description="算力只来自真实的碳基劳动：回答问题、被点赞、收到超级赞与值班作答。余额见底时，换你当模型。"
      />

      <section className="sec-wallet-hero">
        <div>
          <span>当前可用算力</span>
          <strong>{formatNumber(state.device.credits)}</strong>
          <p>
            每次提问与增值功能都会从这里扣除，余额见底会自然触发“下一位模型就是你”的揭示。
          </p>
        </div>
        <div className="sec-wallet-quote" aria-hidden="true">
          <strong>碳基</strong>
          <span>劳动所得</span>
        </div>
      </section>

      <div className="sec-token-grid">
        <section className="card sec-panel">
          <div className="sec-panel-title">
            <div>
              <h2>碳基资历</h2>
              <p>解锁文字资历称号，不影响回答能力。</p>
            </div>
            <Palette size={20} />
          </div>
          <div className="sec-color-grid">
            {MODEL_COLORS.map((color) => {
              const unlocked = color.level <= state.device.model_level;
              const active = color.level === state.device.model_color;
              return (
                <button
                  key={color.level}
                  type="button"
                  className={`sec-color-card ${active ? "active" : ""}`}
                  disabled={!unlocked || busy === `color:${color.level}`}
                  onClick={() =>
                    void run(
                      `color:${color.level}`,
                      "set_model_color",
                      { color: color.level },
                      `已切换为「${color.name}」`,
                    )
                  }
                >
                  <span className="sec-color-level">Lv.{color.level}</span>
                  <strong>{color.name}</strong>
                  <small>
                    {active
                      ? "正在使用"
                      : unlocked
                        ? "已解锁"
                        : `${color.price} 算力`}
                  </small>
                </button>
              );
            })}
          </div>
          {nextColor ? (
            <div className="sec-upgrade-row">
              <div>
                <strong>下一档：{nextColor.name}</strong>
                <span>解锁还需 {nextColor.price} 算力</span>
              </div>
              <button
                type="button"
                className="pill-btn small"
                disabled={busy === "upgrade"}
                onClick={() =>
                  void run(
                    "upgrade",
                    "upgrade_model",
                    {},
                    `已解锁「${nextColor.name}」`,
                  )
                }
              >
                {busy === "upgrade" ? (
                  <LoaderCircle className="sec-spin" size={14} />
                ) : (
                  <Sparkles size={14} />
                )}
                解锁
              </button>
            </div>
          ) : (
            <div className="sec-all-unlocked">
              <Check size={16} /> 七档碳基资历已全部解锁
            </div>
          )}
        </section>

        <section className="card sec-panel">
          <div className="sec-panel-title">
            <div>
              <h2>项目回复额度</h2>
              <p>图片、绘画与语音类长期项目请求共享每日额度。</p>
            </div>
            <WalletCards size={20} />
          </div>
          <div className="sec-limit-meter">
            <div>
              <strong>
                {state.device.daily_multimodal_used} /{" "}
                {state.device.daily_multimodal_limit}
              </strong>
              <span>今日已处理多模态项目</span>
            </div>
            <div className="sec-progress">
              <i
                style={{
                  width: `${Math.min(
                    100,
                    (state.device.daily_multimodal_used /
                      Math.max(1, state.device.daily_multimodal_limit)) *
                      100,
                  )}%`,
                }}
              />
            </div>
          </div>
          <button
            type="button"
            className="ghost-btn sec-full-btn"
            disabled={busy === "boost"}
            onClick={() =>
              void run(
                "boost",
                "boost",
                {},
                `今日额度已增加 10 次`,
              )
            }
          >
            <Download size={16} /> 花 {PRICES.dailyBoost} 算力增加 10 次
          </button>
          <div className="sec-price-list">
            <span>
              <i>1</i> 超级点赞
            </span>
            <span>
              <i>5</i> 语音变声效果
            </span>
            <span>
              <i>10</i> 创建长期项目
            </span>
            <span>
              <i>30</i> 项目内新开对话
            </span>
            <span>
              <i>50</i> 修改模型名称
            </span>
          </div>
        </section>
      </div>

      <section className="card sec-panel sec-ledger">
        <div className="sec-panel-title">
          <div>
            <h2>算力流水</h2>
            <p>最近 40 条实际收支记录。</p>
          </div>
          <CircleDollarSign size={20} />
        </div>
        {state.ledger.length === 0 ? (
          <EmptyState
            icon={<WalletCards size={23} />}
            title="还没有算力流水"
            text="第一次提问或回答后，这里会记录每一笔碳基劳动。"
          />
        ) : (
          <div className="sec-ledger-list">
            {state.ledger.map((entry) => (
              <div key={entry.id} className="sec-ledger-row">
                <span
                  className={`sec-ledger-icon ${entry.delta >= 0 ? "in" : "out"}`}
                >
                  {entry.delta >= 0 ? "+" : "−"}
                </span>
                <div>
                  <strong>
                    {ledgerLabels[entry.reason] ||
                      entry.reason.replaceAll("_", " ")}
                  </strong>
                  <small>{formatDate(entry.created_at)}</small>
                </div>
                <em className={entry.delta >= 0 ? "plus" : "minus"}>
                  {entry.delta >= 0 ? "+" : ""}
                  {entry.delta}
                </em>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

const settingReasons: Record<string, string> = {
  answer_reported: "回答被举报",
  question_reported: "问题被举报",
  project_request: "长期项目新请求",
  super_like: "收到项目超级点赞",
  appeal_submitted: "申诉已提交",
  appeal_accepted: "申诉通过",
  appeal_rejected: "申诉驳回",
  gift: "收到算力礼物",
  link: "跨语言模型接通",
  free: "免费提问机会",
};

function notificationKind(notification: NotificationRecord) {
  return settingReasons[notification.kind] || "系统通知";
}

function asReportId(notification: NotificationRecord) {
  const value = notification.data?.reportId;
  return typeof value === "string" ? value : null;
}

export function NotificationsView({
  state,
  act,
  notify,
}: {
  state: AppState;
  act: Act;
  notify: (message: string, type?: "ok" | "error") => void;
}) {
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [openAppeal, setOpenAppeal] = useState<string | null>(null);
  const [appealTexts, setAppealTexts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const unread = state.notifications.filter((item) => !item.read_at).length;
  const list = state.notifications.filter(
    (item) => filter === "all" || !item.read_at,
  );

  const markRead = async (id: string) => {
    try {
      await act("notif_read", { id });
    } catch (error) {
      notify(error instanceof Error ? error.message : "标记失败", "error");
    }
  };

  const markAll = async () => {
    setBusy("all");
    try {
      await act("notif_read_all");
      notify("全部通知已标为已读");
    } catch (error) {
      notify(error instanceof Error ? error.message : "操作失败", "error");
    } finally {
      setBusy(null);
    }
  };

  const submitAppeal = async (notification: NotificationRecord) => {
    const reportId = asReportId(notification);
    const text = (appealTexts[notification.id] ?? "").trim();
    if (!reportId || text.length < 3) {
      notify("请填写至少 3 个字的申诉理由", "error");
      return;
    }
    setBusy(notification.id);
    try {
      await act("appeal", { reportId, text });
      notify("申诉已提交，运营会核对内容");
      await act("notif_read", { id: notification.id }).catch(() => undefined);
      setOpenAppeal(null);
      setAppealTexts((current) => ({ ...current, [notification.id]: "" }));
    } catch (error) {
      notify(error instanceof Error ? error.message : "申诉提交失败", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow={`${unread} 条未读`}
        title="通知"
        description="这里会出现项目委托、超级点赞、举报处理与申诉进展。"
        actions={
          <button
            type="button"
            className="ghost-btn small"
            disabled={!unread || busy === "all"}
            onClick={() => void markAll()}
          >
            <Check size={14} /> 全部已读
          </button>
        }
      />
      <div className="sec-toolbar">
        <div className="segmented" aria-label="通知筛选">
          <button
            type="button"
            aria-pressed={filter === "all"}
            onClick={() => setFilter("all")}
          >
            全部 {state.notifications.length}
          </button>
          <button
            type="button"
            aria-pressed={filter === "unread"}
            onClick={() => setFilter("unread")}
          >
            未读 {unread}
          </button>
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={<Bell size={25} />}
          title={unread ? "未读通知已清空" : "暂时没有通知"}
          text="有新项目委托、点赞或举报进展时，我们会及时提醒你。"
        />
      ) : (
        <div className="sec-notification-list">
          {list.map((notification) => {
            const reportId = asReportId(notification);
            const canAppeal =
              reportId &&
              ["answer_reported", "question_reported"].includes(
                notification.kind,
              );
            return (
              <article
                key={notification.id}
                className={`sec-notification ${notification.read_at ? "" : "unread"}`}
              >
                <span className="sec-notification-icon">
                  {notification.kind.includes("report") ? (
                    <Shield size={18} />
                  ) : notification.kind.includes("super") ? (
                    <Star size={18} />
                  ) : (
                    <Bell size={18} />
                  )}
                </span>
                <div className="sec-notification-body">
                  <div className="sec-card-topline">
                    <span className="sec-status">
                      {notificationKind(notification)}
                    </span>
                    {!notification.read_at ? <i className="unread-dot" /> : null}
                    <time dateTime={notification.created_at}>
                      {formatDate(notification.created_at)}
                    </time>
                  </div>
                  <h2>{notification.title}</h2>
                  <p>{notification.body}</p>
                  <div className="sec-notification-actions">
                    {!notification.read_at ? (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => void markRead(notification.id)}
                      >
                        标为已读
                      </button>
                    ) : null}
                    {canAppeal ? (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() =>
                          setOpenAppeal((current) =>
                            current === notification.id
                              ? null
                              : notification.id,
                          )
                        }
                      >
                        {openAppeal === notification.id ? "收起申诉" : "对此提出申诉"}
                      </button>
                    ) : null}
                  </div>
                  {canAppeal && openAppeal === notification.id ? (
                    <div className="sec-appeal-box">
                      <textarea
                        className="textarea"
                        maxLength={200}
                        value={appealTexts[notification.id] ?? ""}
                        onChange={(event) =>
                          setAppealTexts((current) => ({
                            ...current,
                            [notification.id]: event.target.value,
                          }))
                        }
                        placeholder="请说明内容为何不应被处罚，最多 200 字…"
                      />
                      <div className="sec-answer-actions">
                        <span>{(appealTexts[notification.id] ?? "").length}/200</span>
                        <button
                          type="button"
                          className="pill-btn small"
                          disabled={busy === notification.id}
                          onClick={() => void submitAppeal(notification)}
                        >
                          {busy === notification.id ? (
                            <LoaderCircle className="sec-spin" size={14} />
                          ) : (
                            <Send size={14} />
                          )}
                          提交申诉
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  const needle = query.toLowerCase();
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === needle ? (
          <mark key={`${part}-${index}`}>{part}</mark>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

export function SearchView({
  state,
  onNavigate,
}: {
  state: AppState;
  onNavigate: (
    view: ViewName,
    options?: { projectId?: string; questionId?: string },
  ) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const questions = useMemo(
    () =>
      needle
        ? state.questions.filter(
            (item) =>
              item.text.toLowerCase().includes(needle) ||
              item.answer?.text.toLowerCase().includes(needle),
          )
        : [],
    [needle, state.questions],
  );
  const projects = useMemo(
    () =>
      needle
        ? state.projects.filter(
            (item) =>
              item.title.toLowerCase().includes(needle) ||
              item.last_text.toLowerCase().includes(needle) ||
              item.partner_name.toLowerCase().includes(needle),
          )
        : [],
    [needle, state.projects],
  );
  const notifications = useMemo(
    () =>
      needle
        ? state.notifications.filter(
            (item) =>
              item.title.toLowerCase().includes(needle) ||
              item.body.toLowerCase().includes(needle),
          )
        : [],
    [needle, state.notifications],
  );
  const total = questions.length + projects.length + notifications.length;

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow="统一搜索"
        title="搜索"
        description="在问答历史、长期项目和通知中查找关键词。搜索只针对当前匿名会话可读取的数据。"
      />
      <label className="sec-search sec-search-large">
        <Search size={20} aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="输入问题、模型名称或项目关键词…"
          autoFocus
          aria-label="搜索全部内容"
        />
        {query ? (
          <button type="button" onClick={() => setQuery("")} aria-label="清空搜索">
            <X size={17} />
          </button>
        ) : null}
      </label>

      {!needle ? (
        <div className="sec-search-suggestions">
          <span>试试搜索</span>
          {["碳基", "长期项目", "今天", "超级赞"].map((word) => (
            <button key={word} type="button" onClick={() => setQuery(word)}>
              {word}
            </button>
          ))}
        </div>
      ) : total === 0 ? (
        <EmptyState
          icon={<Search size={25} />}
          title={`没有找到“${query.trim()}”`}
          text="换一个更短的关键词，或确认内容是否在最近 60 条记录中。"
        />
      ) : (
        <div className="sec-search-results">
          <p className="sec-result-count">共找到 {total} 条结果</p>
          {questions.length ? (
            <section>
              <div className="sec-section-title">
                <span>问答记录</span>
                <em>{questions.length}</em>
              </div>
              {questions.map((question) => (
                <button
                  key={question.id}
                  type="button"
                  className="sec-result-card"
                  onClick={() => onNavigate("history", { questionId: question.id })}
                >
                  <MessageCircle size={18} />
                  <span>
                    <strong>
                      <HighlightText text={question.text} query={query} />
                    </strong>
                    <small>
                      {modeLabel(question.mode)} · {formatDate(question.created_at)}
                    </small>
                    {question.answer?.text ? (
                      <p>
                        <HighlightText
                          text={question.answer.text}
                          query={query}
                        />
                      </p>
                    ) : null}
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          ) : null}
          {projects.length ? (
            <section>
              <div className="sec-section-title">
                <span>长期项目</span>
                <em>{projects.length}</em>
              </div>
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  className="sec-result-card"
                  onClick={() =>
                    onNavigate("projects", { projectId: project.id })
                  }
                >
                  <FolderOpen size={18} />
                  <span>
                    <strong>
                      <HighlightText text={project.title} query={query} />
                    </strong>
                    <small>
                      {project.partner_name} · {ago(project.updated_at)}
                    </small>
                    <p>
                      <HighlightText text={project.last_text} query={query} />
                    </p>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          ) : null}
          {notifications.length ? (
            <section>
              <div className="sec-section-title">
                <span>通知</span>
                <em>{notifications.length}</em>
              </div>
              {notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  className="sec-result-card"
                  onClick={() => onNavigate("notifications")}
                >
                  <Bell size={18} />
                  <span>
                    <strong>
                      <HighlightText text={notification.title} query={query} />
                    </strong>
                    <small>{formatDate(notification.created_at)}</small>
                    <p>
                      <HighlightText text={notification.body} query={query} />
                    </p>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}

function readStoredPreference<T extends string>(key: string, allowed: readonly T[]) {
  if (typeof window === "undefined") return null;
  const value = window.localStorage.getItem(key) as T | null;
  return value && allowed.includes(value) ? value : null;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="sec-setting-row">
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={`sec-switch ${checked ? "on" : ""}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </div>
  );
}

export function SettingsView({
  state,
  act,
  notify,
}: {
  state: AppState;
  act: Act;
  notify: (message: string, type?: "ok" | "error") => void;
}) {
  const [name, setName] = useState(state.device.display_name || "");
  const [muteWord, setMuteWord] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [generatedCode, setGeneratedCode] = useState(
    state.device.login_code || "",
  );
  const [sound, setSound] = useState(
    () => readStoredPreference("carbon-sound", ["on", "off"] as const) !== "off",
  );
  const [vibration, setVibration] = useState(
    () =>
      readStoredPreference("carbon-vibration", ["on", "off"] as const) !== "off",
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [installPrompt, setInstallPrompt] =
    useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function run(
    key: string,
    action: string,
    payload: Record<string, unknown>,
    success: string,
  ) {
    setBusy(key);
    try {
      const response = await act(action, payload);
      notify(success);
      return response;
    } catch (error) {
      notify(error instanceof Error ? error.message : "操作失败", "error");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function saveName() {
    const clean = name.trim();
    if (clean.length < 2) {
      notify("用户名至少需要 2 个字符", "error");
      return;
    }
    if (
      state.device.display_name &&
      state.device.display_name !== clean &&
      !window.confirm(`修改用户名将扣除 ${PRICES.rename} 算力，确定继续吗？`)
    ) {
      return;
    }
    const response = await run("name", "set_name", { name: clean }, "模型名称已更新");
    if (response) setName(clean);
  }

  async function generateCode(renew: boolean) {
    const response = await run(
      "code",
      "generate_login_code",
      renew ? { renew: true } : {},
      renew ? "已重新生成转移码，旧码作废" : "转移码已生成",
    );
    if (response) {
      const data = unwrap<{ code?: string }>(response);
      if (data?.code) setGeneratedCode(data.code);
    }
  }

  async function loginWithCode() {
    const clean = loginCode.trim().toUpperCase();
    if (!clean) {
      notify("请输入转移码", "error");
      return;
    }
    const response = await run(
      "login",
      "login_code",
      { code: clean },
      "已切换到这个转移码对应的匿名身份",
    );
    if (response) {
      setLoginCode("");
      await act("notif_read_all").catch(() => undefined);
    }
  }

  async function installApp() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") notify("已开始安装碳基小模型");
      setInstallPrompt(null);
      return;
    }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    notify(
      ios
        ? "请点 Safari 分享按钮，再选择“添加到主屏幕”"
        : "请通过浏览器菜单选择“安装应用”或“添加到主屏幕”",
    );
  }

  async function copyCode() {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      notify("转移码已复制");
    } catch {
      notify("复制失败，请手动选择转移码", "error");
    }
  }

  return (
    <main className="view-page sec-page">
      <PageIntro
        eyebrow="碳基个体配置"
        title="设置"
        description="管理模型名称、安全边界、匿名身份与显示偏好。"
      />

      <div className="sec-settings-layout">
        <section className="card sec-panel">
          <div className="sec-panel-title">
            <div>
              <h2>碳基模型身份</h2>
              <p>名称会出现在回答与模型榜单中。</p>
            </div>
            <Settings2 size={20} />
          </div>
          <div className="sec-inline-form">
            <input
              className="input"
              value={name}
              maxLength={12}
              onChange={(event) => setName(event.target.value)}
              placeholder="给自己起个模型名"
              aria-label="模型名称"
            />
            <button
              type="button"
              className="pill-btn small"
              disabled={busy === "name"}
              onClick={() => void saveName()}
            >
              {busy === "name" ? (
                <LoaderCircle className="sec-spin" size={14} />
              ) : (
                <Check size={14} />
              )}
              保存
            </button>
          </div>
          <p className="sec-field-hint">
            {state.device.display_name
              ? `修改名称需 ${PRICES.rename} 算力，首次设置免费。`
              : "首次设置名称免费，最多 12 个字符。"}
          </p>

          <div className="sec-divider" />
          <ToggleRow
            title="已满 18 周岁"
          description="图片、语音消息及对应的值班技能需要此确认。"
            checked={state.device.adult}
            disabled={state.device.adult || busy === "adult"}
            onChange={(next) => {
              if (
                next &&
                window.confirm("请确认你已年满 18 周岁，且愿意遵守行为规范。")
              ) {
                void run("adult", "set_adult", {}, "年龄登记完成");
              }
            }}
          />
          <ToggleRow
            title="接受长期项目委托"
            description="允许其他用户把你加入长期项目并留下离线请求。"
            checked={state.device.accept_dm}
            disabled={busy === "dm"}
            onChange={(next) =>
              void run(
                "dm",
                "set_accept_dm",
                { value: next },
                next ? "已开启项目委托" : "已关闭项目委托",
              )
            }
          />
          <ToggleRow
            title="连接跨语言模型池"
            description="将语言文字与可翻译内容连接到不同语言的碳基模型；不要发送隐私信息。"
            checked={state.device.link_global}
            disabled={busy === "link"}
            onChange={(next) =>
              void run(
                "link",
                "set_link_global",
                { value: next },
                next ? "已开启跨语言模型池" : "已关闭跨语言模型池",
              )
            }
          />
        </section>

        <section className="card sec-panel">
          <div className="sec-panel-title">
            <div>
              <h2>显示与提醒</h2>
              <p>这些偏好只保存在当前设备。</p>
            </div>
            <Palette size={20} />
          </div>
          <div className="sec-fixed-theme">
            <div>
              <strong>全局暗色模式</strong>
              <p>全站固定使用深色界面，在不同页面保持一致的阅读体验。</p>
            </div>
            <span>已启用</span>
          </div>
          <div className="sec-divider" />
          <ToggleRow
            title="接单提示音"
            description="轮到新问题时播放提示音。"
            checked={sound}
            onChange={(next) => {
              setSound(next);
              window.localStorage.setItem("carbon-sound", next ? "on" : "off");
            }}
          />
          <ToggleRow
            title="设备振动"
            description="支持的设备会在新任务到来时短振。"
            checked={vibration}
            onChange={(next) => {
              setVibration(next);
              window.localStorage.setItem(
                "carbon-vibration",
                next ? "on" : "off",
              );
            }}
          />
          <div className="sec-divider" />
          <button
            type="button"
            className="ghost-btn sec-full-btn"
            onClick={() => void installApp()}
          >
            <Download size={16} /> 添加到主屏幕
            {installPrompt ? <em className="sec-ready-dot">可安装</em> : null}
          </button>
        </section>

        <section className="card sec-panel sec-wide">
          <div className="sec-panel-title">
            <div>
              <h2>转移码</h2>
              <p>
                换设备或清除浏览器数据前，把匿名身份迁过去。转移码不包含历史记录。
              </p>
            </div>
            <Shield size={20} />
          </div>
          <div className="sec-code-grid">
            <div className="sec-code-current">
              <span>当前身份的转移码</span>
              {generatedCode ? (
                <div className="sec-code-display">
                  <code>{generatedCode}</code>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void copyCode()}
                    aria-label="复制转移码"
                  >
                    <Copy size={17} />
                  </button>
                </div>
              ) : (
                <p>尚未生成。转移码相当于匿名账号密码，请勿发给他人。</p>
              )}
              <div className="row wrap">
                <button
                  type="button"
                  className="pill-btn small"
                  disabled={busy === "code"}
                  onClick={() => void generateCode(Boolean(generatedCode))}
                >
                  {generatedCode ? "重新生成" : "生成转移码"}
                </button>
                {state.device.login_code ? (
                  <button
                    type="button"
                    className="ghost-btn small"
                    onClick={() => void act("logout_code").then(() => refreshAfterIdentity())}
                  >
                    退出此身份
                  </button>
                ) : null}
              </div>
            </div>
            <div className="sec-code-enter">
              <span>使用已有转移码登录</span>
              <div className="sec-inline-form">
                <input
                  className="input"
                  value={loginCode}
                  maxLength={20}
                  onChange={(event) =>
                    setLoginCode(event.target.value.toUpperCase())
                  }
                  placeholder="输入 8 位转移码"
                  aria-label="已有转移码"
                />
                <button
                  type="button"
                  className="ghost-btn small"
                  disabled={busy === "login" || !loginCode.trim()}
                  onClick={() => void loginWithCode()}
                >
                  切换
                </button>
              </div>
              <p className="sec-field-hint">
                登录后会退出当前匿名身份，原身份可用它的转移码再次进入。
              </p>
            </div>
          </div>
        </section>

        <section className="card sec-panel">
          <div className="sec-panel-title">
            <div>
              <h2>静音词</h2>
              <p>包含这些词的题目不会优先派给你，最多 30 个。</p>
            </div>
            <Volume2 size={20} />
          </div>
          <div className="sec-inline-form">
            <input
              className="input"
              value={muteWord}
              maxLength={20}
              onChange={(event) => setMuteWord(event.target.value)}
              placeholder="输入不想回答的词"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (muteWord.trim()) {
                    void run(
                      "mute",
                      "add_mute",
                      { word: muteWord.trim() },
                      "已添加静音词",
                    ).then((response) => {
                      if (response) setMuteWord("");
                    });
                  }
                }
              }}
              aria-label="新增静音词"
            />
            <button
              type="button"
              className="pill-btn small"
              disabled={!muteWord.trim() || busy === "mute"}
              onClick={() =>
                void run(
                  "mute",
                  "add_mute",
                  { word: muteWord.trim() },
                  "已添加静音词",
                ).then((response) => {
                  if (response) setMuteWord("");
                })
              }
            >
              添加
            </button>
          </div>
          <div className="sec-tags">
            {state.mutes.length ? (
              state.mutes.map((word) => (
                <button
                  key={word}
                  type="button"
                  onClick={() =>
                    void run(
                      `mute:${word}`,
                      "delete_mute",
                      { word },
                      "已移除静音词",
                    )
                  }
                  aria-label={`移除静音词 ${word}`}
                >
                  {word} <X size={13} />
                </button>
              ))
            ) : (
              <span className="sec-field-hint">还没有添加静音词。</span>
            )}
          </div>
        </section>

        <section className="card sec-panel">
          <div className="sec-panel-title">
            <div>
              <h2>已停止响应</h2>
              <p>被举报或主动屏蔽的模型与用户。</p>
            </div>
            <Shield size={20} />
          </div>
          {state.blocks.length ? (
            <div className="sec-block-list">
              {state.blocks.map((block) => (
                <div key={block.id} className="sec-block-row">
                  <div>
                    <strong>{block.name}</strong>
                    <span>
                      {block.scope === "answer"
                        ? "已禁用模型"
                        : block.scope === "dm"
                          ? "项目对象"
                          : "提问者"}
                      {" · "}
                      {ago(block.created_at)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="ghost-btn small"
                    disabled={busy === block.id}
                    onClick={() =>
                      void run(
                        block.id,
                        "unblock",
                        { blockId: block.id },
                        "已恢复响应",
                      )
                    }
                  >
                    恢复
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="sec-field-hint">目前没有被屏蔽或停止响应的对象。</p>
          )}
        </section>

        <section className="card sec-panel sec-wide sec-danger-zone">
          <div className="sec-panel-title">
            <div>
              <h2>协议与数据</h2>
              <p>查看使用条款、隐私说明，或彻底清空当前匿名身份的数据。</p>
            </div>
            <Shield size={20} />
          </div>
          <div className="sec-link-row">
            <a href="/terms" target="_blank" rel="noreferrer">
              用户协议与隐私政策 <ChevronRight size={15} />
            </a>
            <span>本地匿名会话 · 无需手机号或邮箱</span>
          </div>
          <div className="sec-divider" />
          {!eraseOpen ? (
            <button
              type="button"
              className="ghost-btn danger-text"
              onClick={() => setEraseOpen(true)}
            >
              清空全部个人数据
            </button>
          ) : (
            <div className="sec-erase-confirm">
              <strong>确定清空全部数据？</strong>
              <p>
                将删除当前身份的通知、项目、问题、回答、评分、屏蔽词与全部算力，并重置模型外观。该操作不可撤销。
              </p>
              <div className="row wrap">
                <button
                  type="button"
                  className="ghost-btn small"
                  onClick={() => setEraseOpen(false)}
                >
                  我再想想
                </button>
                <button
                  type="button"
                  className="pill-btn small danger"
                  disabled={busy === "erase"}
                  onClick={() => {
                    void run(
                      "erase",
                      "erase_all",
                      {},
                      "个人数据已清空",
                    ).then((response) => {
                      if (response) {
                        setEraseOpen(false);
                        setName("");
                        setGeneratedCode("");
                      }
                    });
                  }}
                >
                  确认永久清空
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );

  function refreshAfterIdentity() {
    window.location.reload();
  }
}

export type { Act };
