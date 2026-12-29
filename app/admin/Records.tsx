import { useState } from "react";
import { ChevronLeft, ChevronRight, Inbox, LoaderCircle, Search, X } from "lucide-react";
import {
  actionNames, caseLabels, count, date, outcomes, shortId, sourceLabels, targetLabels, username,
  type Audit, type Conversation, type Panel, type Records, type Screen, type Ticket, type User,
} from "./model";
import s from "./admin.module.css";

type Browse = Exclude<Screen, { action: "overview" }>;
type Open = (target: Panel) => void;
type Row = User | Conversation | Ticket | Audit;

const controls = {
  conversations: { hint: "搜索标题、对话内容、昵称或 ID", options: { all: "所有对话", ...sourceLabels } },
  users: { hint: "搜索用户昵称或 ID", options: { all: "所有用户", working: "正在上班", restricted: "仅限文字" } },
  cases: { hint: "搜索说明、提交人或编号", options: { all: "所有类型", ...caseLabels } },
  audit: { hint: "搜索管理员、处理意见或对象 ID", options: { all: "所有操作", account: "账号操作", review: "审核与限制", read: "查看详情" } },
};

export function Toolbar({ query, navigate }: { query: Browse; navigate: (next: Screen) => void }) {
  const [draft, setDraft] = useState(query.search);
  const info = controls[query.action];
  return <div className={s.toolbar}>
    <form className={s.search} role="search" onSubmit={(event) => {
      event.preventDefault();
      navigate({ ...query, search: draft.trim(), page: 1 });
    }}>
      <input value={draft} maxLength={100} placeholder={info.hint} aria-label={info.hint}
        onChange={e => setDraft(e.target.value)} />
      {(draft || query.search) && <button className={s.icon} type="button" aria-label="清除搜索" onClick={() => {
        setDraft(""); navigate({ ...query, search: "", page: 1 });
      }}><X /></button>}
      <button className={s.icon} aria-label="搜索" type="submit"><Search /></button>
    </form>
    <select aria-label="筛选类型" value={query.filter}
      onChange={e => navigate({ ...query, filter: e.target.value, page: 1 })}>
      {Object.entries(info.options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
    {query.action === "cases" && <select aria-label="处理状态" value={query.status}
      onChange={e => navigate({ ...query, status: e.target.value, page: 1 })}>
      <option value="pending">待处理</option><option value="all">全部状态</option>
      <option value="accepted">已通过</option><option value="rejected">已驳回</option>
    </select>}
    {query.userId && <button className={s.secondary} onClick={() => navigate({ ...query, userId: undefined, page: 1 })}>
      用户 {shortId(query.userId)}<X />
    </button>}
  </div>;
}

export function Pagination({ page, total, size = 20, move }: {
  page: number; total: number; size?: number; move: (page: number) => void;
}) {
  const max = Math.max(Math.ceil(total / size), 1);
  return <div className={s.pageBar}>
    <span>共 {count(total)} {size === 20 ? "条" : "轮"}</span>
    {(max > 1 || page > 1) && <>
      <button className={s.icon} disabled={page === 1} aria-label="上一页"
        onClick={() => move(Math.min(page - 1, max))}><ChevronLeft /></button>
      {page} / {max}
      <button className={s.icon} disabled={page >= max} aria-label="下一页" onClick={() => move(page + 1)}><ChevronRight /></button>
    </>}
  </div>;
}

export function FetchState({ error, retry }: { error?: string; retry: () => void }) {
  return <div className={s.empty} role={error ? "alert" : "status"}>
    {error ? <><span>{error}</span><button className={s.secondary} onClick={retry}>重试</button></>
      : <><LoaderCircle className={s.spin} />正在读取…</>}
  </div>;
}

export function ConversationRows({ items, open }: { items: Conversation[]; open: Open }) {
  return <div className={s.list} data-table="conversations">
    <div className={s.columns}><span>对话</span><span>发起人</span><span>轮数</span><span>最后更新</span></div>
    {items.map(c => <button className={s.record} key={c.source + c.id}
      onClick={() => open({ action: "conversation", id: c.id, source: c.source })}>
      <span className={s.summary}><strong>{c.title || "新对话"}</strong>
        <small>{sourceLabels[c.source]}{c.project ? " · " + c.project : ""}</small></span>
      <span className={s.clip}>{username(c.owner)}</span>
      <span>{c.turn_count}<span className={s.mobile}> 轮</span></span>
      <time dateTime={c.last_at}>{date(c.last_at)}</time><ChevronRight />
    </button>)}
  </div>;
}

function UserRows({ items, open }: { items: User[]; open: Open }) {
  return <div className={s.list} data-table="users">
    <div className={s.columns}><span>昵称 / 用户 ID</span><span>状态</span><span>算力</span><span>回答</span><span>最近活跃</span></div>
    {items.map(u => <button className={s.record} key={u.id} onClick={() => open({ action: "user", id: u.id })}>
      <span className={s.summary}><strong>{username(u.name)}</strong><small>{shortId(u.id)}</small></span>
      <span className={s.state} data-tone={u.restricted ? "warm" : u.working ? "green" : ""}>
        {u.restricted ? "仅限文字" : u.working ? "上班中" : "正常"}</span>
      <span>{count(u.credits)}<span className={s.mobile}> 算力</span></span>
      <span><span className={s.mobile}>回答 </span>{count(u.answered)}</span>
      <time dateTime={u.last_seen}>{date(u.last_seen)}</time><ChevronRight />
    </button>)}
  </div>;
}

export function TicketState({ item }: { item: Ticket }) {
  return <span className={s.state} data-tone={item.status === "pending" ? "warm" : item.status === "accepted" ? "green" : ""}>
    {item.status === "pending" ? "待处理" : outcomes[item.kind][item.status === "accepted" ? 0 : 1]}
  </span>;
}

function TicketRows({ items, open }: { items: Ticket[]; open: Open }) {
  return <div className={s.list} data-table="cases">
    <div className={s.columns}><span>事项 / 说明</span><span>提交人</span><span>状态</span><span>提交时间</span></div>
    {items.map(item => <button key={item.kind + item.id} className={s.record}
      onClick={() => open({ action: "case", id: item.id, kind: item.kind })}>
      <span className={s.summary}><strong>{caseLabels[item.kind]}{item.target_type ? " · " + targetLabels[item.target_type] : ""}</strong>
        <small>{item.description}</small></span>
      <span className={s.clip}>{username(item.submitter)}</span>
      <TicketState item={item} />
      <time dateTime={item.created_at}>{date(item.created_at)}</time><ChevronRight />
    </button>)}
  </div>;
}

function AuditRows({ items, open }: { items: Audit[]; open: Open }) {
  const objects = { ...caseLabels, ...sourceLabels, user: "用户" };
  return <div className={s.list} data-table="audit">
    <div className={s.columns}><span>操作 / 意见</span><span>管理员</span><span>对象</span><span>操作时间</span></div>
    {items.map(entry => {
      const { subject, subject_id: id } = entry;
      const target: Panel | null = !subject || !id ? null : subject === "user" ? { action: "user", id }
        : subject === "room" || subject === "project" ? { action: "conversation", source: subject, id }
        : { action: "case", kind: subject, id };
      const info = <>
        <span className={s.summary}><strong>{actionNames[entry.action]}{subject && " · " + objects[subject]}</strong>
          {entry.note && <small title={entry.note}>{entry.note}</small>}</span>
        <span className={s.clip}>{entry.username}</span>
        <span>{id ? shortId(id) : "—"}</span>
        <time dateTime={entry.created_at}>{date(entry.created_at)}</time>
      </>;
      return target ? <button key={entry.id} className={s.record} onClick={() => open(target)}>{info}<ChevronRight /></button>
        : <div key={entry.id} className={s.record}>{info}</div>;
    })}
  </div>;
}

export function Results({ data, query, open, navigate }: {
  data: Records<Row>; query: Browse; open: Open; navigate: (screen: Screen) => void;
}) {
  const reset = query.page > 1 || query.search || query.userId || query.filter !== "all" || (query.status && query.status !== "all");
  return <>
    {!data.items.length ? <div className={s.empty}><Inbox />
      <span>{query.action === "cases" && query.status === "pending" && !query.search ? "当前没有待处理的事项" : "没有找到符合条件的记录"}</span>
      {reset && <button className={s.secondary} onClick={() => navigate({
        action: query.action, page: 1, search: "", filter: "all", ...(query.action === "cases" ? { status: "all" } : {}),
      })}>查看全部</button>}
    </div> : <>
      {query.action === "conversations" && <ConversationRows items={data.items as Conversation[]} open={open} />}
      {query.action === "users" && <UserRows items={data.items as User[]} open={open} />}
      {query.action === "cases" && <TicketRows items={data.items as Ticket[]} open={open} />}
      {query.action === "audit" && <AuditRows items={data.items as Audit[]} open={open} />}
    </>}
    <Pagination total={data.total} page={query.page} move={page => navigate({ ...query, page })} />
  </>;
}
