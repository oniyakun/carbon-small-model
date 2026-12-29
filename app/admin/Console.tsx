"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardList, ContactRound, Flag, LayoutDashboard, MessagesSquare, RefreshCw, Settings2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { PRODUCT_NAME } from "@/lib/config";
import { navLabels, section, type Audit, type Conversation, type Overview, type Panel, type Records,
  type Screen, type Section, type Ticket, type User } from "./model";
import { Dashboard } from "./Overview";
import { Drawer } from "./Details";
import { FetchState, Results, Toolbar } from "./Records";
import { useResource } from "./request";
import s from "./admin.module.css";

const icons = { overview: LayoutDashboard, conversations: MessagesSquare, users: ContactRound, cases: Flag, audit: ClipboardList };

export function Console({ username }: { username: string }) {
  const [query, setQuery] = useState<Screen>({ action: "overview" });
  const [stack, setStack] = useState<Panel[]>([]);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const reduce = useReducedMotion();
  const body = useRef<HTMLElement>(null);
  const { data, error } = useResource<Overview | Records<User | Ticket | Conversation | Audit>>(query, revision);
  const loading = !data && !error;
  const refresh = () => setRevision(n => n + 1);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 3400);
    return () => clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const signOut = () => window.location.replace("/admin/login");
    const touched = () => {
      clearTimeout(timeout);
      timeout = setTimeout(signOut, 60 * 60 * 1000);
    };
    const resume = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    const channel = "BroadcastChannel" in window ? new BroadcastChannel("chathuman-admin") : null;
    channel?.addEventListener("message", signOut);
    window.addEventListener("admin-session", touched);
    window.addEventListener("pageshow", resume);
    touched();
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("admin-session", touched);
      window.removeEventListener("pageshow", resume);
      channel?.close();
    };
  }, []);

  function navigate(next: Screen) {
    setStack([]);
    setQuery(next);
    body.current?.scrollTo({ top: 0 });
  }
  function open(panel: Panel) {
    if (busy) return;
    setNotice("");
    setStack(old => [...old, panel]);
  }
  function done(message: string) {
    setStack(old => old.slice(0, -1));
    setNotice(message);
    refresh();
  }

  return <div className={s.shell}>
    <aside className={s.side}>
      <div className={s.brand}>{PRODUCT_NAME}<span>管理后台</span></div>
      <nav aria-label="后台导航">
        {(Object.keys(navLabels) as Section[]).map(name => {
          const Icon = icons[name];
          return <button key={name} aria-current={query.action === name ? "page" : undefined}
            onClick={() => navigate(section(name))}>
            <Icon />{navLabels[name]}
          </button>;
        })}
      </nav>
      <button className={s.account} aria-label="管理员账号" onClick={() => open({ action: "account" })}>
        <span>{username}</span><Settings2 />
      </button>
    </aside>
    <main className={s.main} ref={body}>
      <div className={s.inner}>
        <header className={s.top}>
          <h1>{navLabels[query.action]}</h1>
          <button className={s.secondary} disabled={loading} onClick={refresh}>
            <RefreshCw className={loading ? s.spin : ""} />刷新
          </button>
        </header>
        {query.action !== "overview" && <Toolbar key={query.action + ":" + query.search} query={query} navigate={navigate} />}
        {!data ? <FetchState error={error} retry={refresh} /> :
          <motion.div key={query.action} initial={reduce ? false : { opacity: .4, y: 9 }}
            animate={{ opacity: 1, y: 0 }} transition={{ duration: .36, ease: [.22, 1, .36, 1] }}>
            {"series" in data ? <Dashboard data={data} navigate={navigate} open={open} />
              : query.action !== "overview" && <Results query={query} data={data} navigate={navigate} open={open} />}
          </motion.div>}
        <footer className={s.footer}>时间均为北京时间</footer>
      </div>
    </main>
    {stack.length > 0 && <Drawer stack={stack} name={username} revision={revision}
      close={() => setStack([])} back={() => setStack(old => old.slice(0, -1))}
      open={open} navigate={navigate} busy={busy} setBusy={setBusy} done={done} />}
    {notice && !stack.length && <div className={s.toast} role="status">{notice}</div>}
  </div>;
}
