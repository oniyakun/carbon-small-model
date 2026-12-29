"use client";

import Link from "next/link";
import { useState } from "react";
import { accountRequest } from "@/app/AccountRequest";
import { PRODUCT_NAME } from "@/lib/config";

export function Unsubscribe() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  async function stop() {
    setBusy(true);
    try {
      await accountRequest({ action: "unsubscribe", token: location.hash.slice(1) });
      window.history.replaceState(null, "", "/unsubscribe");
      setDone(true);
    } catch {
      setError("无法处理这个链接。请重试，或登录后在设置里关闭提醒。");
    } finally {
      setBusy(false);
    }
  }
  return <div style={{ paddingTop: "15vh", maxWidth: 460, margin: "auto" }}>
    <span className="muted">{PRODUCT_NAME}</span>
    <h1 style={{ fontSize: 23 }}>{done ? "已处理退订请求" : "关闭新委托邮件提醒？"}</h1>
    <p className="muted">{done ? "如果你曾重新开启提醒，请在设置里确认最新状态。" :
      "站内通知、注册验证和找回密码的邮件不受影响。之后可以在设置里重新开启。"}</p>
    {error && <p role="alert">{error}</p>}
    <div className="row wrap" style={{ marginTop: 22 }}>
      {!done && <button className="pill-btn" disabled={busy} onClick={stop}>{busy ? "正在处理…" : "确认关闭"}</button>}
      <Link className="ghost-btn" href="/">返回网站</Link>
    </div>
  </div>;
}
