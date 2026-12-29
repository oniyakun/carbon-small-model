"use client";

import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Flag,
  Image as ImageIcon,
  LoaderCircle,
  MessageSquareText,
  Mic,
  PenLine,
  Power,
  ShieldCheck,
  SkipForward,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { SPRING } from "@/lib/motion";
import { MODES, MODE_ORDER, REPORT_REASONS, type Mode } from "@/lib/config";
import type { AppState, QuestionRecord } from "@/lib/types";
import { cn, formatNumber, formatTime } from "@/lib/utils";
import { AnswerImage, AnswerTools, type AnswerSubmission } from "./AnswerTools";
import { PageIntro } from "./SecondaryUi";
import { Modal } from "./Ui";
import "./worker.css";

interface WorkerViewProps {
  state: AppState;
  act: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  refresh: () => Promise<void>;
  notify: (message: string, type?: "ok" | "error") => void;
  onOpenTokens: () => void;
  onOpenTask?: () => void;
  taskOnly?: boolean;
  taskVisible?: boolean;
}

const SKILLS = {
  normal: { Icon: MessageSquareText, hint: "用文字回答，默认开启" },
  photo: { Icon: ImageIcon, hint: "拍照或从相册选择图片" },
  draw: { Icon: PenLine, hint: "在画布上自由绘制" },
  voice: { Icon: Mic, hint: "录制最多 30 秒的语音" },
};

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
  const minutes = String(Math.floor(clamped / 60)).padStart(2, "0");
  return minutes + ":" + String(clamped % 60).padStart(2, "0");
}

export function WorkerView(props: WorkerViewProps) {
  const current = props.state.worker.current_question;
  if (props.taskOnly) {
    return current && <WorkerTask key={current.id} {...props} current={current} />;
  }
  return <WorkerDesk {...props} />;
}

function WorkerDesk({ state, act, notify, onOpenTask, onOpenTokens }: WorkerViewProps) {
  const { device, worker, queue } = state;
  const { online, current_question: current } = worker;
  const [switching, setSwitching] = useState(false);
  const [confirmation, setConfirmation] = useState<Mode | "online" | "leave" | null>(null);
  const modes: Mode[] = device.restricted ? ["normal"] : worker.modes;
  const needsAge = (mode: Mode) => MODES[mode].adult && !device.adult;
  const modesEnabled = (mode: Mode) => mode === "normal" || modes.includes(mode);

  async function change(choice: Mode | "online" | "leave", confirmed = false) {
    if (switching) return;
    const isMode = choice !== "online" && choice !== "leave";
    const enabling = isMode && !modesEnabled(choice);
    const requiresAge = choice === "online" ? modes.some(needsAge) : enabling && needsAge(choice);
    if (!confirmed && (requiresAge || (choice === "leave" && current))) {
      setConfirmation(choice);
      return;
    }
    const next = !isMode ? modes : enabling
      ? [...modes, choice]
      : modes.filter((mode) => mode !== choice);
    setSwitching(true);
    try {
      if (requiresAge) await act("set_adult");
      await act("toggle_worker", { online: choice === "online", modes: next });
      if (!isMode) notify(choice === "online" ? "已开始值班" : "已结束值班");
      setConfirmation(null);
    } catch {
      // The shell displays the server error, keeping the saved selection intact.
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="view-scroll worker-page">
      <main className="view-page sec-page worker-desk">
        <PageIntro
          title="模型值班"
          description="轮到你值班了。用自己的话，回答另一个人的问题。"
          actions={
            <button
              className={cn("worker-power", online ? "ghost-btn" : "pill-btn")}
              disabled={switching}
              onClick={() => void change(online ? "leave" : "online")}
              type="button"
            >
              {switching ? <LoaderCircle className="worker-spin" size={16} /> : <Power size={16} />}
              {online ? "结束值班" : "开始值班"}
            </button>
          }
        />

        <div className={cn("worker-presence", online && "is-online")}>
          <div role="status">
            <strong><i aria-hidden="true" />{current ? "有问题待回答" : online ? "正在等待新问题" : "未值班"}</strong>
            <p>
              {current
                ? MODES[current.mode].shortLabel + " · " + privacySafeText(current.text, state.mutes)
                : online
                  ? `${state.online.workers} 人值班 · ${queue.waiting} 个问题排队${queue.est_seconds > 0 ? " · 预计等待 " + queue.est_seconds + " 秒" : ""}`
                  : "开始值班后，请保持页面在前台。新问题会自动弹出，回答后可获得算力。"}
            </p>
          </div>
          {current && <button className="pill-btn small" onClick={onOpenTask}>继续回答</button>}
        </div>

        <section className="worker-section">
          <div className="worker-section-head">
            <h2>回答方式</h2>
            <span>{online ? "下班后可调整" : "可多选"}</span>
          </div>
          <div className="worker-mode-grid">
            {MODE_ORDER.map((mode) => {
              const { Icon, hint } = SKILLS[mode];
              const restricted = device.restricted && mode !== "normal";
              const enabled = modesEnabled(mode);
              return (
                <button
                  aria-pressed={enabled}
                  className={cn("worker-skill", enabled && "enabled")}
                  disabled={mode === "normal" || online || switching || restricted}
                  key={mode}
                  onClick={() => void change(mode)}
                  type="button"
                >
                  <Icon size={18} aria-hidden="true" />
                  <span className="worker-skill-copy">
                    <strong>{MODES[mode].shortLabel}</strong>
                    <small>{restricted ? "当前不可用" : needsAge(mode) ? "需确认年满 18 周岁" : hint}</small>
                  </span>
                  <span className="skill-indicator" aria-hidden="true">
                    <AnimatePresence initial={false}>
                      {enabled && (
                        <motion.span initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.65, opacity: 0, transition: { duration: 0.12 } }}
                          transition={SPRING.snappy}>
                          <Check size={13} strokeWidth={3} />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </span>
                </button>
              );
            })}
          </div>
          {device.restricted && <p>受举报记录影响，你目前只能接收文字问题。</p>}
        </section>

        <section className="worker-section">
          <div className="worker-section-head">
            <h2>值班记录</h2>
            <button onClick={onOpenTokens} type="button">我的算力 <ArrowUpRight size={15} /></button>
          </div>
          <dl className="worker-totals">
            <div><dt>累计回答</dt><dd>{formatNumber(device.stats_answered)}</dd></div>
            <div><dt>获得点赞</dt><dd>{formatNumber(device.stats_likes)}</dd></div>
            <div><dt>模型表现</dt><dd>{device.stats_perf == null ? "—" : device.stats_perf.toFixed(1) + "%"}</dd></div>
          </dl>
        </section>
        <details className="worker-guide">
          <summary><ShieldCheck size={17} />值班须知<ChevronDown size={16} /></summary>
          <ul>
            <li>用自己的话回答，不复制其他 AI 的回复。</li>
            <li>请保护隐私，避免透露真实姓名、住址、学校和联系方式。</li>
            <li>遇到骚扰、违法或索取隐私的请求，请举报并跳过。</li>
          </ul>
        </details>
      </main>
      <Modal
        open={confirmation !== null}
        title={confirmation === "leave" ? "结束值班？" : "确认年龄"}
        className="worker-dialog"
        dismissible={!switching}
        onClose={() => setConfirmation(null)}
      >
        <p>{confirmation === "leave"
          ? "当前问题将转交给其他值班员，未提交的回答会被清除。"
          : "图片和语音回答仅限年满 18 周岁的用户开启。确认后，下次无需重复确认。"}</p>
        <div className="modal-actions">
          <button type="button" className="ghost-btn" disabled={switching} onClick={() => setConfirmation(null)}>取消</button>
          <button type="button" className="pill-btn" disabled={switching} onClick={() => confirmation && void change(confirmation, true)}>
            {confirmation === "leave" ? "结束值班" : "我已满 18 周岁"}
          </button>
        </div>
      </Modal>
    </div>
  );
}

function WorkerTask({
  state, act, refresh, notify, current, taskVisible = true,
}: WorkerViewProps & { current: QuestionRecord }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"answer" | "report" | "skip" | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS.question[0]);
  const [reportBlock, setReportBlock] = useState(false);
  const timeline = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const deadline = Date.parse(current.deadline ?? "");
  const start = Date.parse(current.assigned_at ?? current.created_at);
  const remaining = Number.isFinite(deadline) ? Math.max(0, (deadline - now) / 1000) : 0;
  const fraction = deadline > start ? Math.min(1, remaining * 1000 / (deadline - start)) : 0;
  const expired = remaining <= 0;
  const { Icon } = SKILLS[current.mode];
  const question = privacySafeText(current.text, state.mutes);
  const context = state.worker.context ?? [];

  useEffect(() => {
    if (expired) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [expired]);

  useEffect(() => {
    if (!expired || busy || document.hidden) return;
    void refresh();
  }, [expired, busy, refresh]);

  useEffect(() => {
    const el = timeline.current;
    if (!el) return;
    if (!taskVisible) {
      el.querySelectorAll("audio").forEach((audio) => audio.pause());
      return;
    }
    followLatest.current = true;
    el.scrollTop = el.scrollHeight;
    const observer = new ResizeObserver(() => {
      if (followLatest.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    el.querySelectorAll(".task-thread-turn").forEach((turn) => observer.observe(turn));
    return () => observer.disconnect();
  }, [taskVisible, context.length]);

  async function submitAnswer(payload: AnswerSubmission) {
    if (busy || expired || Date.now() >= deadline) return;
    setBusy("answer");
    try {
      await act("answer", { questionId: current.id, ...payload });
      notify("回答已发送，奖励已到账");
    } catch {
      // Preserve the answer on failure. The shell shows the actionable error.
    } finally {
      setBusy(null);
    }
  }

  async function skip(report: boolean) {
    if (busy || expired) return;
    setBusy(report ? "report" : "skip");
    try {
      if (report) {
        await act("report_question", { questionId: current.id, reason: reportReason, block: reportBlock });
        setReportOpen(false);
        notify(reportBlock ? "已举报并屏蔽该用户" : "举报已提交");
      }
      if (Date.now() < deadline) {
        await act("skip_job", { questionId: current.id });
        if (!report) notify("已跳过当前问题");
      }
    } catch {
      // The shell displays the server error.
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="worker-task-window">
      <div className="task-topline">
        <div className="task-mode">
          <Icon size={16} />
          <strong>{MODES[current.mode].shortLabel}回答</strong>
          <span>+{current.reward} 算力</span>
        </div>
        <div role="timer" aria-label="剩余时间" className={cn("task-timer", remaining <= 10 && "urgent")}>
          <Clock3 size={15} />
          {expired ? "已超时" : formatCountdown(remaining)}
        </div>
        <div className="task-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${fraction})` }} />
        </div>
      </div>
      <div className="task-scroll">
        <div
          className="task-thread"
          ref={timeline}
          role="region"
          aria-label="对话内容"
          tabIndex={0}
          onScroll={({ currentTarget }) => {
            followLatest.current = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop < 16;
          }}
        >
          {context.map((turn) => (
            <div className="task-thread-turn" key={turn.id}>
              <p className="task-thread-question">{privacySafeText(turn.text, state.mutes)}</p>
              {turn.answer && (
                <div className="task-thread-answer">
                  <span>{turn.answer.worker_name || "碳基小模型"}</span>
                  {turn.answer.text && <p>{privacySafeText(turn.answer.text, state.mutes)}</p>}
                  {turn.answer.image_url && <AnswerImage src={turn.answer.image_url} alt="上轮回答图片" blur={turn.answer.blur} />}
                  {turn.answer.audio_url && <audio controls preload="none" src={turn.answer.audio_url} />}
                </div>
              )}
            </div>
          ))}
          {context.length > 0 && <div className="task-thread-divider">当前问题</div>}
          <blockquote className="task-thread-question">{question}</blockquote>
          <div className="task-question-meta">
            {question !== current.text && "已过滤屏蔽词 · "}算力档位 {current.thinking_level} · {formatTime(current.created_at)}
          </div>
        </div>

        <div className="task-controls">
          <button disabled={Boolean(busy) || expired} type="button" onClick={() => setReportOpen(true)}>
            <Flag size={15} />举报问题
          </button>
          <button disabled={Boolean(busy) || expired} type="button" onClick={() => void skip(false)}>
            {busy === "skip" ? <LoaderCircle className="worker-spin" size={15} /> : <SkipForward size={15} />}跳过
          </button>
        </div>
        {expired ? (
          <p className="task-expired" role="status">{busy === "answer" ? "正在提交回答…" : "本题已超时，正在更新值班状态…"}</p>
        ) : (
          <AnswerTools
            question={current}
            busy={busy === "answer"}
            disabled={!!busy || !taskVisible || reportOpen}
            notify={notify}
            onSubmit={submitAnswer}
          />
        )}
      </div>
      <Modal
        open={taskVisible && reportOpen && !expired}
        title="举报问题"
        className="worker-dialog"
        dismissible={!busy}
        onClose={() => setReportOpen(false)}
      >
        <p>提交后将跳过当前问题。</p>
        <label className="worker-report-reason">
          举报原因
          <select disabled={!!busy} onChange={(event) => setReportReason(event.target.value)} value={reportReason}>
            {REPORT_REASONS.question.map((reason) => <option key={reason}>{reason}</option>)}
          </select>
        </label>
        <label className="worker-checkbox">
          <input type="checkbox" checked={reportBlock} disabled={!!busy} onChange={(event) => setReportBlock(event.target.checked)} />
          不再接收这位用户的问题
        </label>
        <div className="modal-actions">
          <button className="ghost-btn" disabled={!!busy} onClick={() => setReportOpen(false)} type="button">取消</button>
          <button className="pill-btn danger" disabled={!!busy} onClick={() => void skip(true)} type="button">
            {busy ? "提交中…" : "举报并跳过"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
