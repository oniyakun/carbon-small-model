"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LoaderCircle, LogOut } from "lucide-react";
import { PRODUCT_NAME } from "@/lib/config";
import { request } from "./request";
import s from "./admin.module.css";

function Password({ label, name, fresh = false }: { label: string; name: string; fresh?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <div className={s.field}>
    <label htmlFor={name}>{label}</label>
    <div className={s.secret}>
      <input id={name} name={name} required type={visible ? "text" : "password"} maxLength={128}
        minLength={fresh ? 12 : 1} autoComplete={fresh ? "new-password" : "current-password"}
        placeholder={fresh ? "至少 12 个字符" : "输入管理员密码"} />
      <button type="button" className={s.icon} onClick={() => setVisible(!visible)}
        aria-label={visible ? "隐藏密码" : "显示密码"}>{visible ? <EyeOff /> : <Eye />}</button>
    </div>
  </div>;
}

export function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      await request({ action: "login", username: data.get("username"), password: data.get("password") });
      window.location.replace("/admin");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return <main className={s.gate}>
    <form onSubmit={signIn} method="post" className={s.login}>
      <div className={s.brand}>{PRODUCT_NAME}<span>管理后台</span></div>
      <h1>管理员登录</h1>
      <div className={s.field}>
        <label htmlFor="username">账号</label>
        <input name="username" id="username" maxLength={40} required autoComplete="username"
          autoCapitalize="off" spellCheck="false" placeholder="输入管理员账号" />
      </div>
      <Password name="password" label="密码" />
      {error && <p role="alert" className={s.error}>{error}</p>}
      <button className={s.primary} disabled={busy}>
        {busy && <LoaderCircle className={s.spin} />}{busy ? "正在登录…" : "登录"}
      </button>
    </form>
  </main>;
}

export function leaveConsole() {
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel("chathuman-admin");
    channel.postMessage("logout");
    channel.close();
  }
  window.location.replace("/admin/login");
}

export function Account({ name, busy, setBusy }: { name: string; busy: boolean; setBusy: (v: boolean) => void }) {
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const nextPassword = String(data.get("nextPassword"));
    if (nextPassword.trim().length < 12) return setError("新密码至少需要 12 个字符。");
    if (nextPassword !== data.get("confirm")) return setError("两次输入的新密码不一致。");
    setBusy(true);
    setError("");
    try {
      await request({ action: "password", password: data.get("password"), nextPassword });
      leaveConsole();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await request({ action: "logout" });
      leaveConsole();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return <>
    <div className={s.identity}>
      <div><span>当前账号</span><strong>{name}</strong></div>
      <button className={s.secondary} disabled={busy} onClick={logout}><LogOut />退出登录</button>
    </div>
    <form className={s.change} method="post" onSubmit={submit}>
      <h3>修改密码</h3>
      <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
      <Password label="当前密码" name="password" />
      <Password label="新密码" name="nextPassword" fresh />
      <Password label="再次输入新密码" name="confirm" fresh />
      <p className={s.muted}>保存后，所有设备都需要重新登录管理后台。</p>
      {error && <p role="alert" className={s.error}>{error}</p>}
      <button className={s.primary} disabled={busy}>{busy && <LoaderCircle className={s.spin} />}保存新密码</button>
    </form>
  </>;
}
