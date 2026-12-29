"use client";

import { useEffect, useState } from "react";

export async function request<T>(body: object, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/admin/api", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), cache: "no-store", signal: signal ?? AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error("网络连接中断，请检查网络后重试。");
  }
  if (response.status === 401) window.location.replace("/admin/login");
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "管理服务暂不可用，请稍后重试。");
  window.dispatchEvent(new Event("admin-session"));
  return result as T;
}

export function useResource<T>(query: object, revision: number): { data?: T; error?: string } {
  const key = JSON.stringify([query, revision]);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
    const [body] = JSON.parse(key);
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void request<T>(body, signal)
        .then((data) => { if (!controller.signal.aborted) setResult({ key, data }); })
        .catch((err) => { if (!controller.signal.aborted) setResult({ key, error: err.message }); });
    });
    return () => controller.abort();
  }, [key]);
  return result?.key === key ? result : {};
}
