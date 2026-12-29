"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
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
import { Modal, ToastStack, type ToastItem } from "./Ui";
import { Backdrop, PageFade, PopIn, StaggerItem } from "./Motion";
import { NAV_LABELS } from "@/lib/config";
import { deviceTopic, QUEUE_TOPIC } from "@/lib/realtime-topics";
import { refreshInterval } from "@/lib/refresh-policy";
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
  const [gatesReady, setGatesReady] = useState(false);
  const [nameDismissed, setNameDismissed] = useState(false);
  const [initialName, setInitialName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [chatSession, setChatSession] = useState({ key: 0, fresh: true });
  const [projectTarget, setProjectTarget] = useState<string | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const stateRef = useRef<AppState | null>(null);
  const viewRef = useRef<ViewName>("ask");
  const lastJobRef = useRef<string | null>(null);
  const initialLoadedRef = useRef(false);
  const refreshFlightRef = useRef(false);
  const refreshPendingRef = useRef(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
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

  const refresh = useCallback(async (): Promise<void> => {
    if (refreshFlightRef.current) {
      refreshPendingRef.current = true;
      return;
    }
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
      if (refreshPendingRef.current) {
        refreshPendingRef.current = false;
        window.setTimeout(() => {
          if (!document.hidden) void refresh();
        }, 250);
      }
    }
  }, [applyState]);

  useEffect(() => {
    const firstLoad = window.setTimeout(() => void refresh(), 0);
    const visibilityChanged = () => {
      const visible = !document.hidden;
      setPageVisible(visible);
      if (visible) void refresh();
    };
    setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      window.clearTimeout(firstLoad);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [refresh]);

  const deviceId = state?.device.id;
  const workerOnline = Boolean(state?.worker.online);
  const workerAvailable = workerOnline && !state?.worker.current_question;
  const waitingForAnswer = Boolean(state?.questions.some(
    (question) => question.status === "queued" || question.status === "assigned",
  ));

  useEffect(() => {
    if (!deviceId || !pageVisible) {
      setRealtimeConnected(false);
      return;
    }
    let cleanup: (() => void) | undefined;
    try {
      const client = getBrowserSupabase();
      let active = true;
      let timer: number | undefined;
      const scheduleRefresh = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (active && !document.hidden) void refresh();
        }, 250);
      };
      const channel = client
        .channel(deviceTopic(deviceId))
        .on("broadcast", { event: "refresh" }, scheduleRefresh)
        .subscribe((status) => {
          if (!active) return;
          setRealtimeConnected(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") scheduleRefresh();
        });
      cleanup = () => {
        active = false;
        window.clearTimeout(timer);
        void client.removeChannel(channel);
      };
    } catch {
      setRealtimeConnected(false);
      cleanup = undefined;
    }
    return cleanup;
  }, [deviceId, pageVisible, refresh]);

  useEffect(() => {
    if (!workerAvailable || !pageVisible) return;
    try {
      const client = getBrowserSupabase();
      let timer: number | undefined;
      const channel = client.channel(QUEUE_TOPIC)
        .on("broadcast", { event: "refresh" }, () => {
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            if (!document.hidden) void refresh();
          }, 400 + Math.random() * 600);
        }).subscribe();
      return () => {
        window.clearTimeout(timer);
        void client.removeChannel(channel);
      };
    } catch {
      // The fallback timer also handles a missing Realtime connection.
    }
  }, [workerAvailable, pageVisible, refresh]);

  useEffect(() => {
    if (!pageVisible) return;
    const delay = refreshInterval({
      visible: pageVisible, loaded: Boolean(deviceId), waiting: waitingForAnswer,
      workerOnline, connected: realtimeConnected,
    });
    if (!delay) return;
    const timer = window.setInterval(() => void refresh(), delay);
    return () => window.clearInterval(timer);
  }, [deviceId, pageVisible, waitingForAnswer, workerOnline, realtimeConnected, refresh]);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (isView(hash) && hash !== "ans") {
        viewRef.current = hash;
        setView(hash);
      } else if (hash === "ai-start") {
        viewRef.current = "ans";
        setView("ans");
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
      setNameDismissed(window.sessionStorage.getItem("csm_name_later") === "1");
      setGatesReady(true);
    }, 0);
    window.addEventListener("hashchange", syncHash);
    return () => {
      window.clearTimeout(syncGate);
      window.removeEventListener("hashchange", syncHash);
    };
  }, []);

  const revealEligible = Boolean(state && !state.device.revealed &&
    state.device.credits === 0 && (state.device.stats_answered > 0 ||
      state.questions.some((question) => question.answer)));

  useEffect(() => {
    if (!revealEligible || window.localStorage.getItem("csm_reveal_seen") === "1") return;
    const timer = window.setTimeout(() => {
      if (window.localStorage.getItem("csm_reveal_seen") === "1") return;
      window.localStorage.setItem("csm_reveal_seen", "1");
      setRevealOpen(true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [revealEligible]);

  useEffect(() => {
    if (!taskOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(".task-window")?.focus();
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

  const saveInitialName = async () => {
    const name = initialName.trim();
    if (name.length < 2 || savingName) return;
    setSavingName(true);
    try {
      await act("set_name", { name });
      await refresh();
      notify("名字已设置");
    } catch {
      notify("名字未能保存，请稍后重试", "error");
    } finally {
      setSavingName(false);
    }
  };

  const dismissName = () => {
    window.sessionStorage.setItem("csm_name_later", "1");
    setNameDismissed(true);
  };

  if (!state) {
    return (
      <div className="loading-screen" data-theme="dark">
        <div className="loading-lockup" role="status" aria-live="polite">
          <div className="loading-wordmark">碳基小模型</div>
          {fatal ? (
            <>
              <strong className="loading-error-title">暂时连不上模型池</strong>
              <span className="loading-error-detail">{fatal}</span>
              <button className="pill-btn small" onClick={() => void refresh()}>
                重新连接
              </button>
            </>
          ) : (
            <>
              <div className="loading-track" aria-hidden="true"><i /></div>
              <span className="loading-caption">正在连接模型池</span>
            </>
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
        <AnimatePresence mode="wait" initial={false}>
        <PageFade key={view}>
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
        </PageFade>
        </AnimatePresence>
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
                <StaggerItem key={room.id} step={0.03}>
                <button
                  className={cn("sidebar-room", view === "ask" && (selectedRoom ?? state.room_id) === room.id && !chatSession.fresh && "active")}
                  onClick={() => openRoom(room.id)}
                  title={room.title}
                >
                  <span>{room.title}</span>
                </button>
                </StaggerItem>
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

      <AnimatePresence>
      {taskOpen && currentJob && (
        <Backdrop
          className="task-window-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setTaskOpen(false);
          }}
        >
          <PopIn
            className="task-window"
            role="dialog"
            aria-modal="true"
            aria-label="碳基模型回答窗口"
            tabIndex={-1}
          >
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
          </PopIn>
        </Backdrop>
      )}
      </AnimatePresence>

      <Modal open={gate === "age"} onClose={() => undefined} dismissible={false} className="gate-modal">
        <div className="reveal-kicker">碳基小模型</div>
        <h2 className="gate-title">欢迎来到碳基小模型</h2>
        <p>这里的回答来自真人。开始之前，请确认你的年龄并阅读使用条款。</p>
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
        open={gatesReady && gate === null && !state.device.display_name && !nameDismissed}
        onClose={dismissName}
        className="name-onboarding"
      >
        <div className="reveal-kicker">碳基小模型</div>
        <h2>给自己取个名字</h2>
        <p>这个名字会显示在你的回答中。首次取名免费。</p>
        <form onSubmit={(event) => { event.preventDefault(); void saveInitialName(); }}>
          <input
            id="initial-model-name"
            aria-label="昵称"
            value={initialName}
            onChange={(event) => setInitialName(event.target.value)}
            placeholder="例如：阿碳"
            minLength={2}
            maxLength={12}
            autoFocus
            required
          />
          <div className="name-onboarding-actions">
            <button type="button" className="ghost-btn" onClick={dismissName}>稍后再说</button>
            <button type="submit" className="pill-btn" disabled={savingName || initialName.trim().length < 2}>
              {savingName ? "保存中…" : "保存名字"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={revealOpen}
        onClose={() => {
          setRevealOpen(false);
          window.localStorage.setItem("csm_reveal_seen", "1");
        }}
        className="reveal-modal"
      >
        <div className="reveal-kicker">碳基小模型</div>
        <h2>这里的回答来自真人</h2>
        <p>
          你的算力余额已用完。你也可以加入值班，通过回答问题赚取算力。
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
