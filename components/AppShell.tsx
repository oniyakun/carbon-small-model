"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft, Bell, Menu, Minimize2, PanelLeftOpen, SquarePen, Zap,
} from "lucide-react";
import { ChatView } from "./ChatView";
import { useActions } from "./useActions";
import { useLiveCounts } from "./useLiveCounts";
import { useQuestionClock } from "./useQuestionClock";
import { isWaiting, keepArchive } from "@/lib/queue";
import { useChatSession } from "./useChatSession";
import { useChatArchive } from "./useChatArchive";
import { AccountDialog, type AccountMode } from "./AccountDialog";
import { HelpGuide, QuickGuide } from "./HelpGuide";
import { useProjectDrafts } from "./ProjectsView";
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
import { PageFade, PopIn } from "./Motion";
import { Navigation, RoleSwitch, type Role } from "./Navigation";
import { SPRING } from "@/lib/motion";
import { PRICES, PRODUCT_NAME } from "@/lib/config";
import { deviceTopic, QUEUE_TOPIC } from "@/lib/realtime-topics";
import { refreshInterval } from "@/lib/refresh-policy";
import { alertForJob, prepareJobSound, releaseJobSound } from "@/lib/job-alert";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import type { AppState, FollowUp, ViewName } from "@/lib/types";
import { cn } from "@/lib/utils";
import "./shell.css";

type Notify = (message: string, type?: "ok" | "error") => void;
type Gate = "age" | "rules" | null;

function viewRole(view: ViewName, fallback: Role): Role {
  if (view === "ask" || view === "projects") return "ask";
  if (view === "ans" || view === "ranking" || view === "history" || view === "commissions") return "ans";
  return fallback;
}

function isView(value: string): value is ViewName {
  return [
    "ask",
    "ans",
    "history",
    "projects",
    "commissions",
    "ranking",
    "notifications",
    "search",
    "settings",
    "help",
    "tokens",
  ].includes(value);
}

export function AppShell() {
  const [snapshot, setSnapshot] = useState<AppState | null>(null);
  const revisionRef = useRef(0);
  const writesRef = useRef(0);
  const [view, setView] = useState<ViewName>("ask");
  const [role, setRole] = useState<Role>("ask");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [gate, setGate] = useState<Gate>(null);
  const [accountDialog, setAccountDialog] = useState<AccountMode | null>(null);
  const [ageChecked, setAgeChecked] = useState(false);
  const [rulesChecked, setRulesChecked] = useState(false);
  const [gatesReady, setGatesReady] = useState(false);
  const [nameDismissed, setNameDismissed] = useState(false);
  const [initialName, setInitialName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const chatSession = useChatSession();
  const projectDrafts = useProjectDrafts();
  const { setDrafts, setUnsent, setModes, setFiles } = projectDrafts;
  const { select, reset } = chatSession;
  const [projectTarget, setProjectTarget] = useState<string | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const stateRef = useRef<AppState | null>(null);
  const lastJobRef = useRef<string | null>(null);
  const stopAlert = useRef<(() => void) | undefined>(undefined);
  const initialLoadedRef = useRef(false);
  const refreshFlightRef = useRef<Promise<void> | null>(null);
  const [notificationTarget, setNotificationTarget] = useState<string | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<FollowUp | null>(null);
  const refreshPendingRef = useRef<Promise<void> | null>(null);
  const [pageVisible, setPageVisible] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [queueConnected, setQueueConnected] = useState(false);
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
      reset();
      setDrafts({});
      setUnsent({});
      setModes({});
      setFiles({});
      setProjectTarget(null);
      setNotificationTarget(null);
      setFollowUpTarget(null);
      setInitialName("");
      setAccountDialog(null);
    }
    const previous = stateRef.current;
    if (previous?.device.id === next.device.id) {
      const favoriteNotice = next.notifications.find(item => item.kind === "model_favorite" && !item.read_at);
      if (favoriteNotice && !previous.notifications.some(item => item.id === favoriteNotice.id)) {
        notify(favoriteNotice.title);
      }
    }
    stateRef.current = next;
    setSnapshot(previous => keepArchive(previous, next));
    setFatal(null);

    const currentJob = next.worker.current_question;
    const currentJobId = currentJob?.id ?? null;
    const changed = currentJobId !== lastJobRef.current;
    const alert = initialLoadedRef.current && currentJobId && changed;
    lastJobRef.current = currentJobId;
    initialLoadedRef.current = true;
    if (changed) {
      stopAlert.current?.();
      stopAlert.current = undefined;
      setTaskOpen(Boolean(currentJobId));
    }
    if (alert && currentJob) {
      setDrawerOpen(false);
      stopAlert.current = alertForJob(currentJob.id, currentJob.deadline);
    }
  }, [notify, reset, setDrafts, setUnsent, setModes, setFiles]);

  // Discard any read that started before a write. The final write schedules reconciliation.
  const refresh = useCallback((): Promise<void> => {
    async function readState() {
      const version = revisionRef.current;
      try {
        if (writesRef.current) return;
        const response = await fetch("/api/state", { cache: "no-store", signal: AbortSignal.timeout(20000) });
        const data = (await response.json()) as AppState | { error?: string };
        if (!response.ok || "error" in data) throw new Error("读取状态失败");
        if (version === revisionRef.current) applyState(data as AppState);
      } catch {
        if (!stateRef.current) setFatal("请检查网络连接后重试。");
      } finally {
        refreshFlightRef.current = null;
      }
    }
    if (writesRef.current) return Promise.resolve();
    if (refreshPendingRef.current) return refreshPendingRef.current;
    if (!refreshFlightRef.current) {
      refreshFlightRef.current = readState();
      return refreshFlightRef.current;
    }
    refreshPendingRef.current = refreshFlightRef.current.then(() => {
      refreshPendingRef.current = null;
      if (writesRef.current || (document.hidden && !stateRef.current?.worker.online)) return;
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
      else if (!stateRef.current?.worker.online) setRealtimeConnected(false);
    };
    const firstLoad = window.setTimeout(visibilityChanged, 0);
    const restored = (event: PageTransitionEvent) => { if (event.persisted) visibilityChanged(); };
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("online", visibilityChanged);
    window.addEventListener("pageshow", restored);
    return () => {
      window.clearTimeout(firstLoad);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("online", visibilityChanged);
      window.removeEventListener("pageshow", restored);
    };
  }, [refresh]);

  const { state: optimistic, act, pending } = useActions({ snapshot, setSnapshot, notify, refresh, revisionRef, writesRef });
  const local = optimistic;
  useQuestionClock(local, refresh);
  const listening = pageVisible || !!local?.worker.online;
  const online = useLiveCounts(snapshot, local, listening);
  const state = local && online ? { ...local, online } : local;
  const { older, locate } = useChatArchive(state, act, setSnapshot);
  const deviceId = state?.device.id;
  const workerOnline = Boolean(state?.worker.online);
  const workerAvailable = workerOnline && !state?.worker.current_question;
  const waitingForAnswer = Boolean(state?.questions.some(isWaiting));

  useEffect(() => {
    if (!workerOnline) {
      stopAlert.current?.();
      stopAlert.current = undefined;
      releaseJobSound();
      return;
    }
    document.addEventListener("pointerup", prepareJobSound);
    document.addEventListener("keydown", prepareJobSound);
    return () => {
      document.removeEventListener("pointerup", prepareJobSound);
      document.removeEventListener("keydown", prepareJobSound);
    };
  }, [workerOnline]);

  useEffect(() => () => {
    stopAlert.current?.();
    releaseJobSound();
  }, []);

  useEffect(() => {
    if (!deviceId || !listening) return;
    let cleanup: (() => void) | undefined;
    try {
      const client = getBrowserSupabase();
      let active = true;
      let timer: number | undefined;
      const scheduleRefresh = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (active) void refresh();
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
  }, [deviceId, listening, refresh]);

  useEffect(() => {
    if (!workerAvailable) return;
    let active = true;
    let timer: number | undefined;
    try {
      const client = getBrowserSupabase();
      const channel = client.channel(QUEUE_TOPIC)
        .on("broadcast", { event: "refresh" }, () => {
          if (!active) return;
          window.clearTimeout(timer);
          // Background timers can be heavily throttled. Claim immediately
          // on an actual queue event, never on a title animation tick.
          if (document.hidden) void refresh();
          else timer = window.setTimeout(() => void refresh(), 400 + Math.random() * 600);
        }).subscribe(status => {
          if (!active) return;
          setQueueConnected(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") void refresh();
        });
      return () => {
        active = false;
        window.clearTimeout(timer);
        void client.removeChannel(channel);
      };
    } catch {
      // The disconnected-worker fallback covers missing Realtime credentials.
    }
  }, [deviceId, workerAvailable, refresh]);

  useEffect(() => {
    const delay = refreshInterval({
      visible: pageVisible, loaded: Boolean(deviceId), waiting: waitingForAnswer,
      workerOnline, connected: realtimeConnected && (!workerAvailable || queueConnected),
    });
    if (!delay) return;
    const timer = window.setInterval(() => {
      if (!refreshFlightRef.current && (!document.hidden || workerOnline)) void refresh();
    }, delay);
    return () => window.clearInterval(timer);
  }, [deviceId, pageVisible, waitingForAnswer, workerOnline, workerAvailable, realtimeConnected, queueConnected, refresh]);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace("#", "");
      const next = hash === "ai-start" ? "ans" : hash === "projects" ? "ask" : isView(hash) ? hash : "ask";
      setRole((role) => viewRole(next, role));
      setView(next);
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

  useEffect(() => {
    const syncIdentity = (event: StorageEvent) => {
      if (event.key === "csm_account_change") window.location.reload();
    };
    const message = sessionStorage.getItem("csm_account_notice");
    if (message) {
      sessionStorage.removeItem("csm_account_notice");
      queueMicrotask(() => notify(message));
    }
    window.addEventListener("storage", syncIdentity);
    return () => window.removeEventListener("storage", syncIdentity);
  }, [notify]);

  const needsName = Boolean(state && gatesReady && !gate && !accountDialog && !state.device.display_name && !nameDismissed);
  const revealEligible = Boolean(!pending.length && gatesReady && !gate && !needsName && !taskOpen && state && !state.device.revealed &&
    state.device.credits === 0 && !state.favorites?.some(model => model.available) && (state.device.stats_answered > 0 ||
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

  const go = useCallback((next: ViewName) => {
    setProjectTarget(null);
    setFollowUpTarget(null);
    setRole((role) => viewRole(next, role));
    setView(next);
    setDrawerOpen(false);
    window.history.replaceState(null, "", next === "ask" ? window.location.pathname : `#${next}`);
  }, []);

  const openChat = useCallback((roomId: string | null, questionId?: string) => {
    const latest = roomId ? state?.questions.find(q => q.room_id === roomId) : undefined;
    select(roomId, questionId, latest?.requested_worker_id);
    go("ask");
  }, [go, select, state?.questions]);

  const openAnswer = async (questionId: string, notificationId: string) => {
    const identity = state?.device.id;
    try {
      const roomId = await locate(questionId);
      if (!roomId || stateRef.current?.device.id !== identity) return;
      openChat(roomId, questionId);
      const entry = state?.notifications.find(item => item.id === notificationId);
      if (entry && !entry.read_at) await act("notif_read", { id: notificationId });
    } catch {
      // Opening a missing or deleted answer must not mark it read.
    }
  };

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

  const openProjects = (id: string) => {
    const project = state?.projects.find((item) => item.id === id);
    go(project?.role === "worker" ? "commissions" : "projects");
    setProjectTarget(id);
  };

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
  const currentJob = state.worker.current_question;
  const handingIn = pending.some((change) =>
    change.action === "answer" || change.action === "skip_job" || change.action === "report_question" ||
    (change.action === "toggle_worker" && !change.payload.online && currentJob));
  const showTask = Boolean(currentJob && taskOpen && !gate && !needsName && !accountDialog && !handingIn);
  const openAccount = (mode: AccountMode) => {
    if (pending.length) return notify("还有操作正在保存，请稍后再试。", "error");
    setDrawerOpen(false);
    setAccountDialog(mode);
  };
  const sidebar = (
    <Navigation state={state} roomId={chatSession.roomId} role={role} view={view} go={go}
      older={older} onAccount={() => openAccount("register")} onAnswer={openAnswer}
      openChat={openChat} openProjects={openProjects} mobile={drawerOpen}
      close={() => drawerOpen ? setDrawerOpen(false) : setSidebarCollapsed(true)} />
  );

  return (
    <div className={cn("app-shell", sidebarCollapsed && "sidebar-collapsed")} data-theme="dark" data-role={role}>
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
        <RoleSwitch role={role} go={go} compact />
        {view !== role && (
          <button className="back-to-chat" onClick={() => go(role)}>
            <ArrowLeft size={17} /> {role === "ask" ? "返回对话" : "返回工位"}
          </button>
        )}
        {view === "ask" && chatSession.roomId && (
          <button className="icon-btn quick-chat" onClick={() => openChat(null)} aria-label="新对话" title="新对话">
            <SquarePen size={18} />
          </button>
        )}
        <span className="header-spacer" />
        {(workerOnline || handingIn) && (
          <button className="worker-status-pill" disabled={handingIn} onClick={() => currentJob ? setTaskOpen(true) : go("ans")}>
            <i className="status-dot live" />
            {handingIn ? "同步中" : currentJob ? "继续回答" : "上班中"}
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
        <PageFade key={view}>
        {view === "ask" && (
          <ChatView
            key={chatSession.key}
            session={chatSession}
            pending={pending}
            state={state}
            act={act}
            onGoWorker={() => go("ans")}
            onOpenTokens={() => go("tokens")}
            notify={notify}
          />
        )}
        {view === "ans" && (
          <WorkerView
            onOpenTask={() => setTaskOpen(true)}
            handingIn={handingIn}
            state={state}
            act={act}
            refresh={refresh}
            notify={notify}
            onOpenTokens={() => go("tokens")}
          />
        )}
        {(view === "history" ||
          view === "projects" ||
          view === "commissions" ||
          view === "ranking" ||
          view === "notifications" ||
          view === "search" ||
          view === "settings" ||
          view === "help" ||
          view === "tokens") && (
          <div className="view-scroll" key={state.device.id}>
            {view === "history" && (
              <MyAnswersView key={followUpTarget?.notificationId ?? state.device.id}
                deviceId={state.device.id} answered={state.device.stats_answered} notifications={state.notifications}
                initialTarget={followUpTarget} act={act} />
            )}
            {(view === "projects" || view === "commissions") && (
              <ProjectsView
                store={projectDrafts}
                role={view === "projects" ? "owner" : "worker"}
                state={state}
                act={act}
                refresh={refresh}
                notify={notify}
                selected={projectTarget}
                onSelect={id => {
                  if (!id && view === "projects") go("ask");
                  else setProjectTarget(id);
                }}
              />
            )}
            {view === "ranking" && <RankingView state={state} act={act} />}
            {view === "notifications" && (
              <NotificationsView initialId={notificationTarget} state={state} act={act} notify={notify}
                onAnswer={openAnswer}
                onCommission={(id, notice) => {
                  openProjects(id);
                  void act("notif_read", { id: notice }).catch(() => undefined);
                }}
                onFollowUp={(target) => {
                  go("history");
                  setFollowUpTarget(target);
                }} />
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
                onOpen={openAccount}
                onRefresh={refresh}
              />
            )}
            {view === "help" && <div className="view-page"><HelpGuide /></div>}
            {view === "tokens" && (
              <TokenView state={state} act={act} notify={notify} />
            )}
          </div>
        )}
        </PageFade>
      </div>

      {currentJob && (
        <DialogSurface open={showTask} onClose={() => setTaskOpen(false)}
          title="碳基小模型答题" className="task-window-backdrop">
          <PopIn className="task-window">
            <header className="task-window-header">
              <strong tabIndex={-1}>来题啦！</strong>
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

      {accountDialog && !gate && !state.device.account &&
        <AccountDialog initial={accountDialog} state={state} onClose={() => setAccountDialog(null)} />}
      <Modal open={gate === "age"} title={`欢迎来到${PRODUCT_NAME}`}
        onClose={() => undefined} dismissible={false} className="gate-modal">
        <p className="guide-intro">这里的碳基小模型都是真人，偶尔也会打个盹。</p>
        <QuickGuide />
        <Link className="guide-learn" href="/help" target="_blank" rel="noreferrer">查看完整使用帮助 ↗</Link>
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
        {!state.device.account && <button type="button" className="account-access" disabled={savingName}
          onClick={() => openAccount("login")}>已有账号？直接登录</button>}
      </Modal>

      <Modal open={revealOpen && !showTask && !needsName && !gate} onClose={() => setRevealOpen(false)}
        title="这次，换你来回答？">
        <p>算力用光啦。来答一道题，攒点算力再接着聊。</p>
        <div className="modal-actions">
          <button className="ghost-btn" onClick={() => setRevealOpen(false)}>知道了</button>
          <button className="pill-btn" onClick={() => { setRevealOpen(false); go("ans"); }}>我来答</button>
        </div>
      </Modal>

      <ToastStack items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
