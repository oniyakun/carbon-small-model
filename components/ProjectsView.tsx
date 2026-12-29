import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowUp, ChevronRight, Clock3, FolderOpen, RefreshCw, Star, ThumbsDown, ThumbsUp,
} from "lucide-react";
import { MODE_ORDER, MODES, PRICES, REPORT_REASONS, type Mode } from "@/lib/config";
import type { ProjectDetail, ProjectMessage, ProjectThread } from "@/lib/types";
import { ago, formatDate } from "@/lib/utils";
import { AnswerImage, AnswerTools } from "./AnswerTools";
import { Choice } from "./Motion";
import { Modal } from "./Ui";
import { ConfirmDialog, EmptyState, Loading, PageIntro, usePageAction, type PageProps } from "./SecondaryUi";

interface ProjectsProps extends PageProps {
  initialId?: string | null;
  onConsumed?: () => void;
  refresh: () => Promise<void>;
}

export function ProjectsView({ initialId, onConsumed, refresh, ...props }: ProjectsProps) {
  const [selected, setSelected] = useState(initialId);
  const [refreshing, setRefreshing] = useState(false);
  const { projects } = props.state;

  useEffect(() => {
    if (initialId) onConsumed?.();
  }, [initialId, onConsumed]);

  if (selected) return <ProjectConversation key={selected} {...props} id={selected} onBack={() => setSelected(null)} />;

  return (
    <section className="view-page sec-page">
      <PageIntro title="长期项目" description="与同一位碳基小模型继续对话，对方离线时也可以留言。"
        actions={<button type="button" className="ghost-btn small" disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            void refresh().finally(() => setRefreshing(false));
          }}>
          <RefreshCw size={15} className={refreshing ? "sec-spin" : ""} /> 刷新
        </button>}
      />
      {!projects.length ? <EmptyState icon={<FolderOpen size={25} />} title="还没有长期项目"
        text={`在回答下方的更多操作里选择「建立长期项目」，需要 ${PRICES.createProject} 算力。`} />
        : (["owner", "worker"] as const).map((role) => {
          const group = projects.filter((project) => project.role === role);
          return group.length > 0 && (
            <section key={role} className="sec-result-group">
              <h2>{role === "owner" ? "我发起的" : "我负责的"} <span>{group.length}</span></h2>
              {group.map((project) => (
                <button type="button" key={project.id} className="sec-result-card" onClick={() => setSelected(project.id)}>
                  <FolderOpen size={18} />
                  <span>
                    <strong>{project.title}</strong>
                    <small>{project.partner_name} · {ago(project.updated_at)}
                      {project.status === "blocked" ? " · 已停止响应" : project.pending_count > 0 ? ` · ${project.pending_count} 条待回复` : ""}
                    </small>
                    <span className="sec-excerpt">{project.last_text}</span>
                  </span>
                  {project.unread > 0 && <em className="sec-unread">{project.unread} 条未读</em>}
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          );
        })}
    </section>
  );
}

function ProjectConversation({ state, act, notify, id, onBack }: PageProps & {
  id: string;
  onBack: () => void;
}) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [thread, setThread] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [threadTitle, setThreadTitle] = useState("");
  const [dialog, setDialog] = useState<"delete" | "block" | "new" | null>(null);
  const [ageChoice, setAgeChoice] = useState<{ id: string; mode: Mode } | null>(null);
  const [report, setReport] = useState<{ messageId: string; reason: string; block: boolean } | null>(null);
  const { busy, run } = usePageAction({ act, notify });
  const list = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const nearEnd = useRef(true);
  const summary = state.projects.find((item) => item.id === id);
  const isOwner = detail?.project.role === "owner";
  const project = detail?.project ?? summary;
  const active = project?.status === "active";
  const threads = detail?.threads ?? [];
  const activeThread = threads.find((item) => item.id === thread) ?? threads[0];
  const threadId = activeThread?.id;
  const messages = (detail?.messages ?? []).filter((message) => message.thread_id === threadId);
  const draft = threadId ? drafts[threadId] ?? "" : "";
  const draftMode = threadId ? modes[threadId] ?? "normal" : "normal";
  const used = state.device.daily_date === new Date().toISOString().slice(0, 10) ? state.device.daily_multimodal_used : 0;
  const quota = state.device.daily_multimodal_limit;
  const messageVersion = messages.map((message) => message.id + message.status).join(",");
  const reasons = isOwner ? REPORT_REASONS.answer : REPORT_REASONS.question;

  useEffect(() => {
    let cancelled = false;
    void act("project_get", { projectId: id }).then((result) => {
      if (cancelled) return;
      const next = result as ProjectDetail;
      setDetail(next);
      setError(false);
      setThread((current) => current ?? next.messages.at(-1)?.thread_id ?? next.threads[0]?.id ?? null);
    }).catch(() => {
      if (!cancelled) setError(true);
    });
    return () => { cancelled = true; };
  }, [act, id, revision, summary?.updated_at, summary?.pending_count, summary?.status]);

  useEffect(() => {
    nearEnd.current = true;
    tabs.current?.querySelector("button[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [threadId]);

  useEffect(() => {
    if (list.current && nearEnd.current) list.current.scrollTop = list.current.scrollHeight;
  }, [threadId, messageVersion]);

  function reload() {
    setError(false);
    setRevision((value) => value + 1);
  }

  async function change(action: string, payload: Record<string, unknown>, success?: string) {
    const result = await run(action, { projectId: id, ...payload }, success);
    if (result) {
      if (action === "project_answer" || action === "project_cancel") {
        setDetail((current) => current && ({
          ...current,
          messages: current.messages.map((message) => message.id === payload.messageId && message.status === "pending"
            ? {
              ...message,
              status: action === "project_cancel" ? "cancelled" : "answered",
              answer_text: typeof payload.text === "string" ? payload.text : null,
              answer_audio_url: typeof payload.audioDataUrl === "string" ? payload.audioDataUrl : null,
              answer_image_url: typeof payload.imageDataUrl === "string" ? payload.imageDataUrl : null,
            }
            : message),
        }));
      }
      // Rating and thread mutations don't change the summary timestamp.
      if (action === "project_delete") onBack();
      else reload();
    }
    return result;
  }

  async function send() {
    if (busy || !draft.trim() || !threadId || !active) return;
    nearEnd.current = true;
    if (await change("project_send", { threadId, text: draft.trim(), mode: draftMode })) {
      setDrafts((current) => ({ ...current, [threadId]: "" }));
    }
  }

  async function createThread() {
    if (busy || state.device.credits < PRICES.newProjectThread) return;
    const created = await change("project_new_thread", { title: threadTitle.trim() || "新对话" },
      "已创建新对话") as ProjectThread | undefined;
    if (created) {
      setDetail((current) => !current || current.threads.some((item) => item.id === created.id)
        ? current
        : { ...current, threads: [...current.threads, created] });
      setThread(created.id);
      setDialog(null);
      setThreadTitle("");
    }
  }

  function reportMessage(messageId: string) {
    setReport({ messageId, reason: reasons[0], block: false });
  }

  function chooseMode(key: string, mode: Mode) {
    if (MODES[mode].adult && !state.device.adult) {
      setAgeChoice({ id: key, mode });
    } else {
      setModes((current) => ({ ...current, [key]: mode }));
    }
  }

  function renderReply(message: ProjectMessage) {
    if (message.status === "cancelled") return <p className="sec-muted-note">请求已取消</p>;
    if (message.status === "answered") {
      return (
        <div className="answer-block">
          <div className="answer-meta">
            <strong>{isOwner ? project?.partner_name : "我的回答"}</strong>
            {message.answered_at && <time dateTime={message.answered_at}>{formatDate(message.answered_at)}</time>}
          </div>
          {(message.answer_text || message.answer_speech_text) && (
            <p className="answer-text">{message.answer_text || message.answer_speech_text}</p>
          )}
          {message.answer_image_url && <div className="answer-media">
            <AnswerImage src={message.answer_image_url} alt="项目回答图片" blur={message.is_seed} />
          </div>}
          {message.answer_audio_url && <div className="chat-audio-card">
            <audio src={message.answer_audio_url} controls preload="metadata" aria-label="项目语音回答" />
          </div>}
          {active && <div className="sec-reply-actions">
            {isOwner && <>
              {(["up", "down"] as const).map((value) => {
                const Icon = value === "up" ? ThumbsUp : ThumbsDown;
                return <button key={value} type="button" disabled={!!busy}
                  aria-label={value === "up" ? "赞同" : "不赞同"} aria-pressed={message.rating === value}
                  onClick={() => void change("project_rate", {
                    messageId: message.id, value: message.rating === value ? "none" : value,
                  })}>
                  <Icon size={16} />
                </button>;
              })}
              <button type="button" disabled={!!busy} title={`消耗 ${PRICES.superLike} 算力`}
                onClick={() => void change("project_super", { messageId: message.id }, "已送出超级赞")}>
                <Star size={16} /> 超级赞 {message.super_count || ""}
              </button>
            </>}
            <button type="button" disabled={!!busy} onClick={() => reportMessage(message.id)}>
              {isOwner ? "举报回复" : "举报问题"}
            </button>
          </div>}
        </div>
      );
    }
    if (!active) return null;
    if (isOwner) return (
      <div className="sec-reply-actions">
        <span><Clock3 size={15} /> 等待回复</span>
        <button type="button" disabled={!!busy}
          onClick={() => void change("project_cancel", { messageId: message.id }, "请求已取消")}>
          取消请求
        </button>
      </div>
    );
    const text = drafts[message.id] ?? "";
    const canUseMedia = !state.device.restricted && message.mode !== "normal";
    const replyMode = canUseMedia
      ? modes[message.id] ?? (MODES[message.mode].adult && !state.device.adult ? "normal" : message.mode)
      : "normal";
    return (
      <div className="sec-answer-box">
        {canUseMedia && <div className="sec-mode-pills" role="group" aria-label="回复方式">
          {(["normal", message.mode] as const).map((mode) => <Choice group={message.id} type="button" key={mode} disabled={!!busy}
            aria-pressed={replyMode === mode} onClick={() => chooseMode(message.id, mode)}>
            {MODES[mode].shortLabel}
          </Choice>)}
        </div>}
        {replyMode === "normal" ? <>
          <textarea className="textarea" maxLength={2000} value={text} rows={3}
            aria-label="项目回复" placeholder="回复这条委托…" disabled={!!busy}
            onChange={(event) => setDrafts({ ...drafts, [message.id]: event.target.value })} />
          <div className="sec-answer-actions">
            <span>{text.length}/2000</span>
            <button type="button" className="pill-btn small" disabled={!!busy || !text.trim()}
              onClick={() => void change("project_answer", { messageId: message.id, text: text.trim() }, "回复已送达")}>
              发送回复
            </button>
          </div>
        </> : <AnswerTools key={message.id} question={message} notify={notify} project busy={!!busy}
          onSubmit={async ({ durationSecs, drawMs, ...payload }) => {
            await change("project_answer", {
              ...payload, messageId: message.id, secs: durationSecs ?? (drawMs ? drawMs / 1000 : undefined),
            }, "回复已送达");
          }} />}
        <button type="button" className="text-btn" onClick={() => reportMessage(message.id)}
          disabled={!!busy}>举报问题</button>
      </div>
    );
  }

  return (
    <section className="view-page sec-page sec-project-detail">
      <div className="sec-detail-top">
        <button type="button" className="icon-btn" disabled={!!busy} onClick={onBack} aria-label="返回项目列表">
          <ArrowLeft size={19} />
        </button>
        <div className="sec-partner">
          <h1 title={project?.title}>{project?.title || "长期项目"}</h1>
          <p>{project?.partner_name}</p>
        </div>
        {detail && project?.status !== "deleted" && <div className="sec-detail-actions">
          {active && <button type="button" className="ghost-btn small" disabled={!!busy}
            onClick={() => setDialog("block")}>停止响应</button>}
          <button type="button" className="ghost-btn small danger-text" disabled={!!busy}
            onClick={() => setDialog("delete")}>删除</button>
        </div>}
      </div>

      {detail && <div className="sec-thread-strip">
        <div className="sec-thread-tabs" ref={tabs} role="group" aria-label="项目对话">
          {threads.map((item) => <Choice group="项目对话" key={item.id} type="button" title={item.title} disabled={!!busy}
            aria-pressed={item.id === threadId} onClick={() => setThread(item.id)}>
            {item.title}
          </Choice>)}
        </div>
        {isOwner && active && <button type="button" className="ghost-btn small" disabled={!!busy}
          onClick={() => setDialog("new")}>新建对话</button>}
      </div>}

      {error && <p role="alert" className="sec-muted-note">
        项目读取失败 <button type="button" className="ghost-btn small" onClick={reload}>重试</button>
      </p>}
      <div className="sec-chat-panel" ref={list} onScroll={(event) => {
        const el = event.currentTarget;
        nearEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}>
        {!detail ? (!error && <Loading>正在读取项目…</Loading>)
          : !messages.length ? <EmptyState icon={<FolderOpen size={24} />} title="还没有消息"
            text={isOwner ? "在下方输入你的第一条委托。" : "对方发起委托后，你就可以在这里回复。"} />
          : messages.map((message) => (
            <article key={message.id} className="chat-turn">
              <div className="message-user">
                <div className="user-bubble">{message.text}</div>
                <div className="mode-chip">
                  {message.is_seed && "首次问答 · "}{MODES[message.mode].shortLabel} · {formatDate(message.created_at)}
                </div>
              </div>
              {renderReply(message)}
            </article>
          ))}
      </div>

      {isOwner && active && threadId ? (
        <div className="sec-project-composer">
          <div className="sec-mode-pills" role="group" aria-label="项目回复模式">
            {MODE_ORDER.map((mode) => <Choice group="项目回复模式" key={mode} type="button" aria-pressed={draftMode === mode}
              disabled={!!busy || (mode !== "normal" && state.device.restricted)}
              onClick={() => chooseMode(threadId, mode)}>{MODES[mode].shortLabel}</Choice>)}
          </div>
          <div className="sec-composer-row">
            <textarea value={draft} rows={2} maxLength={200} disabled={!!busy} aria-label="项目请求"
              onChange={(event) => setDrafts({ ...drafts, [threadId]: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing &&
                  event.nativeEvent.keyCode !== 229 && !window.matchMedia("(pointer: coarse)").matches) {
                  event.preventDefault();
                  if (!event.repeat) void send();
                }
              }}
              placeholder={draftMode === "normal" ? "继续提问…" : `描述你需要的${MODES[draftMode].shortLabel}…`} />
            <button type="button" className="send-btn" disabled={!draft.trim() || !!busy}
              onClick={() => void send()} aria-label="发送项目请求">
              <ArrowUp size={19} />
            </button>
          </div>
          <div className="sec-composer-foot">
            <span>{draftMode !== "normal" && `今日额度已用 ${used}/${quota}`}</span>
            <span>{draft.length}/200</span>
          </div>
        </div>
      ) : project && !active ? <p className="sec-muted-note">项目已结束，仅可查看历史记录。</p> : null}

      {ageChoice && <ConfirmDialog title="确认已满 18 周岁" label="我已满 18 周岁" busy={!!busy}
        onClose={() => setAgeChoice(null)}
        onConfirm={async () => {
          if (await run("set_adult")) {
            setModes((current) => ({ ...current, [ageChoice.id]: ageChoice.mode }));
            setAgeChoice(null);
          }
        }}>
        <p>图片和语音消息仅对成年人开放。确认后无法在设置中撤销。</p>
      </ConfirmDialog>}

      {dialog === "new" && <Modal open title="新建对话" dismissible={!busy} onClose={() => setDialog(null)}>
        <p>新建对话需 {PRICES.newProjectThread} 算力，当前余额 {state.device.credits} 算力。</p>
        <form className="sec-thread-form" onSubmit={(event) => { event.preventDefault(); void createThread(); }}>
          <input className="input" value={threadTitle} aria-label="对话标题" disabled={!!busy}
            onChange={(event) => setThreadTitle(event.target.value)}
            placeholder="对话标题（选填）" maxLength={40} autoFocus />
          <div className="modal-actions">
            <button type="button" className="ghost-btn" disabled={!!busy} onClick={() => setDialog(null)}>取消</button>
            <button type="submit" className="pill-btn" disabled={!!busy || state.device.credits < PRICES.newProjectThread}>
              确认创建
            </button>
          </div>
        </form>
      </Modal>}

      {(dialog === "block" || dialog === "delete") && <ConfirmDialog
        title={dialog === "block" ? "停止项目响应？" : "删除项目？"}
        label={dialog === "block" ? "停止响应" : "删除项目"}
        busy={!!busy} danger onClose={() => setDialog(null)}
        onConfirm={async () => {
          const action = dialog === "block" ? "project_block" : "project_delete";
          if (await change(action, {}, dialog === "block" ? "已停止响应" : "项目已删除")) setDialog(null);
        }}>
        <p>{dialog === "block" ? "停止后，双方只能查看历史记录，无法继续发送消息。" : "项目将从双方的列表中移除，删除后无法恢复。"}</p>
      </ConfirmDialog>}

      {report && <ConfirmDialog title={isOwner ? "举报项目回复" : "举报项目问题"}
        label="提交举报" busy={!!busy} danger onClose={() => setReport(null)}
        onConfirm={async () => {
          if (await change("project_report", report, "举报已提交")) setReport(null);
        }}>
        <div className="field">
          <label htmlFor="project-report-reason">举报原因</label>
          <select className="select" id="project-report-reason" value={report.reason} disabled={!!busy}
            onChange={(event) => setReport({ ...report, reason: event.target.value })}>
            {reasons.map((reason) => <option key={reason}>{reason}</option>)}
          </select>
        </div>
        <label className="sec-checkbox-row">
          <input type="checkbox" disabled={!!busy} checked={report.block} onChange={(event) => setReport({ ...report, block: event.target.checked })} />
          同时停止本项目的响应
        </label>
      </ConfirmDialog>}
    </section>
  );
}
