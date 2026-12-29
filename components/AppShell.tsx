"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Bot,
  ChevronRight,
  Coins,
  FolderKanban,
  History,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Search,
  Settings,
  Trophy,
  X,
} from "lucide-react";
import { ChatView } from "./ChatView";
import { WorkerView } from "./WorkerView";
import {
  HistoryView,
  NotificationsView,
  ProjectsView,
  RankingView,
  SearchView,
  SettingsView,
  TokenView,
} from "./SecondaryViews";
import { BrandMark, LoadingDots, Modal, ToastStack, type ToastItem } from "./Ui";
import { NAV_LABELS } from "@/lib/config";
import { REALTIME_TOPIC } from "@/lib/realtime";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import type { AppState, ViewName } from "@/lib/types";
import { cn } from "@/lib/utils";
import "./shell.css";

type Act = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<unknown>;
type Notify = (message: string, type?: "ok" | "error") => void;
type Gate = "age" | "rules" | null;

function playJobChime() {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(880, context.currentTime + 0.12);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.11, context.currentTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.24);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.25);
    window.setTimeout(() => void context.close(), 400);
  } catch {
    // Browser autoplay policy may block the cue until the next user gesture.
  }
}

const NAV_ITEMS: Array<{
  view: ViewName;
  icon: typeof History;
  label: string;
}> = [
  { view: "history", icon: History, label: NAV_LABELS.history },
  { view: "projects", icon: FolderKanban, label: NAV_LABELS.projects },
  { view: "ranking", icon: Trophy, label: NAV_LABELS.ranking },
  { view: "notifications", icon: Bell, label: NAV_LABELS.notifications },
  { view: "search", icon: Search, label: NAV_LABELS.search },
  { view: "settings", icon: Settings, label: NAV_LABELS.settings },
  { view: "tokens", icon: Coins, label: NAV_LABELS.tokens },
];

function isView(value: string): value is ViewName {
  return [
    "ask",
    "ans",
    "history",
    "projects",
    "ranking",
    "notifications",
    "search",
    "settings",
    "tokens",
  ].includes(value);
}

export function AppShell() {
  const [state, setState] = useState<AppState | null>(null);
  const [view, setView] = useState<ViewName>("ask");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [gate, setGate] = useState<Gate>(null);
  const [ageChecked, setAgeChecked] = useState(false);
  const [rulesChecked, setRulesChecked] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [chatSession, setChatSession] = useState({ key: 0, fresh: false });
  const [projectTarget, setProjectTarget] = useState<string | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const stateRef = useRef<AppState | null>(null);
  const viewRef = useRef<ViewName>("ask");
  const lastJobRef = useRef<string | null>(null);
  const initialLoadedRef = useRef(false);
  const refreshFlightRef = useRef(false);
  const toastIdRef = useRef(0);

  const notify = useCallback<Notify>((message, type = "ok") => {
    const id = ++toastIdRef.current;
    setToasts((current) => [...current.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const applyState = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
    setFatal(null);

    const currentJob = next.worker.current_question;
    const currentJobId = currentJob?.id ?? null;
    if (currentJobId !== lastJobRef.current) {
      setTaskOpen(Boolean(currentJobId));
    }
    if (
      initialLoadedRef.current &&
      currentJobId &&
      currentJobId !== lastJobRef.current
    ) {
      setDrawerOpen(false);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("碳基小模型来单了", {
          body: currentJob?.text.slice(0, 80) ?? "",
        });
      }
      if (window.localStorage.getItem("carbon-sound") !== "off") playJobChime();
      if (
        window.localStorage.getItem("carbon-vibration") !== "off" &&
        "vibrate" in navigator
      ) {
        navigator.vibrate([120, 70, 120]);
      }
    }
    lastJobRef.current = currentJobId;
    initialLoadedRef.current = true;
  }, []);

  const refresh = useCallback(async () => {
    if (refreshFlightRef.current) return;
    refreshFlightRef.current = true;
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      const data = (await response.json()) as AppState | { error?: string };
      if (!response.ok || "error" in data) {
        throw new Error(("error" in data && data.error) || "读取状态失败");
      }
      applyState(data as AppState);
    } catch (error) {
      if (!stateRef.current) {
        setFatal(error instanceof Error ? error.message : "读取状态失败");
      }
    } finally {
      refreshFlightRef.current = false;
    }
  }, [applyState]);

  useEffect(() => {
    const firstLoad = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), 1800);
    return () => {
      window.clearTimeout(firstLoad);
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    try {
      const client = getBrowserSupabase();
      const channel = client
        .channel(REALTIME_TOPIC)
        .on("broadcast", { event: "refresh" }, () => void refresh())
        .subscribe();
      cleanup = () => {
        void client.removeChannel(channel);
      };
    } catch {
      cleanup = undefined;
    }
    return cleanup;
  }, [refresh]);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (isView(hash) && hash !== "ans") {
        viewRef.current = hash;
        setView(hash);
        setChatSession((current) =>
          current.fresh ? { ...current, fresh: false } : current,
        );
      } else if (hash === "ai-start") {
        viewRef.current = "ans";
        setView("ans");
        setChatSession((current) =>
          current.fresh ? { ...current, fresh: false } : current,
        );
      }
    };
    const syncGate = window.setTimeout(() => {
      syncHash();
      const ageOk = window.localStorage.getItem("csm_age13") === "1";
      const rulesOk = window.localStorage.getItem("csm_rules_ok") === "1";
      document.documentElement.dataset.theme = "dark";
      document.documentElement.style.colorScheme = "dark";
      window.localStorage.removeItem("csm_theme");
      if (!ageOk) setGate("age");
      else if (!rulesOk) setGate("rules");
    }, 0);
    window.addEventListener("hashchange", syncHash);
    return () => {
      window.clearTimeout(syncGate);
      window.removeEventListener("hashchange", syncHash);
    };
  }, []);

  useEffect(() => {
    if (!state?.device.revealed && state?.device.credits === 0) {
      const answered = state.questions.some((question) => question.answer);
      const worked = state.device.stats_answered > 0;
      const seen = window.localStorage.getItem("csm_reveal_seen") === "1";
      if ((answered || worked) && !seen) {
        const timer = window.setTimeout(() => setRevealOpen(true), 2000);
        return () => window.clearTimeout(timer);
      }
    }
  }, [state]);

  useEffect(() => {
    if (!taskOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(".task-window-header button")?.focus();
    });
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target as Element | null)?.closest(".modal-backdrop")) {
        setTaskOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKey);
      previous?.focus();
    };
  }, [taskOpen]);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    const register = () => {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    };
    if (document.readyState === "complete") register();
    else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);

  const act = useCallback<Act>(
    async (action, payload = {}) => {
      try {
        const response = await fetch("/api/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, payload }),
        });
        const data = (await response.json()) as {
          ok?: boolean;
          data?: unknown;
          error?: string;
        };
        if (!response.ok || !data.ok) {
          const error = new Error(data.error || "操作失败，请稍后再试");
          notify(error.message, "error");
          throw error;
        }
        await refresh();
        return data.data;
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("操作失败")) {
          if (!(error instanceof TypeError)) {
            notify(error instanceof Error ? error.message : "网络连接失败", "error");
          } else {
            notify("网络连接失败，请检查网络", "error");
          }
        }
        throw error;
      }
    },
    [notify, refresh],
  );

  const go = useCallback((next: ViewName) => {
    setChatSession((current) =>
      current.fresh ? { ...current, fresh: false } : current,
    );
    viewRef.current = next;
    setView(next);
    setDrawerOpen(false);
    window.history.replaceState(null, "", next === "ask" ? window.location.pathname : `#${next}`);
  }, []);

  const startNewChat = useCallback(() => {
    setSelectedRoom(null);
    setChatSession((current) => ({
      key: current.key + 1,
      fresh: true,
    }));
    viewRef.current = "ask";
    setView("ask");
    setDrawerOpen(false);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const openRoom = useCallback((roomId: string) => {
    setSelectedRoom(roomId);
    setChatSession((current) => ({ key: current.key + 1, fresh: false }));
    viewRef.current = "ask";
    setView("ask");
    setDrawerOpen(false);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const openProjects = useCallback(
    (id?: string) => {
      setProjectTarget(id ?? null);
      go("projects");
    },
    [go],
  );

  const beginAge = () => {
    if (!ageChecked) return;
    window.localStorage.setItem("csm_age13", "1");
    setGate("rules");
  };

  const beginRules = () => {
    if (!rulesChecked) return;
    window.localStorage.setItem("csm_rules_ok", "1");
    setGate(null);
  };

  if (!state) {
    return (
      <div className="loading-screen" data-theme="dark">
        <div className="loading-lockup">
          <BrandMark size="xl" />
          {fatal ? (
            <>
              <strong>暂时连不上模型池</strong>
              <span>{fatal}</span>
              <button className="pill-btn small" onClick={() => void refresh()}>
                重新连接
              </button>
            </>
          ) : (
            <span>正在唤醒碳基小模型 <LoadingDots /></span>
          )}
        </div>
      </div>
    );
  }

  const unread = state.notifications.filter((item) => !item.read_at).length;
  const deviceName = state.device.display_name || "匿名碳基用户";
  const currentJob = state.worker.current_question;
  const rooms = Array.from(
    [...state.questions]
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .reduce((map, question) => {
        const existing = map.get(question.room_id);
        map.set(question.room_id, {
          id: question.room_id,
          title: existing?.title ?? question.text,
          updated: question.created_at,
        });
        return map;
      }, new Map<string, { id: string; title: string; updated: string }>())
      .values(),
  ).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const week = new Date(today);
  week.setDate(week.getDate() - 7);
  const roomGroups = [
    { label: "今天", rooms: rooms.filter((room) => Date.parse(room.updated) >= today.getTime()) },
    { label: "过去 7 天", rooms: rooms.filter((room) => Date.parse(room.updated) < today.getTime() && Date.parse(room.updated) >= week.getTime()) },
    { label: "更早", rooms: rooms.filter((room) => Date.parse(room.updated) < week.getTime()) },
  ];
  const headerTitle =
    view === "ask"
      ? "碳基小模型"
      : view === "ans"
        ? NAV_LABELS.ans
        : NAV_LABELS[view];

  return (
    <div className={cn("app-shell", sidebarCollapsed && "sidebar-collapsed")} data-theme="dark">
      <header className={cn("app-header", view === "ask" && "is-chat-header", view !== "ask" && "scrolled")}>
        <button
          className="icon-btn menu-trigger"
          onClick={() => window.matchMedia("(min-width: 900px)").matches
            ? setSidebarCollapsed(false) : setDrawerOpen(true)}
          aria-label="打开导航菜单"
          aria-expanded={drawerOpen}
        >
          <span className="menu-mobile-icon"><Menu size={21} /></span>
          <span className="menu-desktop-icon"><PanelLeftOpen size={20} /></span>
        </button>
        <button className="brand-btn" onClick={() => go("ask")} title="返回对话">
          <span>{headerTitle}</span>
        </button>
        <span className="header-spacer" />
        {state.worker.online && (
          <button
            className="worker-status-pill"
            onClick={() => currentJob ? setTaskOpen(true) : go("ans")}
            title="查看值班工作台"
          >
            <i />
            {currentJob ? "正在生成" : "值班中"}
          </button>
        )}
        <button
          className="credit-pill"
          onClick={() => go("tokens")}
          aria-label={`算力余额 ${state.device.credits}，查看算力中心`}
        >
          <Coins size={15} />
          {state.device.credits}
        </button>
      </header>

      <main className="app-main">
        {view === "ask" && (
          <ChatView
            key={chatSession.key}
            startFreshRoom={chatSession.fresh}
            selectedRoom={selectedRoom}
            onRoomStarted={() => setChatSession((current) => ({ ...current, fresh: false }))}
            state={state}
            act={act}
            refresh={refresh}
            onGoWorker={() => go("ans")}
            onOpenTokens={() => go("tokens")}
            onOpenProjects={openProjects}
            notify={notify}
          />
        )}
        {view === "ans" && (
          <WorkerView
            state={state}
            act={act}
            refresh={refresh}
            notify={notify}
            onOpenTokens={() => go("tokens")}
          />
        )}
        {(view === "history" ||
          view === "projects" ||
          view === "ranking" ||
          view === "notifications" ||
          view === "search" ||
          view === "settings" ||
          view === "tokens") && (
          <div className="view-scroll">
            {view === "history" && (
              <HistoryView state={state} onOpenAsk={() => go("ask")} />
            )}
            {view === "projects" && (
              <ProjectsView
                state={state}
                act={act}
                refresh={refresh}
                notify={notify}
                initialId={projectTarget}
                onConsumed={() => setProjectTarget(null)}
              />
            )}
            {view === "ranking" && <RankingView state={state} act={act} />}
            {view === "notifications" && (
              <NotificationsView state={state} act={act} notify={notify} />
            )}
            {view === "search" && (
              <SearchView
                state={state}
                onNavigate={(targetView, options) => {
                  if (targetView === "projects" && options?.projectId) {
                    openProjects(options.projectId);
                  } else {
                    go(targetView);
                  }
                }}
              />
            )}
            {view === "settings" && (
              <SettingsView
                state={state}
                act={act}
                notify={notify}
              />
            )}
            {view === "tokens" && (
              <TokenView state={state} act={act} notify={notify} />
            )}
          </div>
        )}
      </main>

      <div
        className={cn("drawer-backdrop", drawerOpen && "open")}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside className={cn("drawer", drawerOpen && "open")} aria-label="主导航">
        <div className="drawer-top">
          <div className="drawer-brand">
            <span className="drawer-wordmark">碳基小模型</span>
            <button className="sidebar-collapse-btn" onClick={() => {
              if (window.matchMedia("(min-width: 900px)").matches) setSidebarCollapsed(true);
              else setDrawerOpen(false);
            }} aria-label="收起侧栏">
              <PanelLeftClose size={18} />
            </button>
          </div>
          <button
            className="new-chat-btn"
            onClick={startNewChat}
          >
            <Pencil size={18} />
            <span>新对话</span>
          </button>
        </div>

        <div className="drawer-scroll">
          {NAV_ITEMS.filter((item) => item.view === "search" || item.view === "projects").map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.view} className={cn("drawer-item", view === item.view && "active")} onClick={() => go(item.view)}>
                <Icon size={18} />
                <span className="drawer-item-title">{item.label}</span>
              </button>
            );
          })}
          <button
            className={cn("drawer-role", view === "ans" && "active")}
            onClick={() => go("ans")}
          >
            <Bot size={19} />
            <span>
              {NAV_LABELS.ans}
              {currentJob && <small>有新任务正在等你</small>}
            </span>
          </button>

          <details className="sidebar-more">
            <summary><span className="sidebar-more-icon">···</span> 更多工具 <ChevronRight size={14} /></summary>
            {NAV_ITEMS.filter((item) => !["search", "projects", "settings"].includes(item.view)).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.view}
                className={cn("drawer-item", view === item.view && "active")}
                onClick={() => go(item.view)}
              >
                <Icon size={18} />
                <span className="drawer-item-title">{item.label}</span>
                {item.view === "notifications" && unread > 0 && (
                  <span className="notification-count">{Math.min(unread, 99)}</span>
                )}
              </button>
            );
            })}
          </details>

          <div className="drawer-section-label recent-label">最近对话</div>
          {rooms.length === 0 && <div className="sidebar-empty">暂无对话</div>}
          {roomGroups.map((group) => group.rooms.length > 0 && (
            <div className="sidebar-room-group" key={group.label}>
              <div className="sidebar-date-label">{group.label}</div>
              {group.rooms.map((room) => (
                <button
                  key={room.id}
                  className={cn("sidebar-room", view === "ask" && (selectedRoom ?? state.room_id) === room.id && !chatSession.fresh && "active")}
                  onClick={() => openRoom(room.id)}
                  title={room.title}
                >
                  <span>{room.title}</span>
                </button>
              ))}
            </div>
          ))}

        </div>
        <div className="drawer-user">
          <div>
            <strong>{deviceName}</strong>
            <span>
              {state.device.display_name ? "今日碳基模型" : "匿名体验中"}
            </span>
          </div>
          <button className="icon-btn sidebar-settings" onClick={() => go("settings")} aria-label="设置">
            <Settings size={19} />
          </button>
        </div>
        <div className="drawer-foot">
          <Link href="/terms" className="small-text muted">
            使用条款与隐私
          </Link>
          <span className="small-text faint">v1.0</span>
        </div>
      </aside>

      {taskOpen && currentJob && (
        <div className="task-window-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setTaskOpen(false);
        }}>
          <section className="task-window" role="dialog" aria-modal="true" aria-label="碳基模型回答窗口">
            <header className="task-window-header">
              <div>
                <strong>碳基模型值班</strong>
                <span>请在倒计时结束前回答这个问题</span>
              </div>
              <button className="icon-btn" onClick={() => setTaskOpen(false)} aria-label="关闭回答窗口">
                <X size={20} />
              </button>
            </header>
            <WorkerView
              key={currentJob.id}
              state={state}
              act={act}
              refresh={refresh}
              notify={notify}
              onOpenTokens={() => { setTaskOpen(false); go("tokens"); }}
              taskOnly
            />
          </section>
        </div>
      )}

      <Modal open={gate === "age"} onClose={() => undefined} dismissible={false} className="gate-modal">
        <div className="gate-art">
          <BrandMark size="xl" />
        </div>
        <div className="modal-eyebrow">欢迎来到</div>
        <h2 className="gate-title">碳基小模型</h2>
        <p>这里没有 GPU 集群，只有一群认真假装 AI 的真人。请先确认你的年龄，再开始这场碳基实验。</p>
        <label className="check-row">
          <input
            type="checkbox"
            checked={ageChecked}
            onChange={(event) => setAgeChecked(event.target.checked)}
          />
          <span>我已满 13 周岁，并同意<Link href="/terms">《使用条款与隐私政策》</Link></span>
        </label>
        <button className="pill-btn gate-submit" disabled={!ageChecked} onClick={beginAge}>
          开始探索
        </button>
      </Modal>

      <Modal open={gate === "rules"} onClose={() => undefined} dismissible={false} className="gate-modal">
        <div className="modal-eyebrow">值班前必读</div>
        <h2>当一回负责任的碳基模型</h2>
        <div className="rules-list">
          <p><strong>01</strong> 不泄露姓名、住址、学校、联系方式或社交账号，不约线下见面。</p>
          <p><strong>02</strong> 不骚扰、不歧视，不生成色情、暴力或违法内容。</p>
          <p><strong>03</strong> 不发送他人私密照片或作品，不照搬真实 AI，不重复使用模板回答。</p>
          <p><strong>04</strong> 记住这是一场角色扮演，别把站内回答包装成真实 AI 发言传播。</p>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={rulesChecked}
            onChange={(event) => setRulesChecked(event.target.checked)}
          />
          <span>我已阅读并愿意遵守行为规范</span>
        </label>
        <button className="pill-btn gate-submit" disabled={!rulesChecked} onClick={beginRules}>
          同意并开始
        </button>
      </Modal>

      <Modal
        open={revealOpen}
        onClose={() => {
          setRevealOpen(false);
          window.localStorage.setItem("csm_reveal_seen", "1");
        }}
        className="reveal-modal"
      >
        <div className="reveal-orbit">
          <BrandMark size="xl" />
        </div>
        <div className="modal-eyebrow">系统揭晓</div>
        <h2>被你发现了：这里都是真人。</h2>
        <p>
          刚才的回答没有经过硅基芯片，只经过了一位碳基小模型。算力余额见底后，你可以去值班，把回答赚回来。
        </p>
        <div className="modal-actions stretch">
          <button
            className="ghost-btn"
            onClick={() => {
              setRevealOpen(false);
              window.localStorage.setItem("csm_reveal_seen", "1");
            }}
          >
            知道了
          </button>
          <button
            className="pill-btn"
            onClick={() => {
              setRevealOpen(false);
              window.localStorage.setItem("csm_reveal_seen", "1");
              go("ans");
            }}
          >
            换我当模型
          </button>
        </div>
      </Modal>

      <ToastStack items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
