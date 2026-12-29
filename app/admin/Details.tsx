import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Copy, ImageIcon, LoaderCircle, X } from "lucide-react";
import { EVOLUTION_TITLES, MODES, thinkingLabel } from "@/lib/config";
import { preferenceText, promptCaption } from "@/lib/messages";
import { ledgerLabels } from "@/lib/ledger";
import { Account } from "./Account";
import { FetchState, Pagination, TicketState } from "./Records";
import {
  caseLabels, count, date, outcomes, section, shortId, sourceLabels, targetLabels, username,
  type CaseFile, type Discussion, type Panel, type Profile, type Screen, type Turn,
} from "./model";
import { request, useResource } from "./request";
import s from "./admin.module.css";

type Actions = {
  open: (target: Panel) => void;
  navigate: (screen: Screen) => void;
  done: (text: string) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
};
type ReadPanel = Exclude<Panel, { action: "account" }>;

function Identifier({ id }: { id: string }) {
  const [status, setStatus] = useState("");
  return <button className={s.id} type="button" aria-label="复制完整编号" title={id} onClick={async () => {
    try {
      await navigator.clipboard.writeText(id);
      setStatus("已复制");
      setTimeout(() => setStatus(""), 1800);
    } catch {
      setStatus(id);
    }
  }}>{status || shortId(id)}{status === "已复制" ? <Check /> : <Copy />}</button>;
}

function Person({ id, name, open }: { id: string; name?: string | null; open: Actions["open"] }) {
  return <button className={s.link} title={id} onClick={() => open({ action: "user", id })}>
    {name ? username(name) : "用户 " + shortId(id)}<ChevronRight />
  </button>;
}

function mediaUrl(value: string | null) {
  if (!value || !process.env.NEXT_PUBLIC_SUPABASE_URL) return;
  try {
    const parsed = new URL(value);
    if (parsed.origin === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin &&
        parsed.pathname.startsWith("/storage/v1/object/public/media/")) return parsed.href;
  } catch { /* Show a placeholder if the attachment URL is malformed. */ }
}

const statuses = { queued: "待接题", assigned: "回答中", expired: "已超时", cancelled: "已取消", pending: "等待回复", answered: "已回答" };

function Media({ image, voice }: { image?: string | null; voice?: string | null }) {
  const [show, setShow] = useState(false);
  const [failed, setFailed] = useState(false);
  const picture = mediaUrl(image ?? null);
  const audio = mediaUrl(voice ?? null);
  if (failed || (image && !picture) || (voice && !audio)) return <span className={s.muted}>附件暂不可用</span>;
  if (audio) return <audio controls src={audio} preload="none" aria-label="语音消息" onError={() => setFailed(true)} />;
  if (!picture) return null;
  return show ? <a href={picture} rel="noreferrer" target="_blank" aria-label="打开原图">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={s.picture} src={picture} alt="消息图片" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  </a> : <button className={s.secondary} onClick={() => setShow(true)}><ImageIcon />点击查看图片</button>;
}

function Messages({ turn, focused, open }: { turn: Turn; focused?: boolean; open: Actions["open"] }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "center" });
  }, [focused]);
  return <article ref={ref} className={s.turn} data-focus={focused}>
    <div className={s.messageHead}>
      <strong>提问</strong>
      <span>{turn.seed ? "首次问答" : MODES[turn.mode]?.shortLabel || "文字"}
        {turn.thinking_level && " · " + thinkingLabel(turn.thinking_level)}</span>
      <time dateTime={turn.created_at}>{date(turn.created_at)}</time>
    </div>
    {promptCaption(turn) && <p className={s.bodyText}>{promptCaption(turn)}</p>}
    <Media image={turn.request_image_url} voice={turn.request_audio_url} />
    {preferenceText(turn, false) && <p className={s.muted}>{preferenceText(turn, false)}</p>}
    {turn.status === "answered" ? <div className={s.reply}>
      <div className={s.messageHead}>
        <strong>回答</strong>
        {turn.worker_id && <Person id={turn.worker_id} name={turn.worker} open={open} />}
        {turn.answered_at && <time dateTime={turn.answered_at}>{date(turn.answered_at)}</time>}
      </div>
      {(turn.answer_text || turn.speech_text) && <p className={s.bodyText}>{turn.answer_text || turn.speech_text}</p>}
      <Media image={turn.image_url} voice={turn.audio_url} />
    </div> : <span className={s.muted}>{statuses[turn.status]}</span>}
  </article>;
}

function ConversationDetail({ data, focus, move, open }: {
  data: Discussion; focus?: string; move: (page: number) => void; open: Actions["open"];
}) {
  const info = data.info;
  const state = { active: "", deleted: "已删除", blocked: "已停止", archived: "已归档" }[info.status];
  return <>
    <div className={s.row}><span className={s.muted}>{sourceLabels[info.source]}{state && " · " + state}</span>
      <Identifier id={info.id} /></div>
    <h2 className={s.title}>{info.title}</h2>
    {info.project && <p className={s.muted}>所属项目　{info.project}</p>}
    <div className={s.messageHead}>
      <span>发起人</span><Person id={info.owner_id} name={info.owner} open={open} />
      <time dateTime={info.created_at}>{date(info.created_at, true)}</time>
    </div>
    <div className={s.thread}>
      {data.turns.map(turn => <Messages key={turn.id} turn={turn} open={open} focused={turn.id === focus} />)}
      {!data.turns.length && <p className={s.empty}>这个对话还没有消息</p>}
    </div>
    <Pagination total={info.turn_count} page={data.page} size={50} move={move} />
  </>;
}

function Decision({ change, options, heading, help, done, setBusy, busy }: {
  change: { action: "review"; data: CaseFile } | { action: "restriction"; data: Profile };
  options: string[]; heading: string; help: string;
} & Pick<Actions, "done" | "setBusy" | "busy">) {
  const [choice, setChoice] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  async function submit() {
    if (busy || choice === null || note.trim().length < 2) return;
    setBusy(true);
    setError("");
    try {
      if (change.action === "review") {
        const { item, report, appeals } = change.data;
        await request({ action: "review", kind: item.kind, id: item.id, accept: choice === 0, note,
          reportStatus: report?.status, appealCount: appeals.length });
      } else {
        await request({ action: "restriction", id: change.data.id, restricted: !change.data.restricted, note });
      }
      done("已保存处理结果并发送站内通知");
    } catch (err) {
      setError((err as Error).message);
      if ((err as Error).message.includes("新进展")) setConflict(true);
    } finally {
      setBusy(false);
    }
  }
  return <section className={s.decision}>
    <h3>{heading}</h3>
    <div className={s.actions}>
      {options.map((option, i) => <button key={option} type="button" aria-pressed={choice === i}
        className={s.secondary} disabled={busy || conflict} onClick={() => setChoice(choice === i ? null : i)}>
        {choice === i && <Check />}{option}
      </button>)}
    </div>
    {choice !== null && <>
      <label className={s.field}>处理意见
        <textarea rows={4} maxLength={300} disabled={busy || conflict}
          placeholder="填写原因或处理方式，至少 2 个字" value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <p className={s.muted}>{help}</p>
      {error && <p role="alert" className={s.error}>{error}</p>}
      <button className={s.primary} disabled={busy || conflict || note.trim().length < 2} onClick={submit}>
        {busy ? <><LoaderCircle className={s.spin} />正在保存…</> : "确认" + options[choice]}
      </button>
    </>}
  </section>;
}

function UserDetail({ data, actions }: { data: Profile; actions: Actions }) {
  return <>
    <div className={s.row}><h2>{username(data.name)}</h2><Identifier id={data.id} /></div>
    <div className={s.chips}>
      <span className={s.state} data-tone={data.restricted ? "warm" : "green"}>{data.restricted ? "仅限文字" : "正常"}</span>
      <span>{data.working ? "正在上班" : "未上班"}</span>
      <span>{EVOLUTION_TITLES[data.model_color]}</span>
    </div>
    {data.restriction_note && <p className={s.bodyText}>限制原因　{data.restriction_note}</p>}
    <dl className={s.details}>
      <div><dt>创建时间</dt><dd>{date(data.created_at, true)}</dd></div>
      <div><dt>最近活跃</dt><dd>{date(data.last_seen, true)}</dd></div>
      <div><dt>提问 / 回答</dt><dd>{count(data.questions)} / {count(data.answered)}</dd></div>
      <div><dt>赞同 / 不赞同</dt><dd>{count(data.likes)} / {count(data.dislikes)}</dd></div>
      <div><dt>参与项目</dt><dd>{count(data.projects)}</dd></div>
      <div><dt>收到举报</dt><dd>{count(data.reports)}</dd></div>
    </dl>
    <button className={s.secondary} onClick={() => actions.navigate(section("conversations", "all", data.id))}>
      查看参与的对话<ArrowUpRight />
    </button>
    <section className={s.ledger}>
      <div className={s.row}><h3>最近算力明细</h3><span>余额 {count(data.credits)}</span></div>
      {data.ledger.map((entry, i) => <div key={i} className={s.entry}>
        <span>{ledgerLabels[entry.reason] ?? entry.reason}</span>
        <time dateTime={entry.created_at}>{date(entry.created_at)}</time>
        <b>{entry.delta > 0 ? "+" : ""}{entry.delta}</b>
      </div>)}
      {!data.ledger.length && <p className={s.muted}>暂无算力变动</p>}
    </section>
    <Decision change={{ action: "restriction", data }} options={[data.restricted ? "解除限制" : "限制为文字模式"]}
      heading="使用权限" help={data.restricted ? "恢复原有模式权限，并向用户发送处理意见。" :
        "用户将只能发起文字请求、接收文字问题和发送文字回复。处理意见会发给本人。"} {...actions} />
  </>;
}

function CaseDetail({ data, actions }: { data: CaseFile; actions: Actions }) {
  const { item, target, evidence, report, appeals } = data;
  const { open } = actions;
  const linked = item.kind === "appeal" || appeals.some(a => a.status === "pending");
  return <>
    <div className={s.row}><TicketState item={item} /><Identifier id={item.id} /></div>
    <h2 className={s.title}>{caseLabels[item.kind]}{item.target_type && " · " + targetLabels[item.target_type]}</h2>
    <div className={s.messageHead}>
      <span>提交人</span><Person id={item.user_id} name={item.submitter} open={open} />
      <time dateTime={item.created_at}>{date(item.created_at, true)}</time>
    </div>
    <p className={s.note}>{item.description}</p>
    {report && <section className={s.evidence}>
      {item.kind === "appeal" && <>
        <div className={s.row}><h3>原举报</h3><button className={s.link}
          onClick={() => open({ action: "case", id: report.id, kind: "report" })}>查看举报<ChevronRight /></button></div>
        <p className={s.bodyText}>{report.reason}</p>
      </>}
      {item.kind === "report" && appeals.map(appeal => <div key={appeal.id}>
        <div className={s.row}><h3>关联申诉</h3><TicketState item={appeal} /></div>
        <p className={s.bodyText}>{appeal.description}</p>
      </div>)}
      <div className={s.messageHead}><span>被举报人</span>
        {target ? <Person id={target.id} name={target.name} open={open} /> : <span>记录已移除</span>}
        {target?.restricted && <span className={s.state} data-tone="warm">仅限文字</span>}
        {report.block_target && <span>提交人已屏蔽对方</span>}
      </div>
      {evidence ? <Messages open={open} turn={evidence} /> :
        item.target_type !== "user" && <p className={s.muted}>原消息已不可用，请结合其他记录核实。</p>}
      {report.conversation_id && report.source && <button className={s.secondary} onClick={() => open({
        action: "conversation", source: report.source!, id: report.conversation_id!, focus: report.turn_id ?? undefined,
      })}>查看完整对话<ArrowUpRight /></button>}
    </section>}
    {item.status === "pending" ? <Decision change={{ action: "review", data }}
      options={outcomes[item.kind]} heading="处理结果"
      help={item.kind === "complaint" ? "处理意见会发给提交人。" :
        (linked ? "原举报和申诉将一并结案，结论相反。" : "") +
        "处理意见会发给双方，请勿包含身份信息。如需限制账号，请打开用户资料。"} {...actions} />
      : <section className={s.decision}>
        <h3>处理意见</h3>
        <p className={s.bodyText}>{item.review_note || "未记录处理意见"}</p>
        <p className={s.muted}>{item.reviewed_by}　{item.reviewed_at && date(item.reviewed_at, true)}</p>
      </section>}
  </>;
}

function ResourcePanel({ target, actions, revision }: { target: ReadPanel; actions: Actions; revision: number }) {
  const [page, setPage] = useState<number>();
  const [version, setVersion] = useState(0);
  const view = target.action === "conversation" && page ? { ...target, page, focus: undefined } : target;
  const { data, error } = useResource<Profile | Discussion | CaseFile>(view, revision + version);
  if (!data) return <FetchState error={error} retry={() => setVersion(v => v + 1)} />;
  if ("turns" in data) return <ConversationDetail data={data} focus={target.action === "conversation" ? target.focus : undefined}
    open={actions.open} move={setPage} />;
  if ("item" in data) return <CaseDetail data={data} actions={actions} />;
  return <UserDetail data={data} actions={actions} />;
}

export function Drawer({ stack, name, back, close, revision, ...actions }: Actions & {
  stack: Panel[]; name: string; back: () => void; close: () => void; revision: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const current = stack[stack.length - 1];
  const titles = { user: "用户详情", case: "事项详情", conversation: "对话记录", account: "管理员账号" };
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("header button")?.focus({ preventScroll: true });
  }, [stack.length]);

  return <dialog className={s.drawer} ref={ref} aria-labelledby="panel-title"
    onClick={event => { if (event.target === ref.current && !actions.busy) close(); }}
    onCancel={event => { event.preventDefault(); if (!actions.busy) back(); }}>
    <div className={s.sheet}>
      <header className={s.drawerBar}>
        {stack.length > 1 && <button className={s.icon} disabled={actions.busy} onClick={back} aria-label="返回上一级"><ArrowLeft /></button>}
        <h2 id="panel-title">{titles[current.action]}</h2>
        <button className={s.icon} disabled={actions.busy} onClick={close} aria-label="关闭详情"><X /></button>
      </header>
      {stack.map((target, index) => <div className={s.drawerBody} hidden={index !== stack.length - 1}
        key={index + JSON.stringify(target)}>
        {target.action === "account" ? <Account name={name} busy={actions.busy} setBusy={actions.setBusy} />
          : <ResourcePanel target={target} actions={actions} revision={revision} />}
      </div>)}
    </div>
  </dialog>;
}
