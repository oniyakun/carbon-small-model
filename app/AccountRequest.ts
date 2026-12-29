"use client";
export async function accountRequest(payload: Record<string, unknown>, deviceId?: string) {
  const response = await fetch("/api/account", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(35000),
    headers: { "Content-Type": "application/json", ...(deviceId ? { "x-csm-device": deviceId } : {}) },
    body: JSON.stringify(payload),
  }).catch(() => { throw new Error("连接中断，请检查网络后重试。"); });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error(result?.error || "操作未完成，请稍后再试。");
}

export function reloadAccount(message: string) {
  sessionStorage.setItem("csm_account_notice", message);
  localStorage.setItem("csm_account_change", crypto.randomUUID());
  window.location.reload();
}
