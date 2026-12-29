"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft, Bell, ChevronDown, Folder, Headphones, Menu, MessageSquareText,
  Minimize2, PanelLeftClose, PanelLeftOpen, Search, Settings, SquarePen, Trophy, Zap,
} from "lucide-react";
import { ChatView } from "./ChatView";
import { WorkerView } from "./WorkerView";
import {
  NotificationsView,
  ProjectsView,
  RankingView,
  SearchView,
  SettingsView,
  TokenView,
} from "./SecondaryViews";
import { MyAnswersView } from "./MyAnswersView";
import { DialogSurface, Modal, ToastStack, type ToastItem } from "./Ui";
import { PageFade, PopIn, Selection } from "./Motion";
import { SPRING } from "@/lib/motion";
import { EVOLUTION_TITLES, NAV_LABELS, PRICES, PRODUCT_NAME } from "@/lib/config";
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

const NAV_ITEMS = [
  { view: "search", icon: Search, label: "搜索" },
  { view: "ans", icon: Headphones, label: NAV_LABELS.ans },
  { view: "history", icon: MessageSquareText, label: NAV_LABELS.history },
  { view: "projects", icon: Folder, label: NAV_LABELS.projects },
  { view: "ranking", icon: Trophy, label: NAV_LABELS.ranking },
] as const;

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
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [gate, setGate] = useState<Gate>(null);
  const [ageChecked, setAgeChecked] = useState(false);
  const [rulesChecked, setRulesChecked] = useState(false);
  const [gatesReady, setGatesReady] = useState(false);
  const [nameDismissed, setNameDismissed] = useState(false);
  const [initialName, setInitialName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [chatSession, setChatSession] = useState<{ key: number; roomId: string | null; questionId?: string }>({ key: 0, roomId: null });
  const [projectTarget, setProjectTarget] = useState<string | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const stateRef = useRef<AppState | null>(null);
  const lastJobRef = useRef<string | null>(null);
  const initialLoadedRef = useRef(false);
  const refreshFlightRef = useRef<Promise<void> | null>(null);
  const [notificationTarget, setNotificationTarget] = useState<string | null>(null);
  const refreshPendingRef = useRef<Promise<void> | null>(null);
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
    if (stateRef.current && stateRef.current.device.id !== next.device.id) {
      setChatSession((current) => ({ key: current.key + 1, roomId: null }));
      setInitialName("");
    }
    stateRef.current = next;
    setState(next);
    setFatal(null);

    const currentJob = next.worker.current_question;
    const currentJobId = currentJob?.id ?? null;
    const changed = currentJobId !== lastJobRef.current;
    const alert = initialLoadedRef.current && currentJobId && changed;
    lastJobRef.current = currentJobId;
    initialLoadedRef.current = true;
    if (changed) setTaskOpen(Boolean(currentJobId));
    if (alert) {
      setDrawerOpen(false);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          new Notification(PRODUCT_NAME, { body: "有人在等你的回答，点开值班窗口看看吧。" });
        } catch {
          // Some mobile browsers only allow service worker notifications.
        }
      }
      if (window.localStorage.getItem("carbon-sound") !== "off") playJobChime();
      if (
        window.localStorage.getItem("carbon-vibration") !== "off" &&
        "vibrate" in navigator
      ) {
        navigator.vibrate([120, 70, 120]);
      }
    }
  }, []);

  // Wait for one trailing read when a write finishes during an in-flight read.
  const refresh = useCallback((): Promise<void> => {
    async function readState() {
      try {
        const response = await fetch("/api/state", { cache: "no-store", signal: AbortSignal.timeout(20000) });
        const data = (await response.json()) as AppState | { error?: string };
        if (!response.ok || "error" in data) throw new Error("读取状态失败");
        applyState(data as AppState);
      } catch {
        if (!stateRef.current) setFatal("请检查网络连接后重试。");
      } finally {
        refreshFlightRef.current = null;
      }
    }
    if (refreshPendingRef.current) return refreshPendingRef.current;
    if (!refreshFlightRef.current) {
      refreshFlightRef.current = readState();
      return refreshFlightRef.current;
    }
    refreshPendingRef.current = refreshFlightRef.current.then(() => {
      refreshPendingRef.current = null;
      refreshFlightRef.current = readState();
      return refreshFlightRef.current;
    });
    return refreshPendingRef.current;
  }, [applyState]);

  useEffect(() => {
    const visibilityChanged = () => {
      const visible = !document.hidden;
      setPageVisible(visible);
      if (visible) void refresh();
      else setRealtimeConnected(false);
    };
    const firstLoad = window.setTimeout(visibilityChanged, 0);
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
    if (!deviceId || !pageVisible) return;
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
      // The fallback timer keeps the page current when subscriptions are unavailable.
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
    const timer = window.setInterval(() => {
      if (!refreshFlightRef.current && !document.hidden) void refresh();
    }, delay);
    return () => window.clearInterval(timer);
  }, [deviceId, pageVisible, waitingForAnswer, workerOnline, realtimeConnected, refresh]);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (isView(hash)) {
        setView(hash);
      } else if (!hash) {
        setView("ask");
      } else if (hash === "ai-start") {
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

  const needsName = Boolean(state && gatesReady && !gate && !state.device.display_name && !nameDismissed);
  const revealEligible = Boolean(gatesReady && !gate && !needsName && !taskOpen && state && !state.device.revealed &&
    state.device.credits === 0 && (state.device.stats_answered > 0 ||
      state.questions.some((question) => question.answer)));

  useEffect(() => {
    if (!revealEligible || window.localStorage.getItem("csm_reveal_seen") === "1") return;
    const timer = window.setTimeout(() => {
      if (window.localStorage.getItem("csm_reveal_seen") === "1") return;
      if (document.querySelector("dialog[open]")) return;
      window.localStorage.setItem("csm_reveal_seen", "1");
      setRevealOpen(true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [revealEligible]);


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
          throw new Error(data.error || "操作失败，请稍后再试");
        }
        if (!["ranking", "create_share"].includes(action)) await refresh();
        return data.data;
      } catch (error) {
        notify(error instanceof TypeError ? "网络连接失败，请检查网络" :
          error instanceof Error ? error.message : "操作失败，请稍后再试", "error");
        throw error;
      }
    },
    [notify, refresh],
  );

  const go = useCallback((next: ViewName) => {
    setView(next);
    setDrawerOpen(false);
    window.history.replaceState(null, "", next === "ask" ? window.location.pathname : `#${next}`);
  }, []);

  const openChat = useCallback((roomId: string | null, questionId?: string) => {
    setChatSession((current) => ({ key: current.key + 1, roomId, questionId }));
    go("ask");
  }, [go]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 900px)");
    const closeDrawer = () => setDrawerOpen(false);
    const shortcuts = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector("dialog[open]")) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        go("search");
      }
    };
    const viewport = window.visualViewport;
    function sizePage() {
      const height = viewport && viewport.scale === 1 ? viewport.height + viewport.offsetTop : window.innerHeight;
      document.documentElement.style.setProperty("--app-height", height + "px");
    }
    sizePage();
    window.addEventListener("keydown", shortcuts);
    window.addEventListener("resize", sizePage);
    viewport?.addEventListener("resize", sizePage);
    viewport?.addEventListener("scroll", sizePage);
    desktop.addEventListener("change", closeDrawer);
    return () => {
      window.removeEventListener("keydown", shortcuts);
      window.removeEventListener("resize", sizePage);
      viewport?.removeEventListener("resize", sizePage);
      viewport?.removeEventListener("scroll", sizePage);
      desktop.removeEventListener("change", closeDrawer);
      document.documentElement.style.removeProperty("--app-height");
    };
  }, [go]);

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
      setNameDismissed(true);
      notify("名字已设置");
    } catch {
      // The action already surfaced the error.
    } finally {
      setSavingName(false);
    }
  };

  const dismissName = () => {
    window.sessionStorage.setItem("csm_name_later", "1");
    setNameDismissed(true);
  };

  if (!state || !gatesReady) {
    return (
      <div className="loading-screen" data-theme="dark">
        <div className="loading-lockup" role="status" aria-live="polite">
          <div className="loading-wordmark">{PRODUCT_NAME}</div>
          {fatal ? (
            <>
              <strong className="loading-error-title">暂时无法连接</strong>
              <span className="loading-error-detail">{fatal}</span>
              <button className="pill-btn small" onClick={() => void refresh()}>
                重新连接
              </button>
            </>
          ) : (
            <>
              <div className="loading-track" aria-hidden="true"><i /></div>
              <span className="loading-caption">正在准备你的对话</span>
            </>
          )}
        </div>
      </div>
    );
  }

  const unread = state.notifications.filter((item) => !item.read_at).length;
  const deviceName = state.device.display_name || "匿名用户";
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
  const showTask = Boolean(currentJob && taskOpen && !gate && !needsName);
  const sidebar = (
    <aside className="drawer" aria-label="主导航">
      <div className="drawer-brand">
        <button className="drawer-wordmark" onClick={() => go("ask")}>{PRODUCT_NAME}</button>
        <button className="icon-btn" onClick={() => drawerOpen ? setDrawerOpen(false) : setSidebarCollapsed(true)}
          aria-label="收起侧栏" title="收起侧栏">
          <PanelLeftClose size={18} />
        </button>
      </div>
      <motion.div layoutScroll className="drawer-scroll">
        <nav aria-label="功能">
          <button className={cn("drawer-item", view === "ask" && !chatSession.roomId && "active")}
            onClick={() => openChat(null)}>
            {view === "ask" && !chatSession.roomId && <Selection group="sidebar-nav" />}
            <SquarePen size={18} /> 新对话
          </button>
          {NAV_ITEMS.map(({ view: target, icon: Icon, label }) => (
            <button key={target}
              className={cn("drawer-item", view === target && "active")}
              aria-current={view === target ? "page" : undefined}
              onClick={() => go(target)}>
              {view === target && <Selection group="sidebar-nav" />}
              <Icon size={18} />
              {label}
              {target === "search" && <kbd>Ctrl K</kbd>}
              {target === "ans" && workerOnline && <i className="status-dot live" aria-label="值班中" />}
            </button>
          ))}
        </nav>
        <details className="recent-list" open>
          <summary>最近对话 <ChevronDown size={14} /></summary>
          {rooms.length === 0 && <p className="sidebar-empty">暂无对话</p>}
          {rooms.map((room) => {
            const current = view === "ask" && chatSession.roomId === room.id;
            return (
              <button key={room.id} className={cn("drawer-item sidebar-room", current && "active")}
                aria-current={current ? "page" : undefined}
                onClick={() => openChat(room.id)} title={room.title}>
                {current && <Selection group="sidebar-nav" />}
                <span className="truncate">{room.title}</span>
              </button>
            );
          })}
        </details>
      </motion.div>
      <footer className="drawer-footer">
        <button className="drawer-user" onClick={() => go("settings")} aria-label="设置" title="设置">
          <span className="drawer-identity">
            <span className="truncate">{deviceName}</span>
            <small>碳基小模型 · {EVOLUTION_TITLES[state.device.model_color]}</small>
          </span>
          <Settings size={18} />
        </button>
        <Link href="/terms">使用条款与隐私</Link>
      </footer>
    </aside>
  );

  return (
    <div className={cn("app-shell", sidebarCollapsed && "sidebar-collapsed")} data-theme="dark">
      <div className="desktop-sidebar">{!drawerOpen && sidebar}</div>
      {drawerOpen && (
        <DialogSurface className="mobile-navigation" title="主导航" open onClose={() => setDrawerOpen(false)}>
          {sidebar}
        </DialogSurface>
      )}
      <header className="app-header">
        <button
          className="icon-btn menu-trigger"
          onClick={() => window.matchMedia("(min-width: 900px)").matches
            ? setSidebarCollapsed(false) : setDrawerOpen(true)}
          aria-label="打开导航菜单" title="打开侧栏" aria-expanded={drawerOpen}
        >
          <Menu size={21} className="mobile-only" />
          <PanelLeftOpen size={19} className="desktop-only" />
        </button>
        {view === "ask" ? (
          <>
            <span className="compact-wordmark">{PRODUCT_NAME}</span>
            {chatSession.roomId && <button className="icon-btn quick-chat" onClick={() => openChat(null)} aria-label="新对话" title="新对话"><SquarePen size={18} /></button>}
          </>
        ) : (
          <button className="back-to-chat" onClick={() => go("ask")}><ArrowLeft size={17} /> 返回对话</button>
        )}
        <span className="header-spacer" />
        {workerOnline && (
          <button className="worker-status-pill" onClick={() => currentJob ? setTaskOpen(true) : go("ans")}>
            <i className="status-dot live" />
            {currentJob ? "继续回答" : "值班中"}
          </button>
        )}
        <button className="icon-btn notice-button" title="通知" aria-label={unread ? "通知，" + unread + " 条未读" : "通知"}
          onClick={() => { setNotificationTarget(null); go("notifications"); }}>
          <Bell size={19} />{unread > 0 && <span />}
        </button>
        <button className="credit-pill" onClick={() => go("tokens")} title="算力余额"
          aria-label={`算力余额 ${state.device.credits}，查看算力中心`}>
          <Zap size={15} />
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={state.device.credits} initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5, transition: { duration: 0.12 } }}
              transition={SPRING.snappy}>{state.device.credits}</motion.span>
          </AnimatePresence>
          <span className="credit-unit">算力</span>
        </button>
      </header>
      <div className="app-main">
        <AnimatePresence mode="wait" initial={false}>
        <PageFade key={view}>
        {view === "ask" && (
          <ChatView
            key={chatSession.key}
            selectedRoom={chatSession.roomId}
            targetQuestion={chatSession.questionId}
            onRoomStarted={(roomId) => setChatSession((current) =>
              current.key === chatSession.key ? { key: current.key, roomId } : current)}
            state={state}
            act={act}
            onGoWorker={() => go("ans")}
            onOpenTokens={() => go("tokens")}
            onOpenProjects={openProjects}
            notify={notify}
          />
        )}
        {view === "ans" && (
          <WorkerView
            onOpenTask={() => setTaskOpen(true)}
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
          <div className="view-scroll" key={state.device.id}>
            {view === "history" && (
              <MyAnswersView key={state.device.id} deviceId={state.device.id} />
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
              <NotificationsView initialId={notificationTarget} state={state} act={act} notify={notify} />
            )}
            {view === "search" && (
              <SearchView
                state={state}
                onNavigate={(targetView, options) => {
                  const question = state.questions.find((item) => item.id === options?.questionId);
                  if (question) {
                    openChat(question.room_id, question.id);
                  } else if (targetView === "notifications") {
                    setNotificationTarget(options?.notificationId ?? null);
                    go("notifications");
                  } else if (targetView === "projects" && options?.projectId) {
                    openProjects(options.projectId);
                  } else {
                    go(targetView);
                  }
                }}
              />
            )}
            {view === "settings" && (
              <SettingsView key={state.device.id}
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
      </div>

      {currentJob && (
        <DialogSurface open={showTask} onClose={() => setTaskOpen(false)}
          title="碳基小模型值班" className="task-window-backdrop">
          <PopIn className="task-window">
            <header className="task-window-header">
              <strong tabIndex={-1}>值班回答</strong>
              <button type="button" className="icon-btn" onClick={() => setTaskOpen(false)}
                aria-label="收起回答窗口" title="收起回答窗口">
                <Minimize2 size={17} />
              </button>
            </header>
            <WorkerView key={currentJob.id} state={state} act={act} refresh={refresh}
              notify={notify} taskOnly taskVisible={showTask}
              onOpenTokens={() => { setTaskOpen(false); go("tokens"); }} />
          </PopIn>
        </DialogSurface>
      )}

      <Modal open={gate === "age"} title={`欢迎来到${PRODUCT_NAME}`}
        onClose={() => undefined} dismissible={false} className="gate-modal">
        <p>在这里，每个人都是「碳基小模型」。你可以向真人提问，也可以值班，亲自回答。</p>
        <label className="check-row">
          <input type="checkbox" checked={ageChecked} onChange={(event) => setAgeChecked(event.target.checked)} />
          <span>我已满 13 周岁，并同意<Link href="/terms" target="_blank" rel="noreferrer">《使用条款与隐私政策》</Link></span>
        </label>
        <button className="pill-btn gate-submit" disabled={!ageChecked} onClick={beginAge}>继续</button>
      </Modal>

      <Modal open={gate === "rules"} title="在开始之前"
        onClose={() => undefined} dismissible={false} className="gate-modal">
        <ul className="rules-list">
          <li>保护隐私，不透露真名、住址、学校或联系方式，不约线下见面。</li>
          <li>尊重彼此，不骚扰、不歧视，不发布色情、暴力或违法内容。</li>
          <li>只分享有权使用的照片和作品。用自己的话回答，避免照搬 AI 或套用模板。</li>
          <li>回答由真人创作，分享时请勿冒充 AI 生成的内容。</li>
        </ul>
        <label className="check-row">
          <input type="checkbox" checked={rulesChecked} onChange={(event) => setRulesChecked(event.target.checked)} />
          <span>我已阅读并愿意遵守行为规范</span>
        </label>
        <button className="pill-btn gate-submit" disabled={!rulesChecked} onClick={beginRules}>同意并开始</button>
      </Modal>

      <Modal open={needsName} title="给自己取个名字" onClose={dismissName} dismissible={!savingName}>
        <p>这是你在能工智人的昵称，会显示在回答和榜单上。首次取名免费，之后每次修改需要 {PRICES.rename} 算力。</p>
        <form onSubmit={(event) => { event.preventDefault(); void saveInitialName(); }}>
          <input className="input initial-name" aria-label="昵称" value={initialName}
            onChange={(event) => setInitialName(event.target.value)} placeholder="输入昵称（2–12 个字符）"
            minLength={2} maxLength={12} required disabled={savingName} autoComplete="off" />
          <div className="modal-actions">
            <button type="button" className="ghost-btn" disabled={savingName} onClick={dismissName}>稍后再说</button>
            <button type="submit" className="pill-btn" disabled={savingName || initialName.trim().length < 2}>
              {savingName ? "保存中…" : "保存名字"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={revealOpen && !showTask && !needsName && !gate} onClose={() => setRevealOpen(false)}
        title="这次，换你来回答？">
        <p>你的算力已用完。值班时回答其他人的问题，就能赚取算力继续提问。</p>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={() => setRevealOpen(false)}>知道了</button>
          <button className="pill-btn" onClick={() => { setRevealOpen(false); go("ans"); }}>去值班</button>
        </div>
      </Modal>

      <ToastStack items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
