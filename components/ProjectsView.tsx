import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  ArrowLeft, ArrowUp, ChevronRight, Clock3, FolderOpen, RefreshCw, Star, ThumbsDown, ThumbsUp,
} from "lucide-react";
import { MODE_ORDER, MODES, PRICES, REPORT_REASONS, type Mode } from "@/lib/config";
import { applyProjectEdit, type ProjectEdit } from "@/lib/optimistic";
import type { ProjectDetail, ProjectMessage, ProjectThread } from "@/lib/types";
import { ago, formatDate } from "@/lib/utils";
import { AnswerImage, AnswerTools } from "./AnswerTools";
import { Choice } from "./Motion";
import { Modal } from "./Ui";
import { ConfirmDialog, EmptyState, Loading, PageIntro, usePageAction, type PageProps } from "./SecondaryUi";

type UnsentRequest = { text: string; mode: Mode };

type DraftStore = {
  drafts: Record<string, string>;
  setDrafts: Dispatch<SetStateAction<Record<string, string>>>;
  unsent: Record<string, UnsentRequest | undefined>;
  setUnsent: Dispatch<SetStateAction<Record<string, UnsentRequest | undefined>>>;
  modes: Record<string, Mode>;
  setModes: Dispatch<SetStateAction<Record<string, Mode>>>;
};

// Project thread and message IDs are unique. Keep text drafts in memory
// while changing roles and clear them when switching identities.
export function useProjectDrafts() {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [unsent, setUnsent] = useState<Record<string, UnsentRequest | undefined>>({});
  const [modes, setModes] = useState<Record<string, Mode>>({});
  return { drafts, setDrafts, unsent, setUnsent, modes, setModes };
}

interface ProjectsProps extends PageProps {
  store: DraftStore;
  role: ProjectDetail["project"]["role"];
  selected: string | null;
  onSelect: (id: string | null) => void;
  refresh: () => Promise<void>;
}

export function ProjectsView({ role, selected, onSelect, refresh, ...props }: ProjectsProps) {
  const [refreshing, setRefreshing] = useState(false);
  const projects = props.state.projects.filter((item) => item.role === role);
  const asking = role === "owner";

  if (selected) return <ProjectConversation key={selected} {...props} id={selected} onBack={() => onSelect(null)} />;

  return (
    <section className="view-page sec-page">
      <PageIntro title={asking ? "我发起的项目" : "收到的委托"} description={asking ? "和聊得来的碳基小模型接着聊，对方不在也能留言。" : "有人想接着听你聊。就算下班了，也可以慢慢回。"}
        actions={<button type="button" className="ghost-btn small" disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            void refresh().finally(() => setRefreshing(false));
          }}>
          <RefreshCw size={15} className={refreshing ? "sec-spin" : ""} /> 刷新
        </button>}
      />
      {!projects.length ? <EmptyState icon={<FolderOpen size={25} />}
        title={asking ? "还没发起过项目" : "暂时没有新委托"}
        text={asking ? `在喜欢的回答下点「更多操作」，花 ${PRICES.createProject} 算力建立长期项目。`
          : "有人把你的回答加入长期项目后，就能在这里接着聊。"} />
        : <div className="sec-stack">
              {projects.map((project) => (
                <button type="button" key={project.id} className="sec-result-card"
                  disabled={project.id.startsWith("creating:")} onClick={() => onSelect(project.id)}>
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
          </div>}
    </section>
  );
}

function ProjectConversation({ state, act, notify, id, onBack, store }: PageProps & {
  store: DraftStore;
  id: string;
  onBack: () => void;
}) {
  const [confirmed, setDetail] = useState<ProjectDetail | null>(null);
  const [pending, setPending] = useState<ProjectEdit | null>(null);
  const { drafts, setDrafts, unsent, setUnsent, modes, setModes } = store;
  const detail = confirmed && pending ? applyProjectEdit(confirmed, pending) : confirmed;
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [thread, setThread] = useState<string | null>(null);
  const [threadTitle, setThreadTitle] = useState("");
  const [dialog, setDialog] = useState<"delete" | "block" | "new" | null>(null);
  const [ageChoice, setAgeChoice] = useState<{ id: string; mode: Mode } | null>(null);
  const [report, setReport] = useState<{ messageId: string; reason: string; block: boolean } | null>(null);
  const { busy, run } = usePageAction({ act, notify });
  const list = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const nearEnd = useRef(true);
  const readVersion = useRef(0);
  const summary = state.projects.find((item) => item.id === id);
  const isOwner = detail?.project.role === "owner";
  const project = detail?.project ?? summary;
  const active = project?.status === "active";
  const threads = detail?.threads ?? [];
  const selectedThread = pending?.action === "project_new_thread" ? "creating" : thread;
  const activeThread = threads.find((item) => item.id === selectedThread) ?? threads[0];
  const threadId = activeThread?.id;
  const messages = (detail?.messages ?? []).filter((message) => message.thread_id === threadId);
  const draft = threadId ? drafts[threadId] ?? "" : "";
  const draftMode = threadId ? modes[threadId] ?? "normal" : "normal";
  const failed = threadId ? unsent[threadId] : undefined;
  const used = state.device.daily_date === new Date().toISOString().slice(0, 10) ? state.device.daily_multimodal_used : 0;
  const quota = state.device.daily_multimodal_limit;
  const messageVersion = messages.map((message) => message.id + message.status).join(",");
  const reasons = isOwner ? REPORT_REASONS.answer : REPORT_REASONS.question;

  useEffect(() => {
    if (busy || id.startsWith("creating:")) return;
    const version = ++readVersion.current;
    let cancelled = false;
    void act("project_get", { projectId: id }).then((result) => {
      if (cancelled || version !== readVersion.current) return;
      const next = result as ProjectDetail;
      setDetail(next);
      setError(false);
      setThread((current) => current ?? next.messages.at(-1)?.thread_id ?? next.threads[0]?.id ?? null);
    }).catch(() => {
      if (!cancelled && version === readVersion.current) setError(true);
    });
    return () => { cancelled = true; };
  }, [act, id, revision, busy, summary?.updated_at, summary?.status]);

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
    if (busy) return;
    const edit = { action, payload, at: new Date().toISOString(), sender: state.device.id };
    readVersion.current++;
    setPending(edit);
    const result = await run(action, { projectId: id, ...payload }, success);
    if (result) {
      if (action === "project_answer") {
        setDrafts((current) => ({ ...current, [String(payload.messageId)]: "" }));
      }
      setDetail((current) => current && applyProjectEdit(current, edit, result));
    }
    setPending(null);
    return result;
  }

  async function send() {
    if (busy || !draft.trim() || !threadId || !active) return;
    nearEnd.current = true;
    setDrafts((current) => ({ ...current, [threadId]: "" }));
    setModes((current) => ({ ...current, [threadId]: "normal" }));
    const result = await change("project_send", { threadId, text: draft.trim(), mode: draftMode });
    if (!result) setUnsent((current) => ({ ...current, [threadId]: { text: draft, mode: draftMode } }));
  }

  async function createThread() {
    if (busy || state.device.credits < PRICES.newProjectThread) return;
    setDialog(null);
    const created = await change("project_new_thread", { title: threadTitle.trim() || "新对话" }) as ProjectThread | undefined;
    if (created) {
      setThread(created.id);
      setThreadTitle("");
    } else setDialog("new");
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
    if (message.id === "sending") return <span role="status" className="sec-field-hint">正在发送…</span>;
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
          {pending?.action === "project_answer" && pending.payload.messageId === message.id
            ? <span className="sec-field-hint">正在送出回答…</span>
            : active && <div className="sec-reply-actions">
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
            onChange={(event) => {
              const value = event.target.value;
              setDrafts((current) => ({ ...current, [message.id]: value }));
            }} />
          <div className="sec-answer-actions">
            <span>{text.length}/2000</span>
            <button type="button" className="pill-btn small" disabled={!!busy || !text.trim()}
              onClick={() => void change("project_answer", { messageId: message.id, text: text.trim() })}>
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
        <button type="button" className="icon-btn" disabled={!!busy} onClick={onBack} aria-label={isOwner ? "返回项目列表" : "返回委托列表"}>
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
        {!detail ? (!error && <Loading>{id.startsWith("creating:") ? "正在把这段问答放进项目…" : "正在读取项目…"}</Loading>)
          : !messages.length ? <EmptyState icon={<FolderOpen size={24} />} title="还没有消息"
            text={isOwner ? "在下方输入你的第一条委托。" : "对方发起委托后，你就可以在这里回复。"} />
          : messages.map((message) => {
            const posting = pending?.action === "project_answer" && pending.payload.messageId === message.id;
            const original = posting ? confirmed?.messages.find((item) => item.id === message.id) : null;
            return (
            <article key={message.id} className="chat-turn">
              <div className="message-user">
                <div className="user-bubble">{message.text}</div>
                <div className="mode-chip">
                  {message.is_seed && "首次问答 · "}{MODES[message.mode].shortLabel} · {formatDate(message.created_at)}
                </div>
              </div>
              <div hidden={posting}>{renderReply(original ?? message)}</div>
              {posting && renderReply(message)}
            </article>
          );})}
      </div>

      {isOwner && active && threadId ? (
        <div className="sec-project-composer">
          {failed && <button type="button" className="failed-draft" disabled={!!busy} onClick={() => {
            setDrafts((current) => ({ ...current, [threadId]: failed.text }));
            setModes((current) => ({ ...current, [threadId]: failed.mode }));
            setUnsent((current) => ({ ...current, [threadId]: draft ? { text: draft, mode: draftMode } : undefined }));
          }}>恢复未发送的{MODES[failed.mode].shortLabel}草稿</button>}
          <div className="sec-mode-pills" role="group" aria-label="项目回复模式">
            {MODE_ORDER.map((mode) => <Choice group="项目回复模式" key={mode} type="button" aria-pressed={draftMode === mode}
              disabled={!!busy || (mode !== "normal" && state.device.restricted)}
              onClick={() => chooseMode(threadId, mode)}>{MODES[mode].shortLabel}</Choice>)}
          </div>
          <div className="sec-composer-row">
            <textarea value={draft} rows={2} maxLength={200} readOnly={threadId === "creating"} aria-label="项目请求"
              onChange={(event) => {
                const value = event.target.value;
                setDrafts((current) => ({ ...current, [threadId]: value }));
              }}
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
            <span>{draftMode !== "normal" && `仅本次 · 今日额度已用 ${used}/${quota}`}</span>
            <span>{draft.length}/200</span>
          </div>
        </div>
      ) : project && !active ? <p className="sec-muted-note">项目已结束，仅可查看历史记录。</p> : null}

      {ageChoice && <ConfirmDialog title="确认已满 18 周岁" label="我已满 18 周岁" busy={!!busy}
        onClose={() => setAgeChoice(null)}
        onConfirm={async () => {
          const previous = modes[ageChoice.id] ?? "normal";
          setModes((current) => ({ ...current, [ageChoice.id]: ageChoice.mode }));
          setAgeChoice(null);
          if (!await run("set_adult")) setModes((current) => ({ ...current, [ageChoice.id]: previous }));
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
          setDialog(null);
          if (action === "project_delete") onBack();
          await change(action, {});
        }}>
        <p>{dialog === "block" ? "停止后，双方只能查看历史记录，无法继续发送消息。" : "项目将从双方的列表中移除，删除后无法恢复。"}</p>
      </ConfirmDialog>}

      {report && <ConfirmDialog title={isOwner ? "举报项目回复" : "举报项目问题"}
        label="提交举报" busy={!!busy} danger onClose={() => setReport(null)}
        onConfirm={async () => {
          setReport(null);
          if (!await change("project_report", report, "举报已提交")) setReport(report);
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
