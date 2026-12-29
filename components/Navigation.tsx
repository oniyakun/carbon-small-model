import { useMemo } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  ChevronDown, CircleHelp, Coffee, Inbox, MessagesSquare, MessageSquareText,
  PanelLeftClose, Search, Settings, SquarePen, Trophy, X,
} from "lucide-react";
import { EVOLUTION_TITLES, NAV_LABELS, PRODUCT_NAME } from "@/lib/config";
import type { AppState, ViewName } from "@/lib/types";
import { cn, formatNumber } from "@/lib/utils";
import { Choice, Selection } from "./Motion";

export type Role = "ask" | "ans";

const menu = {
  ask: [
    { view: "ask", label: "新对话", icon: SquarePen },
  ],
  ans: [
    { view: "ans", label: NAV_LABELS.ans, icon: Coffee },
    { view: "history", label: NAV_LABELS.history, icon: MessageSquareText },
    { view: "commissions", label: "收到的委托", icon: Inbox },
    { view: "ranking", label: "答题榜", icon: Trophy },
  ],
} as const;

interface RoleProps {
  role: Role;
  go: (view: ViewName) => void;
}

function LiveCounts({ workers, askers }: AppState["online"]) {
  const reduce = useReducedMotion();
  return (
    <dl className="live-counts" aria-label="实时人数">
      {([
        ["在线碳基小模型", workers, "workers"],
        ["等待回答的人类", askers, "askers"],
      ] as const).map(([label, count, kind]) => (
        <div className={cn("live-count", kind, count > 0 && "occupied")} key={kind}>
          <dt><i aria-hidden />{label}</dt>
          <dd>
            <motion.span key={count} initial={reduce ? false : { opacity: .4, y: 3 }}
              animate={{ opacity: 1, y: 0 }}>{formatNumber(count)}</motion.span>
            位
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function RoleSwitch({ role, go, compact = false }: RoleProps & { compact?: boolean }) {
  const group = compact ? "header-role" : "drawer-role";
  return (
    <div className={cn("role-switch", compact && "compact")} role="group" aria-label="切换角色">
      <Choice group={group} aria-pressed={role === "ask"} onClick={() => go("ask")}>
        <MessagesSquare size={16} aria-hidden />我来问
      </Choice>
      <Choice group={group} aria-pressed={role === "ans"} onClick={() => go("ans")}>
        <Coffee size={16} aria-hidden />我来答
      </Choice>
    </div>
  );
}

export function Navigation({ role, go, view, state, roomId, openChat, openProjects, mobile, close, onAccount, onAnswer, older }: RoleProps & {
  view: ViewName;
  state: AppState;
  roomId: string | null;
  openChat: (id: string | null) => void;
  openProjects: (id: string) => void;
  mobile: boolean;
  close: () => void;
  onAccount: () => void;
  onAnswer: (questionId: string, notificationId: string) => void;
  older?: { busy: boolean; load: () => void };
}) {
  const reduce = useReducedMotion();
  const rooms = useMemo(() => {
    const map = new Map<string, { id: string; title: string; updated: number; unread?: { question: string; notice: string } }>();
    const unread = new Map<string, string>();
    for (const entry of state.notifications) {
      const question = entry.data?.questionId;
      if (entry.kind === "answer" && !entry.read_at && typeof question === "string") unread.set(question, entry.id);
    }
    for (const q of [...state.questions].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
      const room = map.get(q.room_id);
      const time = Date.parse(q.answered_at || q.answer?.created_at || q.created_at);
      const notice = unread.get(q.id);
      map.set(q.room_id, {
        id: q.room_id, title: room?.title ?? q.text, updated: Math.max(room?.updated ?? 0, time),
        unread: notice ? { question: q.id, notice } : room?.unread,
      });
    }
    return [...map.values()].sort((a, b) => b.updated - a.updated);
  }, [state.questions, state.notifications]);
  const olderChats = state.projects.filter(p => p.role === "owner");
  const jobs = state.projects.filter((p) => p.role === "worker" && p.pending_count && p.status === "active");
  const tasks = jobs.reduce((total, p) => total + p.pending_count, 0);
  const updates = state.notifications.filter((item) => item.kind === "follow_up" && !item.read_at).length;

  return (
    <aside className="drawer" aria-label="主导航">
      <div className="drawer-brand">
        <button className="drawer-wordmark" onClick={() => go("ask")}>{PRODUCT_NAME}</button>
        <button className="icon-btn" aria-label="搜索" title="搜索（Ctrl K）" onClick={() => go("search")}>
          <Search size={18} />
        </button>
        <button className="icon-btn" onClick={close} aria-label="收起侧栏" title="收起侧栏">
          {mobile ? <X size={19} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      <RoleSwitch role={role} go={go} />
      <motion.div key={role} layoutScroll className="drawer-scroll" initial={reduce ? false : { opacity: .55, x: role === "ask" ? -5 : 5 }}
        animate={{ opacity: 1, x: 0 }}>
        <nav aria-label={role === "ask" ? "提问" : "回答"}>
          {menu[role].map(({ view: target, icon: Icon, label }) => {
            const active = target === view && (target !== "ask" || !roomId);
            return (
              <button key={target} className={cn("drawer-item", active && "active")}
                aria-current={active ? "page" : undefined}
                onClick={() => target === "ask" ? openChat(null) : go(target)}>
                {active && <Selection group={"sidebar-" + role} />}
                <Icon size={18} />
                {label}
                {target === "ans" && state.worker.online && <span className="nav-online">上班中</span>}
                {target === "history" && updates > 0 && (
                  <span className="nav-count" aria-label={`${updates} 条新后续`}>有后续 · {updates}</span>
                )}
                {target === "commissions" && tasks > 0 && <span className="nav-count">{tasks}</span>}
              </button>
            );
          })}
        </nav>
        {role === "ask" ? (
          <details className="recent-list" open>
            <summary>最近对话 <ChevronDown size={14} /></summary>
            {rooms.length === 0 && !olderChats.length && <p className="sidebar-empty">聊过的话题会留在这里</p>}
            {rooms.map((room) => {
              const current = view === "ask" && roomId === room.id;
              return (
                <button key={room.id} className={cn("drawer-item sidebar-room", current && "active")}
                  aria-current={current ? "page" : undefined}
                  onClick={() => room.unread ? onAnswer(room.unread.question, room.unread.notice) : openChat(room.id)} title={room.title}>
                  {current && <Selection group="sidebar-ask" />}
                  <span className="truncate">{room.title}</span>
                  {room.unread && <span className="room-unread-dot" role="img" aria-label="有新回复" />}
                </button>
              );
            })}
            {olderChats.map(chat => (
              <button type="button" className="drawer-item sidebar-room" key={chat.id}
                title={chat.title} onClick={() => openProjects(chat.id)}>
                <span className="truncate">{chat.title}</span>
                {chat.unread > 0 && <span className="room-unread-dot" role="img" aria-label="有新回复" />}
              </button>
            ))}
            {older && <button type="button" className="drawer-item older-rooms" disabled={older.busy} onClick={older.load}>
              {older.busy ? "正在读取…" : "加载更早的对话"}
            </button>}
          </details>
        ) : jobs.length > 0 && (
          <details className="recent-list" open>
            <summary>等我回复 <ChevronDown size={14} /></summary>
            {jobs.map((project) => (
              <button className="drawer-item sidebar-room" key={project.id}
                onClick={() => openProjects(project.id)} title={project.title}>
                <span className="truncate">{project.title}</span>
                <span className="nav-count">{project.pending_count}</span>
              </button>
            ))}
          </details>
        )}
      </motion.div>
      <LiveCounts {...state.online} />
      <footer className="drawer-footer">
        {!state.device.account && <button type="button" className="drawer-signin" onClick={onAccount}>登录 / 注册</button>}
        <button className={cn("drawer-user", view === "settings" && "active")} onClick={() => go("settings")} aria-label="设置" title="设置">
          <span className="drawer-identity">
            <span className="truncate">{state.device.display_name || "匿名用户"}</span>
            <small>碳基小模型 · {EVOLUTION_TITLES[state.device.model_color]}</small>
          </span>
          <Settings size={18} />
        </button>
        <div className="drawer-resources">
          <button type="button" onClick={() => go("help")}><CircleHelp size={14} />使用帮助</button>
          <Link href="/terms">条款与隐私</Link>
        </div>
      </footer>
    </aside>
  );
}
