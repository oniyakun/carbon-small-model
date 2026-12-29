"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { MODEL_COLORS, MODES, PRICES, type Mode } from "@/lib/config";
import { applyChange, mutationKey, workerModes, type Change } from "@/lib/optimistic";
import type { AppState } from "@/lib/types";

type Payload = Record<string, unknown>;
export type Act = (action: string, payload?: Payload) => Promise<unknown>;
type Notify = (message: string, type?: "ok" | "error") => void;

function actionCost(action: string, p: Payload, state: AppState) {
  switch (action) {
    case "ask": return MODES[p.mode as Mode].cost;
    case "answer": return Number(p.voiceEffect) > 0 ? PRICES.voiceEffect : 0;
    case "super":
    case "project_super": return PRICES.superLike;
    case "boost": return PRICES.dailyBoost;
    case "set_name": return state.device.display_name && state.device.display_name !== p.name ? PRICES.rename : 0;
    case "upgrade_model": return MODEL_COLORS[state.device.model_level + 1]?.price ?? 0;
    case "project_new_thread": return PRICES.newProjectThread;
    case "create_project": {
      const answer = state.questions.find((q) => q.id === p.questionId)?.answer;
      const existing = state.projects.some((item) => item.role === "owner" &&
        item.status === "active" && item.partner_id === answer?.worker_device_id);
      return existing ? 0 : PRICES.createProject;
    }
    default: return 0;
  }
}

async function post(action: string, payload: Payload) {
  const response = await fetch("/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
    signal: AbortSignal.timeout(45_000),
  });
  if (response.status === 413) throw new Error("文件太大了，请换一个试试。");
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "操作失败，请稍后再试");
  return data.data;
}

// Never send an update based on a temporary room ID. Identifiers and balances
// returned by the server are reconciled before the next background read.
export function useActions({
  snapshot, setSnapshot, refresh, notify, revisionRef, writesRef,
}: {
  snapshot: AppState | null;
  setSnapshot: Dispatch<SetStateAction<AppState | null>>;
  refresh: () => Promise<void>;
  notify: Notify;
  revisionRef: React.RefObject<number>;
  writesRef: React.RefObject<number>;
}) {
  const [pending, setPending] = useState<Change[]>([]);
  const lanes = useRef(new Map<string, Promise<unknown>>());
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(snapshot);
  const savedModes = useRef<Mode[]>(["normal"]);
  const state = useMemo(() => snapshot &&
    pending.reduce((value, change) => applyChange(value, change), snapshot), [snapshot, pending]);
  useLayoutEffect(() => { latest.current = state; }, [state]);
  useLayoutEffect(() => {
    if (snapshot && !lanes.current.has("desk")) savedModes.current = snapshot.worker.modes;
  }, [snapshot]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const act = useCallback<Act>(async (action, input = {}) => {
    const current = latest.current;
    if (!current) throw new Error("正在连接，请稍后再试");
    const { localId, confirmAdult, ...payload } = input;
    const read = action === "ranking" || action === "project_get" || action === "create_share";
    const key = mutationKey(action, input);
    const prev = lanes.current.get(key);
    const identity = ["login_code", "logout_code", "erase_all"].includes(action);
    if (identity && writesRef.current) {
      notify("还有操作正在保存，稍后再试。", "error");
      throw new Error("正在保存");
    }
    const change: Change = {
      action,
      id: typeof localId === "string" ? localId : String(revisionRef.current),
      at: new Date().toISOString(),
      payload: action === "answer" || action === "project_answer"
        ? { questionId: payload.questionId, projectId: payload.projectId, text: payload.text }
        : identity || read ? {} : payload,
      cost: actionCost(action, payload, current),
    };
    if (!read) {
      revisionRef.current++;
      writesRef.current++;
      window.clearTimeout(timer.current);
      setPending((entries) => [...entries, change]);
    }
    // Preserve intent order for the same control only. Other controls stay interactive.
    const send = async () => {
      if (confirmAdult && (action === "ask" || action === "toggle_worker")) {
        await post("set_adult", {});
        setSnapshot((base) => base && { ...base, device: { ...base.device, adult: true } });
      }
      if (action === "toggle_worker") {
        const modes = current.device.restricted ? ["normal"] : workerModes(savedModes.current, payload);
        const saved = await post(action, { online: payload.online, modes });
        savedModes.current = saved.modes ?? modes;
        return saved;
      }
      return post(action, payload);
    };
    const request = prev ? prev.then(send, send) : send();
    if (!read) lanes.current.set(key, request);
    try {
      const receipt = await request;
      if (action === "create_project" && !receipt?.project_id) throw new Error("没有收到项目编号，请刷新确认。");
      if (action === "ask" && (!receipt?.questionId || !receipt?.roomId)) {
        throw new Error("没收到问题编号，请确认发送状态。");
      }
      if (!read || action === "project_get") {
        setSnapshot((base) => base?.device.id === current.device.id
          ? applyChange(base, read ? { ...change, payload } : change, receipt ?? {}) : base);
      }
      return receipt;
    } catch (error) {
      const message = error instanceof TypeError || error instanceof SyntaxError ||
        (error instanceof DOMException && error.name === "TimeoutError")
        ? "连接中断，没能确认操作结果。请检查网络。"
        : error instanceof Error ? error.message : "操作失败，请稍后再试";
      notify(message, "error");
      throw error;
    } finally {
      if (!read) {
        if (lanes.current.get(key) === request) lanes.current.delete(key);
        revisionRef.current++;
        writesRef.current--;
        setPending((entries) => entries.filter((entry) => entry !== change));
        if (!writesRef.current && !document.hidden) {
          timer.current = window.setTimeout(() => void refresh(), 80);
        }
      }
    }
  }, [notify, refresh, revisionRef, setSnapshot, writesRef]);

  return { state, act, pending };
}
