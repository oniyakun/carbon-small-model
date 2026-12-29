"use client";

/* eslint-disable @next/next/no-img-element */

import {
  Activity,
  AlarmClock,
  Ban,
  CheckCircle2,
  Clock3,
  Flag,
  Headphones,
  History,
  Image as ImageIcon,
  MessageSquareText,
  Mic2,
  Palette,
  Power,
  RefreshCw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  TriangleAlert,
  UserCheck,
  Wifi,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  MODES,
  MODE_ORDER,
  REPORT_REASONS,
  type Mode,
} from "@/lib/config";
import type { AppState } from "@/lib/types";
import { ago, cn, formatNumber, modeLabel } from "@/lib/utils";
import { AnswerTools, type AnswerSubmission } from "./AnswerTools";
import "./worker.css";

interface WorkerViewProps {
  state: AppState;
  act: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  refresh: () => Promise<void>;
  notify: (message: string, type?: "ok" | "error") => void;
  onOpenTokens: () => void;
  taskOnly?: boolean;
}

const MODE_ICONS: Record<Mode, typeof MessageSquareText> = {
  normal: MessageSquareText,
  photo: ImageIcon,
  draw: Palette,
  voice: Mic2,
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

function privacySafeText(text: string, mutes: string[]) {
  let safe = text;
  for (const word of mutes) {
    if (!word.trim()) continue;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    safe = safe.replace(new RegExp(escaped, "gi"), "＊＊＊");
  }
  return safe;
}

function formatCountdown(seconds: number) {
  const clamped = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(clamped / 60)
    .toString()
    .padStart(2, "0")}:${(clamped % 60).toString().padStart(2, "0")}`;
}

export function WorkerView({
  state,
  act,
  refresh,
  notify,
  onOpenTokens,
  taskOnly = false,
}: WorkerViewProps) {
  const [selectedModes, setSelectedModes] = useState<Mode[]>(
    state.worker.modes.filter((mode) => mode !== "normal"),
  );
  const [switching, setSwitching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS.question[0]);
  const [reportBlock, setReportBlock] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const current = state.worker.current_question;
  const online = state.worker.online;
  const device = state.device;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    const kick = setTimeout(() => setNow(Date.now()), 0);
    return () => {
      clearInterval(timer);
      clearTimeout(kick);
    };
  }, []);

  const remaining = current?.deadline
    ? (new Date(current.deadline).getTime() - now) / 1000
    : 0;
  const urgent = remaining > 0 && remaining <= 10;

  const progress = (() => {
    if (!current?.deadline || !current.assigned_at) return 0;
    const start = new Date(current.assigned_at).getTime();
    const end = new Date(current.deadline).getTime();
    if (end <= start) return 0;
    return Math.max(0, Math.min(1, 1 - (end - now) / (end - start)));
  })();

  const context = state.worker.context ?? [];

  const maskedQuestion = current
    ? privacySafeText(current.text, state.mutes)
    : "";
  const hasMaskedWords = maskedQuestion !== current?.text;

  async function persistModes(nextModes: Mode[], nextOnline = online) {
    await act("toggle_worker", {
      online: nextOnline,
      modes: ["normal", ...nextModes],
    });
  }

  async function toggleMode(mode: Mode) {
    if (switching || online || mode === "normal") return;
    if (device.restricted) {
      notify("你的工作权限目前仅开放文字任务", "error");
      return;
    }
    if (MODES[mode].adult && !device.adult) {
      const ok = window.confirm(
        "图片与语音消息属于成人模式。请确认你已满 18 周岁，是否继续登记并启用？",
      );
      if (!ok) return;
      setSwitching(true);
      try {
        await act("set_adult");
        await refresh();
      } catch (error) {
        notify(errorMessage(error), "error");
        setSwitching(false);
        return;
      } finally {
        setSwitching(false);
      }
    }
    const next = selectedModes.includes(mode)
      ? selectedModes.filter((item) => item !== mode)
      : [...selectedModes, mode];
    setSelectedModes(next);
    setSwitching(true);
    try {
      await persistModes(next, false);
      await refresh();
    } catch (error) {
      setSelectedModes(selectedModes);
      notify(errorMessage(error), "error");
    } finally {
      setSwitching(false);
    }
  }

  async function toggleOnline() {
    if (switching) return;
    setSwitching(true);
    try {
      if (!online) {
        const needsAdult = selectedModes.some((mode) => MODES[mode].adult);
        if (needsAdult && !device.adult) {
          const ok = window.confirm(
            "你选择了图片或语音消息技能。请确认你已满 18 周岁，继续后将登记成人状态。",
          );
          if (!ok) return;
          await act("set_adult");
        }
      }
      await persistModes(selectedModes, !online);
      await refresh();
      notify(
        online
          ? "已结束值班，未完成的任务会回到模型池。"
          : "已开始值班，正在接入碳基模型池。",
      );
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setSwitching(false);
    }
  }

  async function skipCurrent() {
    if (!current || skipping) return;
    setSkipping(true);
    try {
      await act("skip_job", { questionId: current.id });
      notify("已跳过，这道题会转给下一位碳基模型。");
      await refresh();
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setSkipping(false);
    }
  }

  async function submitAnswer(payload: AnswerSubmission) {
    if (!current) return;
    setSubmitting(true);
    try {
      await act("answer", { questionId: current.id, ...payload });
      notify("模型输出已提交，算力奖励已到账。", "ok");
      await refresh();
    } catch (error) {
      notify(errorMessage(error), "error");
      throw error;
    } finally {
      setSubmitting(false);
    }
  }

  async function submitReport() {
    if (!current || reporting) return;
    setReporting(true);
    try {
      await act("report_question", {
        questionId: current.id,
        reason: reportReason,
        block: reportBlock,
      });
      notify(
        reportBlock
          ? "已举报并停止响应这位用户。"
          : "已收到举报，这道题将不再向你派发。",
      );
      setReportOpen(false);
      await skipCurrent();
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setReporting(false);
    }
  }

  const performance =
    device.stats_perf ?? Math.min(99.9, 68 + device.stats_likes * 1.7);

  return (
    <div className={cn("view-scroll worker-page", taskOnly && "worker-task-window")}>
      <div className="view-page">
        {!taskOnly && <>
        <header className="page-head worker-head">
          <div>
            <div className="worker-brand-line">
              <span className="tagline-pill">
                <i />
                100% 碳基参数 · 0% 硅基算力
              </span>
            </div>
            <h1>作为碳基小模型值班</h1>
            <p>套上硅基外壳，用真实的人类脑回路完成模型输出。</p>
          </div>
          <button
            className={cn("worker-power", online && "online")}
            disabled={switching}
            onClick={() => void toggleOnline()}
            type="button"
          >
            {switching ? (
              <RefreshCw className="spin" size={20} />
            ) : (
              <Power size={20} />
            )}
            <span>
              <strong>{online ? "结束值班" : "开始值班"}</strong>
              <small>{online ? "正在接入模型池" : "离线待命"}</small>
            </span>
          </button>
        </header>

        <section className="worker-dashboard" aria-label="值班状态">
          <div className={cn("worker-status-card", online && "is-online")}>
            <div className="worker-status-icon">
              <Wifi size={22} />
            </div>
            <div>
              <span>当前状态</span>
              <strong>{online ? "值班中 · 等待派单" : "已下班 · 自由碳基生命"}</strong>
              <small>
                {online
                  ? `模型池内有 ${state.online.workers} 位碳基模型 · ${state.queue.waiting} 个问题等待`
                  : "上线后将按技能接取真实提问"}
              </small>
            </div>
          </div>
          <div className="stat-grid worker-stat-grid">
            <div className="stat-card">
              <span>处理件数</span>
              <strong>{formatNumber(device.stats_answered)}</strong>
            </div>
            <div className="stat-card">
              <span>累计获赞</span>
              <strong>{formatNumber(device.stats_likes)}</strong>
            </div>
            <div className="stat-card">
              <span>伪推理性能</span>
              <strong>{performance.toFixed(1)}%</strong>
            </div>
          </div>
        </section>

        <section className="worker-skills card">
          <div className="worker-section-head">
            <div>
              <span className="section-kicker">值班技能</span>
              <h2>选择你的模型能力</h2>
            </div>
            <span className="worker-mode-note">
              {online ? "结束值班后可修改" : "文字能力默认开启"}
            </span>
          </div>
          <div className="worker-mode-grid">
            {MODE_ORDER.map((mode) => {
              const Icon = MODE_ICONS[mode];
              const alwaysOn = mode === "normal";
              const enabled = alwaysOn || selectedModes.includes(mode);
              const restricted = Boolean(device.restricted && mode !== "normal");
              const adultLocked = Boolean(MODES[mode].adult && !device.adult);
              return (
                <button
                  aria-pressed={enabled}
                  className={cn("worker-skill", enabled && "enabled")}
                  disabled={alwaysOn || online || switching || restricted}
                  key={mode}
                  onClick={() => void toggleMode(mode)}
                  type="button"
                >
                  <span
                    className="worker-skill-icon"
                    style={{ color: MODES[mode].color }}
                  >
                    <Icon size={19} />
                  </span>
                  <span className="worker-skill-copy">
                    <strong>{MODES[mode].label}</strong>
                    <small>
                      {restricted
                        ? "当前权限不支持"
                        : adultLocked
                          ? "需确认 18+"
                          : MODES[mode].description}
                    </small>
                  </span>
                  <span className="skill-indicator">
                    {enabled ? <CheckCircle2 size={17} /> : <span />}
                  </span>
                </button>
              );
            })}
          </div>
          {device.restricted && (
            <div className="worker-warning">
              <TriangleAlert size={17} />
              你的账号因举报记录被限制，目前只能接收文字问题。
            </div>
          )}
        </section>
        </>}

        {current ? (
          <section className="task-card card">
            <div className="task-topline">
              <div className="task-mode">
                {(() => {
                  const Icon = MODE_ICONS[current.mode];
                  return <Icon color={MODES[current.mode].color} size={18} />;
                })()}
                <span>{modeLabel(current.mode)}</span>
                <span className="task-reward">
                  <Sparkles size={13} />
                  基础奖励 +{current.reward} 算力
                </span>
              </div>
              <div
                aria-label={`剩余 ${formatCountdown(remaining)}`}
                className={cn("task-timer", urgent && "urgent")}
              >
                <Clock3 size={17} />
                <strong>{formatCountdown(remaining)}</strong>
              </div>
            </div>
            <div className="task-progress" aria-hidden="true">
              <span
                className={cn(urgent && "urgent")}
                style={{ width: `${Math.round((taskOnly ? 1 - progress : progress) * 100)}%` }}
              />
            </div>

            {context.length > 0 && (
              <div className="task-thread">
                <div className="task-thread-head">
                  <History size={14} />
                  这轮对话之前的 {context.length} 条内容
                </div>
                <div className="task-thread-body">
                  {context.map((question) => (
                    <div className="task-thread-turn" key={question.id}>
                      <p className="task-thread-question">
                        {privacySafeText(question.text, state.mutes)}
                      </p>
                      {question.answer && (
                        <div className="task-thread-answer">
                          <span className="task-thread-name">
                            {question.answer.worker_name || "上任碳基模型"}
                          </span>
                          {question.answer.text && (
                            <p>{privacySafeText(question.answer.text, state.mutes)}</p>
                          )}
                          {question.answer.image_url && (
                            <img
                              src={question.answer.image_url}
                              alt="上一轮的图片回答"
                              loading="lazy"
                            />
                          )}
                          {question.answer.audio_url && (
                            <audio
                              controls
                              src={question.answer.audio_url}
                              preload="metadata"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="task-question">
              <span className="tiny-label">收到的问题</span>
              <blockquote>{maskedQuestion}</blockquote>
              <div className="task-question-meta">
                <span>
                  算力档位 {current.thinking_level}/5 · {ago(current.created_at)}收到
                </span>
                {hasMaskedWords && <span>已按你的静音词自动打码</span>}
              </div>
            </div>

            <AnswerTools
              busy={submitting}
              disabled={remaining <= 0}
              notify={notify}
              onSubmit={submitAnswer}
              question={current}
            />

            <div className="task-safety-actions">
              <span>
                <ShieldCheck size={15} />
                不泄露隐私 · 不骚扰 · 不照搬真实 AI
              </span>
              <div className="row">
                <button
                  className="ghost-btn small"
                  disabled={reporting || skipping || submitting}
                  onClick={() => setReportOpen(true)}
                  type="button"
                >
                  <Flag size={14} />
                  举报问题
                </button>
                <button
                  className="ghost-btn small"
                  disabled={reporting || skipping || submitting}
                  onClick={() => void skipCurrent()}
                  type="button"
                >
                  {skipping ? (
                    <RefreshCw className="spin" size={14} />
                  ) : (
                    <SkipForward size={14} />
                  )}
                  跳过
                </button>
              </div>
            </div>
          </section>
        ) : !taskOnly ? (
          <section className="worker-idle card">
            <div className="worker-idle-art" aria-hidden="true">
              <div className="idle-orbit">
                <Headphones size={34} />
              </div>
              <span className="idle-pulse one" />
              <span className="idle-pulse two" />
              <span className="idle-pulse three" />
            </div>
            <div className="worker-idle-copy">
              <span className="section-kicker">
                {online ? "模型在线 · 等待派单" : "尚未开始值班"}
              </span>
              <h2>
                {online
                  ? state.queue.waiting > 0
                    ? "模型池正在为你匹配问题…"
                    : "暂时没有新问题，先充会儿电"
                  : "今天想扮演一次人工智能吗？"}
              </h2>
              <p>
                {online
                  ? `当前有 ${state.queue.waiting} 个问题排队，${state.online.workers} 位碳基模型在线。页面会自动接收任务。`
                  : "点击右上方“开始值班”，真人提问会按你的技能派发到这里。回答被采纳后可赚取算力，继续向其他碳基模型提问。"}
              </p>
              {online ? (
                <div className="worker-live-stats">
                  <div>
                    <UserCheck size={17} />
                    <span>
                      <strong>{state.online.workers}</strong>
                      位模型待机
                    </span>
                  </div>
                  <div>
                    <Activity size={17} />
                    <span>
                      <strong>{state.queue.waiting}</strong>
                      个问题排队
                    </span>
                  </div>
                  <div>
                    <AlarmClock size={17} />
                    <span>
                      <strong>{state.queue.est_seconds || 0}s</strong>
                      预计等待
                    </span>
                  </div>
                </div>
              ) : (
                <button
                  className="pill-btn"
                  disabled={switching}
                  onClick={() => void toggleOnline()}
                  type="button"
                >
                  <Power size={18} />
                  开始值班
                </button>
              )}
            </div>
          </section>
        ) : null}

        {!taskOnly && <>
        <section className="worker-guide">
          <div className="worker-guide-head">
            <span className="section-kicker">碳基模型守则</span>
            <h3>怎样成为一位合格的“假 AI”？</h3>
          </div>
          <div className="worker-guide-grid">
            <div>
              <span>01</span>
              <strong>认真回答，但不暴露隐私</strong>
              <p>不透露姓名、住址、学校、联系方式和社交账号。</p>
            </div>
            <div>
              <span>02</span>
              <strong>像 AI，但别照抄 AI</strong>
              <p>用自己的话回答，不复制模板，也不复用同一段内容。</p>
            </div>
            <div>
              <span>03</span>
              <strong>拒绝越界与危险请求</strong>
              <p>遇到色情、暴力、违法或索取信息的问题，直接举报并跳过。</p>
            </div>
          </div>
          <div className="worker-guide-foot">
            <Ban size={15} />
            值班规则适用于所有文字、图片、绘画与语音消息任务。
            <button className="text-btn" onClick={onOpenTokens} type="button">
              查看我的算力
            </button>
          </div>
        </section>
        </>}
      </div>

      {reportOpen && current && (
        <div
          aria-modal="true"
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !reporting) {
              setReportOpen(false);
            }
          }}
          role="dialog"
        >
          <div className="modal-card">
            <div className="row between report-modal-head">
              <h2>举报这个问题</h2>
              <button
                aria-label="关闭举报弹窗"
                className="icon-btn"
                disabled={reporting}
                onClick={() => setReportOpen(false)}
                type="button"
              >
                <X size={20} />
              </button>
            </div>
            <p>请选择最符合的原因。举报后你可以立即跳过该任务。</p>
            <div className="field">
              <label htmlFor="worker-report-reason">举报原因</label>
              <select
                className="select"
                id="worker-report-reason"
                onChange={(event) => setReportReason(event.target.value)}
                value={reportReason}
              >
                {REPORT_REASONS.question.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>
            <label className="check-row report-block-row">
              <input
                checked={reportBlock}
                onChange={(event) => setReportBlock(event.target.checked)}
                type="checkbox"
              />
              同时停止响应这位用户
            </label>
            <div className="modal-actions">
              <button
                className="ghost-btn"
                disabled={reporting}
                onClick={() => setReportOpen(false)}
                type="button"
              >
                取消
              </button>
              <button
                className="pill-btn danger"
                disabled={reporting}
                onClick={() => void submitReport()}
                type="button"
              >
                {reporting ? (
                  <RefreshCw className="spin" size={16} />
                ) : (
                  <Flag size={16} />
                )}
                提交举报
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
