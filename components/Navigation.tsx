import { useMemo, useRef, type PointerEvent } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  ChevronDown, CircleHelp, Coffee, Inbox, MessagesSquare, MessageSquareText,
  PanelLeftClose, Search, Settings, SquarePen, Trophy, X,
} from "lucide-react";
import { EVOLUTION_TITLES, NAV_LABELS, PRODUCT_NAME } from "@/lib/config";
import type { AppState, ViewName } from "@/lib/types";
import { cn, formatNumber } from "@/lib/utils";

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
  const start = useRef<{ id: number; x: number; y: number } | null>(null);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function slide(event: PointerEvent<HTMLDivElement>) {
    const origin = start.current;
    if (origin?.id !== event.pointerId) return;
    if (!event.buttons) return finish(event);
    const track = event.currentTarget;
    const dx = event.clientX - origin.x;
    if (!track.hasAttribute("data-sliding")) {
      const dy = event.clientY - origin.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        start.current = null;
        return;
      }
      // Capture only a horizontal drag. A tap still belongs to its button.
      track.setPointerCapture(event.pointerId);
      track.setAttribute("data-sliding", "");
    }
    track.style.setProperty("--role-drag", `${dx}px`);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const origin = start.current;
    if (origin?.id !== event.pointerId) return;
    start.current = null;
    const track = event.currentTarget;
    if (!track.hasAttribute("data-sliding")) return;
    track.removeAttribute("data-sliding");
    track.style.removeProperty("--role-drag");
    if (event.type !== "pointerup") return;
    const dx = event.clientX - origin.x;
    if (Math.abs(dx) < track.clientWidth * .18) return;
    const next = dx > 0 ? "ans" : "ask";
    if (next !== role) go(next);
  }

  return (
    <div className={cn("role-switch", compact && "compact")} role="group" aria-label="切换角色"
      data-role={role} onPointerDown={begin} onPointerMove={slide}
      onPointerUp={finish} onPointerCancel={finish}
      onLostPointerCapture={event => { if (event.target === event.currentTarget) finish(event); }}>
      <button type="button" aria-pressed={role === "ask"} onClick={() => go("ask")}>
        <MessagesSquare size={16} aria-hidden />我来问
      </button>
      <button type="button" aria-pressed={role === "ans"} onClick={() => go("ans")}>
        <Coffee size={16} aria-hidden />我来答
      </button>
      <span className="role-indicator" aria-hidden="true" />
    </div>
  );
}

export function Navigation({ role, go, view, state, roomId, projectId, openChat, openProjects, mobile, close, onAccount, onAnswer, older }: RoleProps & {
  view: ViewName;
  state: AppState;
  roomId: string | null;
  projectId: string | null;
  openChat: (id: string | null) => void;
  openProjects: (id: string) => void;
  mobile: boolean;
  close: () => void;
  onAccount: () => void;
  onAnswer: (questionId: string, notificationId: string) => void;
  older?: { busy: boolean; load: () => void };
}) {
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
  const selectedJob = view === "commissions" && jobs.some(job => job.id === projectId) ? projectId : null;
  const tasks = jobs.reduce((total, p) => total + p.pending_count, 0);
  const updates = state.notifications.filter((item) => item.kind === "follow_up" && !item.read_at).length;

  return (
    <aside className="drawer" aria-label="主导航">
      <div className="drawer-brand">
        <button className="drawer-wordmark" onClick={() => go("ask")}>{PRODUCT_NAME}</button>
        <button className="icon-btn" aria-label="搜索" title="搜索（Ctrl K）" aria-current={view === "search" ? "page" : undefined} onClick={() => go("search")}>
          <Search size={18} />
        </button>
        <button className="icon-btn" onClick={close} aria-label="收起侧栏" title="收起侧栏">
          {mobile ? <X size={19} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      <RoleSwitch role={role} go={go} />
      <div key={role} className="drawer-scroll">
        <nav aria-label={role === "ask" ? "提问" : "回答"}>
          {menu[role].map(({ view: target, icon: Icon, label }) => {
            const active = target === view && (target !== "ask" || !roomId) && !selectedJob;
            return (
              <button key={target} className="drawer-item"
                aria-current={active ? "page" : undefined}
                onClick={() => target === "ask" ? openChat(null) : go(target)}>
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
            {rooms.map(room => (
              <button key={room.id} className="drawer-item sidebar-room"
                aria-current={view === "ask" && roomId === room.id ? "page" : undefined}
                onClick={() => room.unread ? onAnswer(room.unread.question, room.unread.notice) : openChat(room.id)} title={room.title}>
                <span className="truncate">{room.title}</span>
                {room.unread && <span className="room-unread-dot" role="img" aria-label="有新回复" />}
              </button>
            ))}
            {olderChats.map(chat => (
              <button type="button" className="drawer-item sidebar-room" key={chat.id}
                aria-current={view === "projects" && projectId === chat.id ? "page" : undefined}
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
                aria-current={selectedJob === project.id ? "page" : undefined}
                onClick={() => openProjects(project.id)} title={project.title}>
                <span className="truncate">{project.title}</span>
                <span className="nav-count">{project.pending_count}</span>
              </button>
            ))}
          </details>
        )}
      </div>
      <LiveCounts {...state.online} />
      <footer className="drawer-footer">
        {!state.device.account && <button type="button" className="drawer-signin" onClick={onAccount}>登录 / 注册</button>}
        <button className="drawer-user" aria-current={view === "settings" ? "page" : undefined} onClick={() => go("settings")} aria-label="设置" title="设置">
          <span className="drawer-identity">
            <span className="truncate">{state.device.display_name || "匿名用户"}</span>
            <small>碳基小模型 · {EVOLUTION_TITLES[state.device.model_color]}</small>
          </span>
          <Settings size={18} />
        </button>
        <div className="drawer-resources">
          <button type="button" aria-current={view === "help" ? "page" : undefined} onClick={() => go("help")}><CircleHelp size={14} />使用帮助</button>
          <Link href="/terms">条款与隐私</Link>
        </div>
      </footer>
    </aside>
  );
}
