"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Check, Eye, EyeOff, LoaderCircle, Mail } from "lucide-react";
import { accountRequest, reloadAccount } from "@/app/AccountRequest";
import type { AppState } from "@/lib/types";
import { Modal } from "./Ui";
import styles from "./account.module.css";

export type AccountMode = "register" | "login" | "reset";
const titles = { register: "把聊天记录带走吧", login: "欢迎回来", reset: "找回密码" };
const done = { register: "注册成功，这台设备的记录已绑定。", login: "登录成功，记录已同步。", reset: "密码已更新，其他设备已退出。" };

export function AccountDialog({ initial, state, onClose }: { initial: AccountMode; state: AppState; onClose: () => void }) {
  const [mode, setMode] = useState(initial);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [reminders, setReminders] = useState(false);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState<"send" | "submit" | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const login = mode === "login";
  const register = mode === "register";
  const canSend = state.features.registration !== false;
  const hasGuestHistory = !!(state.questions.length || state.projects.length || state.device.stats_answered);
  const label = login ? "登录" : !sent ? "获取验证码" : register ? "注册并绑定记录" : "重设密码并登录";

  useEffect(() => {
    if (!seconds) return;
    const tick = window.setTimeout(() => setSeconds(old => Math.max(0, old - 1)), 1000);
    return () => window.clearTimeout(tick);
  }, [seconds]);

  function change(next: AccountMode) {
    setMode(next);
    setSent(false);
    setVisible(false);
    setPassword("");
    setCode("");
    setInfo("");
    setError("");
    setReminders(false);
  }

  async function perform(resend: boolean) {
    if (busy) return;
    const sending = !login && (!sent || resend);
    if (sending && seconds) return;
    setError("");
    setInfo("");
    setBusy(sending ? "send" : "submit");
    try {
      const value = email.trim().toLowerCase();
      if (sending) {
        await accountRequest({ action: "send", purpose: mode, email: value }, state.device.id);
        setCode("");
        setSent(true);
        setSeconds(60);
        setInfo(resend ? "已重新申请，请使用最新一封邮件里的验证码。" : "请查收邮件，验证码 10 分钟内有效。");
        setBusy(null);
        return;
      }
      if (!login && (password.trim().length < 10 || new TextEncoder().encode(password).length > 72)) {
        throw new Error("请设置至少 10 个字符、最多 72 字节的密码。");
      }
      await accountRequest(login ? { action: "login", email: value, password }
        : { action: "verify", purpose: mode, email: value, password, code, reminders }, state.device.id);
      reloadAccount(done[mode]);
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(false);
  }

  return <Modal open title={sent ? "查收邮箱验证码" : titles[mode]} onClose={onClose} dismissible={!busy}
    className={styles.dialog}>
    <form method="post" onSubmit={submit} className={styles.form}>
      {sent ? <div className={styles.address}><Mail size={17} /><span>{email}</span>
        <button type="button" disabled={!!busy} onClick={() => { change(mode); setSeconds(0); }}>修改</button>
      </div> : <p>
        {login ? hasGuestHistory ? "登录后会显示账号里的记录。本机访客记录会单独保留，退出后可以继续使用。" :
          "用邮箱登录，在这台设备接着聊。"
          : register ? "验证邮箱后，当前的聊天、回答、委托和算力都会跟着你走。旧转移码将失效。"
          : "用注册邮箱获取验证码。修改完成后，其他设备会退出账号。"}
      </p>}
      {!login && !canSend && <p role="status" className={styles.notice}>邮件服务还在准备中，请稍后再试。你的访客记录会保留。</p>}
      <div className="field" hidden={sent}>
        <label htmlFor="account-email">邮箱</label>
        <input className="input" id="account-email" type="email" name="email" autoComplete="username"
          required maxLength={254} spellCheck="false" autoCapitalize="none" placeholder="你的常用邮箱"
          value={email} readOnly={sent} disabled={!!busy} onChange={e => setEmail(e.target.value)} />
      </div>
      {sent && <>
        <div className="field">
          <label htmlFor="account-code">邮箱验证码</label>
          <div className={styles.inline}>
            <input id="account-code" aria-label="邮箱验证码" className="input" required inputMode="numeric"
              autoComplete="one-time-code" placeholder="输入验证码" pattern="[0-9]{6,10}" maxLength={10}
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} disabled={!!busy} />
            <button type="button" className="ghost-btn small" disabled={!!busy || seconds > 0}
              onClick={() => void perform(true)}>{seconds ? seconds + " 秒后重发" : "重新发送"}</button>
          </div>
          {info && <span role="status" className={styles.hint}>{info}</span>}
        </div>
      </>}
      {(sent || login) && <div className="field">
        <div className={styles.row}>
          <label htmlFor="account-password">{login ? "密码" : "设置新密码"}</label>
          {login && <button className={styles.link} type="button" onClick={() => change("reset")} disabled={!!busy}>忘记密码？</button>}
        </div>
        <div className={styles.password}>
          <input className="input" id="account-password" name="password" required disabled={!!busy}
            minLength={login ? 1 : 10} maxLength={login ? 128 : 72}
            placeholder={login ? "输入密码" : "至少 10 个字符"} type={visible ? "text" : "password"}
            autoComplete={login ? "current-password" : "new-password"} value={password}
            onChange={e => setPassword(e.target.value)} />
          <button type="button" className="icon-btn" aria-label={visible ? "隐藏密码" : "显示密码"}
            onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        </div>
      </div>}
      {register && sent && state.features.mail && <label className="check-row">
        <input type="checkbox" checked={reminders} disabled={!!busy} onChange={e => setReminders(e.target.checked)} />
        有人指定我回答时，发邮件提醒我
      </label>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className="pill-btn" type="submit"
        disabled={!!busy || !email.trim() || (!login && !canSend) ||
          (!login && !sent && seconds > 0) || (login && !password) || (sent && (code.length < 6 || password.length < 10))}>
        {busy && <LoaderCircle size={16} className="spin" />}{busy ? "请稍等…" : label}
      </button>
    </form>
    <div className={styles.links}>
      {sent && <span className={styles.hint}>{register ? "已注册过的邮箱请直接登录。" : "仅已注册的邮箱会收到找回邮件。"}</span>}
      <button className={styles.link} type="button" disabled={!!busy} onClick={() => change(login ? "register" : "login")}>
        {login ? "还没有账号？注册" : mode === "reset" ? <><ArrowLeft size={14} />返回登录</> : "已有账号？登录"}
      </button>
    </div>
  </Modal>;
}

export function AccountSettings({ state, onOpen, notify, onRefresh }: {
  state: AppState; onOpen: (mode: AccountMode) => void;
  notify: (message: string, type?: "error" | "ok") => void; onRefresh: () => Promise<void>;
}) {
  const { account } = state.device;
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<boolean | null>(null);
  const [exit, setExit] = useState<"logout" | "logout_all" | null>(null);
  const [error, setError] = useState("");

  async function toggle() {
    if (saving || !account) return;
    const enabled = !account.reminders;
    setPending(enabled);
    setSaving(true);
    try {
      await accountRequest({ action: "reminders", enabled }, state.device.id);
      await onRefresh();
      notify(enabled ? "委托提醒已开启" : "委托提醒已关闭");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setPending(null);
      setSaving(false);
    }
  }
  async function signOut() {
    if (!exit || saving) return;
    setError("");
    setSaving(true);
    try {
      await accountRequest({ action: exit }, state.device.id);
      reloadAccount(exit === "logout_all" ? "所有设备已退出账号。" : "已退出账号，当前使用访客身份。");
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  if (!account) return <section className="sec-panel">
    <h2>邮箱账号</h2>
    <div className="sec-setting-row">
      <div><strong>换台设备也能接着聊</strong><p>注册后自动保留当前身份和聊天记录。</p></div>
      <button className="pill-btn small" onClick={() => onOpen("register")}>登录 / 注册</button>
    </div>
  </section>;
  const enabled = pending ?? account.reminders;
  return <section className="sec-panel">
    <h2>邮箱账号</h2>
    <div className="sec-setting-row">
      <div><strong className={styles.email}>{account.emailHint}</strong><p className={styles.checked}><Check size={14} />邮箱已验证，记录已同步</p></div>
      <button className="ghost-btn small" disabled={saving} onClick={() => setExit("logout")}>退出登录</button>
    </div>
    <div className="sec-setting-row">
      <div><strong>新委托邮件提醒</strong>
        <p>{state.features.mail ? "只提醒指定委托，邮件不附聊天内容。" : "邮件服务暂不可用，仍能收到站内通知。"}</p></div>
      <button type="button" aria-checked={enabled} role="switch" aria-label="新委托邮件提醒"
        disabled={saving || (!state.features.mail && !enabled)} className={"sec-switch" + (enabled ? " on" : "")}
        onClick={toggle}><i style={{ transform: enabled ? "translateX(16px)" : "none" }} /></button>
    </div>
    <div className="sec-setting-row">
      <div><strong>登录设备</strong><p>共享电脑或设备丢失时，可以让所有设备重新登录。</p></div>
      <button className="ghost-btn small" disabled={saving} onClick={() => setExit("logout_all")}>退出所有设备</button>
    </div>
    <Modal open={!!exit} title={exit === "logout_all" ? "退出所有设备？" : "退出登录？"} dismissible={!saving}
      onClose={() => { setExit(null); setError(""); }}>
      <p>已发送的消息会留在账号里。未发送的草稿会被清除。退出后，这台设备将使用访客身份。</p>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="ghost-btn" disabled={saving} onClick={() => setExit(null)}>取消</button>
        <button className="pill-btn" disabled={saving} onClick={signOut}>确认退出</button>
      </div>
    </Modal>
  </section>;
}
