import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  ArrowLeft, ArrowUp, ChevronRight, Clock3, Ellipsis, Inbox, RefreshCw, Star, ThumbsDown, ThumbsUp,
} from "lucide-react";
import { PRICES, REPORT_REASONS } from "@/lib/config";
import { applyProjectEdit, type ProjectEdit } from "@/lib/optimistic";
import type { ProjectDetail, ProjectMessage, ProjectThread, QuestionRecord, ReplyPreference } from "@/lib/types";
import { ago, formatDate } from "@/lib/utils";
import { AnswerImage } from "./AnswerTools";
import { AttachmentPreview, LockedMessage, MediaButtons, MessageTextarea, PreferencePicker, PromptMedia } from "./MessageTools";
import { mediaMode, preferenceText, promptCaption, promptLabel, type Attachment } from "@/lib/messages";
import { Choice } from "./Motion";
import { WorkerTranscript } from "./MyAnswersView";
import { Modal } from "./Ui";
import { AnchoredPanel } from "./AnchoredPanel";
import { ConfirmDialog, EmptyState, Loading, PageIntro, usePageAction, type PageProps } from "./SecondaryUi";

type UnsentRequest = { text: string; mode: ReplyPreference; file?: Attachment };

type DraftStore = {
  drafts: Record<string, string>;
  setDrafts: Dispatch<SetStateAction<Record<string, string>>>;
  unsent: Record<string, UnsentRequest | undefined>;
  setUnsent: Dispatch<SetStateAction<Record<string, UnsentRequest | undefined>>>;
  files: Record<string, Attachment | undefined>;
  setFiles: Dispatch<SetStateAction<Record<string, Attachment | undefined>>>;
  modes: Record<string, ReplyPreference>;
  setModes: Dispatch<SetStateAction<Record<string, ReplyPreference>>>;
};

// Project thread and message IDs are unique. Keep text drafts in memory
// while changing roles and clear them when switching identities.
export function useProjectDrafts() {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [unsent, setUnsent] = useState<Record<string, UnsentRequest | undefined>>({});
  const [files, setFiles] = useState<Record<string, Attachment | undefined>>({});
  const [modes, setModes] = useState<Record<string, ReplyPreference>>({});
  return { drafts, setDrafts, unsent, setUnsent, modes, setModes, files, setFiles };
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
  const projects = props.state.projects.filter(item => item.role === role);
  const onBack = () => onSelect(null);
  if (selected?.startsWith("direct:")) {
    return <CommissionChat key={selected} {...props} id={selected} onBack={onBack} />;
  }
  if (selected) return <ProjectConversation key={selected} {...props} id={selected} onBack={onBack} />;

  return (
    <section className="view-page sec-page">
      <PageIntro title="收到的委托" description="这里的消息只发给你。下班后也可以慢慢回。"
        actions={<button type="button" className="icon-btn" aria-label="刷新委托" title="刷新委托" disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            void refresh().finally(() => setRefreshing(false));
          }}>
          <RefreshCw size={16} className={refreshing ? "sec-spin" : ""} />
        </button>}
      />
      {!projects.length ? <EmptyState icon={<Inbox size={24} />} title="暂时没有新委托"
        text="有人点名找你聊天时，消息就会出现在这里。" />
        : <div className="sec-stack">
          {projects.map(chat => (
            <button type="button" key={chat.id} className="sec-result-card" onClick={() => onSelect(chat.id)}>
              <span>
                <strong>{chat.title}</strong>
                <small>{chat.partner_name} · {ago(chat.updated_at)}
                  {chat.status === "blocked" ? " · 已停止响应" : chat.pending_count ? " · 等你回复" : " · 已回复"}
                </small>
                {!chat.direct && <span className="sec-excerpt">{chat.last_text}</span>}
              </span>
              {(chat.pending_count > 0 || chat.unread > 0) && chat.status === "active" &&
                <span className="room-unread-dot" role="img" aria-label="有新委托" />}
              <ChevronRight size={17} />
            </button>
          ))}
        </div>}
    </section>
  );
}

type ConversationProps = PageProps & { store: DraftStore; id: string; onBack: () => void };

function CommissionChat({ state, act, notify, id, onBack, store }: ConversationProps) {
  const roomId = id.slice("direct:".length);
  const summary = state.projects.find(item => item.id === id);
  const version = summary ? summary.updated_at + ':' + summary.pending_count : null;
  const markedRead = useRef<string | null>(null);
  const [turns, setTurns] = useState<QuestionRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState<{ reason: string; block: boolean } | null>(null);
  const { busy, run } = usePageAction({ act, notify });
  const [pasting, setPasting] = useState(false);
  const { drafts, setDrafts, files, setFiles } = store;
  const list = useRef<HTMLDivElement>(null);
  const request = turns?.find(q => q.requested_worker_id === state.device.id && q.status === "queued" && !q.answer);
  const key = request?.id ?? "";
  const text = drafts[key] ?? "";
  const file = files[key];
  const setFile = (value?: Attachment) => setFiles(current => ({ ...current, [key]: value }));
  const notice = state.notifications.find(n => n.kind === "commission" && n.data?.roomId === roomId && !n.read_at);

  useEffect(() => {
    if (busy || !version) return;
    let stale = false;
    queueMicrotask(() => {
      if (stale) return;
      void act("commission_get", { roomId }).then(data => {
        if (!stale) {
          setTurns(data as QuestionRecord[]);
          setError(false);
        }
      }).catch(() => { if (!stale) setError(true); });
    });
    return () => { stale = true; };
  }, [act, roomId, revision, busy, version]);

  useEffect(() => {
    if (turns && notice?.id && markedRead.current !== notice.id && turns.some(q => q.id === notice.data.questionId)) {
      markedRead.current = notice.id;
      void act("notif_read", { id: notice.id }).catch(() => undefined);
    }
  }, [act, turns, notice]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [turns, busy]);

  async function reply() {
    if (busy || pasting || !key || (!text.trim() && !file)) return;
    const result = await run<{ answer_id: string }>("commission_answer", {
      ...file, questionId: key, projectId: id, text: text.trim(),
    });
    if (result) {
      // Keep the sent reply visible until the authoritative transcript arrives.
      const now = new Date().toISOString();
      setTurns(current => current?.map(turn => turn.id !== key ? turn : {
        ...turn, status: "answered", answered_at: now,
        answer: {
          id: result.answer_id, question_id: key, worker_device_id: state.device.id,
          worker_name: state.device.display_name, worker_color: state.device.model_color,
          worker_level: state.device.model_level, created_at: now, text: text.trim(),
          image_url: file?.imageDataUrl ?? null, audio_url: file?.audioDataUrl ?? null,
          speech_text: null, voice_effect: 0, duration_secs: file?.durationSecs ?? null,
          draw_ms: file?.drawMs ?? null, blur: false, is_demo: false, super_count: 0,
          up_count: 0, down_count: 0, my_rating: null, my_super_count: 0,
        },
      }) ?? null);
      setDrafts(current => ({ ...current, [key]: "" }));
      setFile();
      notify("已送出回答");
    }
  }

  return <section className="view-page sec-page sec-project-detail">
    <div className="sec-detail-top">
      <button type="button" className="icon-btn" disabled={!!busy} onClick={onBack} aria-label="返回委托列表">
        <ArrowLeft size={19} />
      </button>
      <div className="sec-partner"><h1>{summary?.partner_name ?? "收到的委托"}</h1></div>
      {request && summary && <button type="button" className="ghost-btn small" disabled={!!busy}
        onClick={() => setReport({ reason: REPORT_REASONS.question[0], block: false })}>举报问题</button>}
    </div>
    <div className="sec-chat-panel" ref={list}>
      {!summary ? <p className="sec-muted-note">这条委托已撤回。</p> :
        error ? <p role="alert">暂时无法读取委托 <button type="button" className="ghost-btn small"
          onClick={() => setRevision(value => value + 1)}>重试</button></p> :
          !turns ? <Loading>正在读取对话…</Loading> :
            <WorkerTranscript turns={turns} deviceId={state.device.id} replying={key} />}
      {busy === "commission_answer" && <div className="answer-block" data-mine="true">
        <div className="answer-meta" role="status">正在送出回答…</div>
        {text && <p className="answer-text">{text}</p>}
        {file?.imageDataUrl && <AnswerImage src={file.imageDataUrl} alt="发送中的图片" />}
        {file?.audioDataUrl && <audio controls src={file.audioDataUrl} />}
      </div>}
    </div>
    {!!summary?.pending_count && request && !error && busy !== "commission_answer" &&
      <div className="composer-box">
        <AttachmentPreview file={file} remove={() => setFile()} disabled={!!busy} />
        <MessageTextarea key={key} device={state.device} act={act} notify={notify}
          file={file} setFile={setFile} onPasting={setPasting} aria-label="委托回复" rows={2} maxLength={2000} placeholder="回复这条委托…" value={text} disabled={!!busy}
          onChange={event => {
            const value = event.target.value;
            setDrafts(current => ({ ...current, [key]: value }));
          }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing &&
              event.nativeEvent.keyCode !== 229 && !window.matchMedia("(pointer: coarse)").matches) {
              event.preventDefault();
              if (!event.repeat) void reply();
            }
          }} />
        <div className="composer-tools">
          <MediaButtons device={state.device} act={act} notify={notify} setFile={setFile} disabled={!!busy || pasting} />
          <span className="composer-spacer" />
          {text.length > 1800 && <span className="composer-count">{text.length}/2000</span>}
          <button type="button" className="send-btn" aria-label="发送回复" disabled={!!busy || pasting || (!text.trim() && !file)}
            onClick={() => void reply()}><ArrowUp size={19} /></button>
        </div>
      </div>}
    {report && request && <ConfirmDialog title="举报委托" label="提交举报" busy={!!busy} danger
      onClose={() => setReport(null)} onConfirm={async () => {
        if (await run("commission_report", { ...report, questionId: request.id }, "举报已提交")) {
          setReport(null);
          if (report.block) onBack();
        }
      }}>
      <div className="field">
        <label htmlFor="commission-reason">举报原因</label>
        <select id="commission-reason" className="select" value={report.reason}
          onChange={e => setReport({ ...report, reason: e.target.value })}>
          {REPORT_REASONS.question.map(reason => <option key={reason}>{reason}</option>)}
        </select>
      </div>
      <label className="sec-checkbox-row"><input type="checkbox" checked={report.block}
        onChange={e => setReport({ ...report, block: e.target.checked })} />同时屏蔽这位提问者</label>
    </ConfirmDialog>}
  </section>;
}

function ProjectConversation({ state, act, notify, id, onBack, store }: ConversationProps) {
  const more = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState(false);
  const [confirmed, setDetail] = useState<ProjectDetail | null>(null);
  const [pending, setPending] = useState<ProjectEdit | null>(null);
  const { drafts, setDrafts, unsent, setUnsent, modes, setModes, files, setFiles } = store;
  const detail = confirmed && pending ? applyProjectEdit(confirmed, pending) : confirmed;
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [thread, setThread] = useState<string | null>(null);
  const [threadTitle, setThreadTitle] = useState("");
  const [dialog, setDialog] = useState<"delete" | "block" | "new" | null>(null);
  const [report, setReport] = useState<{ messageId: string; reason: string; block: boolean } | null>(null);
  const { busy, run } = usePageAction({ act, notify });
  const [pasting, setPasting] = useState(false);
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
  const awaiting = messages.some(m => m.status === "pending");
  const directAllowed = summary?.can_send !== false;
  const draft = threadId ? drafts[threadId] ?? "" : "";
  const draftMode = threadId ? modes[threadId] ?? "any" : "any";
  const file = threadId ? files[threadId] : undefined;
  const setFile = (key: string, value?: Attachment) => setFiles(current => ({ ...current, [key]: value }));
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
        setFile(String(payload.messageId));
      }
      setDetail((current) => current && applyProjectEdit(current, edit, result));
    }
    setPending(null);
    return result;
  }

  async function send() {
    if (busy || pasting || awaiting || !directAllowed || (!draft.trim() && !file) || !threadId || !active) return;
    nearEnd.current = true;
    setDrafts((current) => ({ ...current, [threadId]: "" }));
    setModes((current) => ({ ...current, [threadId]: "any" }));
    setFile(threadId);
    const result = await change("project_send", { ...file, threadId, text: promptLabel(draft, file),
      mode: mediaMode(file), preference: draftMode });
    if (!result) setUnsent((current) => ({ ...current, [threadId]: { text: draft, mode: draftMode, file } }));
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

  function renderReply(message: ProjectMessage) {
    if (message.id === "sending") return <span role="status" className="sec-field-hint">正在发送…</span>;
    if (message.status === "cancelled") return <p className="sec-muted-note">请求已取消</p>;
    if (message.status === "answered") {
      return (
        <div className="answer-block" data-mine={!isOwner}>
          <div className="answer-meta">
            <strong>{isOwner ? project?.partner_name : "我的回答"}</strong>
            {message.answered_at && <time dateTime={message.answered_at}>{formatDate(message.answered_at)}</time>}
          </div>
          {(message.answer_text || message.answer_speech_text) && (
            <p className="answer-text">{message.answer_text || message.answer_speech_text}</p>
          )}
          {message.media_locked && <LockedMessage />}
          {message.answer_image_url && <div className="answer-media">
            <AnswerImage src={message.answer_image_url} alt="委托回答图片" blur={message.is_seed} />
          </div>}
          {message.answer_audio_url && <div className="chat-audio-card">
            <audio src={message.answer_audio_url} controls preload="metadata" aria-label="委托语音回答" />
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
    const replyFile = files[message.id];
    return (
      <div className="sec-answer-box">
          <AttachmentPreview file={replyFile} remove={() => setFile(message.id)} disabled={!!busy} />
          <MessageTextarea device={state.device} act={act} notify={notify} file={replyFile}
            setFile={file => setFile(message.id, file)} onPasting={setPasting}
            className="textarea" maxLength={2000} value={text} rows={3}
            aria-label="委托回复" placeholder="回复这条委托…" disabled={!!busy}
            onChange={(event) => {
              const value = event.target.value;
              setDrafts((current) => ({ ...current, [message.id]: value }));
            }} />
          <div className="sec-answer-actions">
            <MediaButtons device={state.device} act={act} notify={notify}
              disabled={!!busy || pasting} setFile={file => setFile(message.id, file)} />
            <span>{text.length}/2000</span>
            <button type="button" className="pill-btn small" disabled={!!busy || pasting || (!text.trim() && !replyFile)}
              onClick={() => void change("project_answer", { ...replyFile, messageId: message.id, text: text.trim(),
                secs: replyFile?.durationSecs ?? (replyFile?.drawMs ? replyFile.drawMs / 1000 : undefined) })}>
              发送回复
            </button>
          </div>
        <button type="button" className="text-btn" onClick={() => reportMessage(message.id)}
          disabled={!!busy}>举报问题</button>
      </div>
    );
  }

  return (
    <section className="view-page sec-page sec-project-detail">
      <div className="sec-detail-top">
        <button type="button" className="icon-btn" disabled={!!busy} onClick={onBack} aria-label={isOwner ? "返回最近对话" : "返回委托列表"}>
          <ArrowLeft size={19} />
        </button>
        <div className="sec-partner">
          <h1 title={project?.title}>{project?.title || "以前的对话"}</h1>
          <p>{project?.partner_name}</p>
        </div>
        {detail && project?.status !== "deleted" && <>
          <button type="button" ref={more} aria-label="对话选项" aria-expanded={options}
            disabled={!!busy} className="icon-btn" onClick={() => setOptions(value => !value)}><Ellipsis size={18} /></button>
          {options && <AnchoredPanel anchor={more} label="对话选项" close={() => setOptions(false)} align="end">
            {active && <button type="button" onClick={() => { setOptions(false); setDialog("block"); }}>停止响应</button>}
            <button type="button" className="danger-text" onClick={() => { setOptions(false); setDialog("delete"); }}>删除对话</button>
          </AnchoredPanel>}
        </>}
      </div>

      {detail && <div className="sec-thread-strip">
        <div className="sec-thread-tabs" ref={tabs} role="group" aria-label="话题">
          {threads.map((item) => <Choice group="话题" key={item.id} type="button" title={item.title} disabled={!!busy}
            aria-pressed={item.id === threadId} onClick={() => setThread(item.id)}>
            {item.title}
          </Choice>)}
        </div>
        {isOwner && active && directAllowed && <button type="button" className="ghost-btn small" disabled={!!busy}
          onClick={() => setDialog("new")}>另开话题</button>}
      </div>}

      {error && <p role="alert" className="sec-muted-note">
        对话读取失败 <button type="button" className="ghost-btn small" onClick={reload}>重试</button>
      </p>}
      <div className="sec-chat-panel" ref={list} onScroll={(event) => {
        const el = event.currentTarget;
        nearEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}>
        {!detail ? (!error && <Loading>正在读取对话…</Loading>)
          : !messages.length ? <EmptyState icon={<Inbox size={24} />} title="还没有消息"
            text={isOwner ? "在下方输入你的第一条委托。" : "对方发起委托后，你就可以在这里回复。"} />
          : messages.map((message) => {
            const posting = pending?.action === "project_answer" && pending.payload.messageId === message.id;
            const original = posting ? confirmed?.messages.find((item) => item.id === message.id) : null;
            return (
            <article key={message.id} className="chat-turn">
              <div className="message-user" data-mine={isOwner}>
                <PromptMedia message={message} conceal={!isOwner} />
                {promptCaption(message) && <div className="user-bubble">{promptCaption(message)}</div>}
                <div className="mode-chip">
                  {message.is_seed && "首次问答 · "}{preferenceText(message, !isOwner) && preferenceText(message, !isOwner) + " · "}{formatDate(message.created_at)}
                </div>
              </div>
              <div hidden={posting}>{renderReply(original ?? message)}</div>
              {posting && renderReply(message)}
            </article>
          );})}
      </div>

      {isOwner && active && threadId ? (
        <div className="sec-project-composer">
          {failed && <button type="button" className="failed-draft" disabled={!!busy || pasting} onClick={() => {
            setDrafts((current) => ({ ...current, [threadId]: failed.text }));
            setModes((current) => ({ ...current, [threadId]: failed.mode }));
            setFile(threadId, failed.file);
            setUnsent((current) => ({ ...current, [threadId]: draft || file ? { text: draft, mode: draftMode, file } : undefined }));
          }}>恢复未发送的草稿</button>}
          <AttachmentPreview file={file} remove={() => setFile(threadId)} />
          <div className="sec-composer-row">
            <MessageTextarea key={threadId} device={state.device} act={act} notify={notify}
              file={file} setFile={file => setFile(threadId, file)} onPasting={setPasting}
              value={draft} rows={2} maxLength={200} readOnly={threadId === "creating"} aria-label="委托"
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
              placeholder={!directAllowed ? "对方暂停接收委托" : awaiting ? "收到回复或取消后再发送" : file ? "补充一句话（选填）" : "继续提问…"} />
            <button type="button" className="send-btn" disabled={(!draft.trim() && !file) || !!busy || pasting || awaiting || !directAllowed}
              onClick={() => void send()} aria-label="发送委托">
              <ArrowUp size={19} />
            </button>
          </div>
          <div className="sec-composer-foot">
            <MediaButtons device={state.device} act={act} notify={notify} disabled={!!busy || pasting}
              setFile={file => setFile(threadId, file)} />
            <PreferencePicker value={draftMode} disabled={!!busy}
              change={mode => setModes(current => ({ ...current, [threadId]: mode }))} />
            <span className="composer-spacer" />
            {file && <span>今日 {used}/{quota}</span>}
            <span>{draft.length}/200</span>
          </div>
        </div>
      ) : project && !active ? <p className="sec-muted-note">对话已结束，仅可查看历史记录。</p> : null}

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
        title={dialog === "block" ? "停止接收消息？" : "删除对话？"}
        label={dialog === "block" ? "停止响应" : "删除对话"}
        busy={!!busy} danger onClose={() => setDialog(null)}
        onConfirm={async () => {
          const action = dialog === "block" ? "project_block" : "project_delete";
          setDialog(null);
          if (action === "project_delete") onBack();
          await change(action, {});
        }}>
        <p>{dialog === "block" ? "停止后，双方只能查看历史记录，无法继续发送消息。" : "这段对话将从双方的列表中移除，删除后无法恢复。"}</p>
      </ConfirmDialog>}

      {report && <ConfirmDialog title={isOwner ? "举报委托回复" : "举报委托问题"}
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
          同时停止接收对方的消息
        </label>
      </ConfirmDialog>}
    </section>
  );
}
