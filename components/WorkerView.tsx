"use client";

import {
  ArrowUpRight,
  ArrowUp,
  ChevronDown,
  Clock3,
  Flag,
  LoaderCircle,
  MessageSquareText,
  Coffee,
  Moon,
  ShieldCheck,
  SkipForward,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PRICES, REPORT_REASONS, thinkingLabel } from "@/lib/config";
import type { AppState, QuestionRecord } from "@/lib/types";
import { cn, formatNumber, formatTime } from "@/lib/utils";
import { prepareJobSound } from "@/lib/job-alert";
import { AnswerImage, type AnswerSubmission } from "./AnswerTools";
import { AttachmentPreview, LockedMessage, MediaButtons, MessageTextarea, PromptMedia } from "./MessageTools";
import { preferenceText, promptCaption, type Attachment } from "@/lib/messages";
import { WorkBreak } from "./WorkBreak";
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
  handingIn?: boolean;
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

function WorkerDesk({ state, act, onOpenTask, onOpenTokens, handingIn }: WorkerViewProps) {
  const { device, worker, queue } = state;
  const { online, current_question: current } = worker;
  const autoEnded = !online && worker.timeout_streak === 2;
  const [confirmation, setConfirmation] = useState(false);

  async function change(confirmed = false) {
    if (handingIn) return;
    if (!confirmed && online && current) {
      setConfirmation(true);
      return;
    }
    setConfirmation(false);
    if (!online) prepareJobSound();
    try {
      await act("toggle_worker", { online: !online });
    } catch {
      // The shared optimistic state restores the desk and notifies the user.
    }
  }

  return (
    <div className="view-scroll worker-page">
      <main className="view-page sec-page worker-desk">
        <section className={cn("worker-presence", online && "is-online")}>
          <div className="desk-intro">
            <h1>{autoEnded ? "已自动下班" : !online ? "准备好上班了吗？" : handingIn ? "正在交接…" : current ? "来题啦！" : "上班中，等题来！"}</h1>
            <p role="status">
              {autoEnded ? "连续两题超时，题目已交还。准备好就再来上班吧！"
                : !online ? "收到问题后，你可以打字、发图或录一段语音。"
                : handingIn ? "稍等一下，正在同步这道题。"
                : current ? privacySafeText(current.text, state.mutes)
                : worker.timeout_streak === 1 ? "刚才错过一题，下题再超时就会自动下班。"
                : `现在有 ${state.online.workers} 人上班，${queue.waiting} 个问题排队。新题会自动弹出。`}
            </p>
            <div className="shift-actions">
              {current && !handingIn && online && (
                <button className="pill-btn" onClick={onOpenTask}>继续回答</button>
              )}
              <button className={cn("worker-power", online ? "ghost-btn" : "pill-btn")}
                disabled={handingIn} onClick={() => void change()} type="button">
                {online ? <Moon size={16} /> : <Coffee size={17} />}
                {online ? "下班休息" : "开始上班！"}
              </button>
            </div>
          </div>
          <WorkBreak online={online} />
        </section>

        {device.restricted && <p className="sec-muted-note">当前账号仅可收发文字。</p>}

        <section className="worker-section">
          <div className="worker-section-head">
            <h2>答题记录</h2>
            <button onClick={onOpenTokens} type="button">我的算力 <ArrowUpRight size={15} /></button>
          </div>
          <dl className="worker-totals">
            <div><dt>累计回答</dt><dd>{formatNumber(device.stats_answered)}</dd></div>
            <div><dt>获得点赞</dt><dd>{formatNumber(device.stats_likes)}</dd></div>
            <div><dt>被喜欢</dt><dd>{formatNumber(state.favoriteCount ?? 0)}<span className="favorite-people">人</span></dd></div>
            <div><dt>模型表现</dt><dd>{device.stats_perf == null ? "—" : device.stats_perf.toFixed(1) + "%"}</dd></div>
          </dl>
        </section>
        <details className="worker-guide" open>
          <summary><ShieldCheck size={17} />上班须知<ChevronDown size={16} /></summary>
          <ul>
            <li>上班后可以切到其他标签页。来题时会响一声，标签页标题也会闪动。</li>
            <li>连续两题超时会自动下班。及时回答或主动跳过，计数就清零。</li>
            <li>离开前记得点「下班休息」。浏览器静音或冻结后台标签页时，提醒可能会迟到。</li>
            <li>回复偏好只是对方的心愿，怎么回答由你决定。</li>
            <li>用自己的话回答，不复制其他 AI 的回复。</li>
            <li>请保护隐私，避免透露真实姓名、住址、学校和联系方式。</li>
            <li>遇到骚扰、违法或索取隐私的请求，请举报并跳过。</li>
          </ul>
        </details>
      </main>
      <Modal
        open={confirmation}
        title="要下班了吗？"
        className="worker-dialog"
        onClose={() => setConfirmation(false)}
      >
        <p>这道题会交给别人，没发出去的回答会被清除。</p>
        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={() => setConfirmation(false)}>取消</button>
          <button type="button" className="pill-btn" onClick={() => void change(true)}>
            确认下班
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
  const [text, setText] = useState("");
  const [file, setFile] = useState<Attachment>();
  const [pasting, setPasting] = useState(false);
  const question = privacySafeText(promptCaption(current), state.mutes);
  const disabled = !!busy || !taskVisible || reportOpen;
  const canSend = !disabled && !pasting && (!!text.trim() || !!file);
  const context = state.worker.context ?? [];

  useEffect(() => {
    if (expired) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [expired]);

  useEffect(() => {
    if (!expired || busy) return;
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
      notify(`回答已送达，赚到 ${current.reward} 算力！`);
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
          <MessageSquareText size={16} />
          <strong>{preferenceText(current, true)}</strong>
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
          {context.map((turn) => {
            const mine = turn.answer?.worker_device_id === state.device.id;
            const answerText = turn.answer?.text || turn.answer?.speech_text;
            return (
              <div className="task-thread-turn" key={turn.id}>
                <PromptMedia message={turn} conceal />
                {promptCaption(turn) && <p className="task-thread-question">{privacySafeText(promptCaption(turn), state.mutes)}</p>}
                {turn.answer && (
                  <div className="task-thread-answer" data-mine={mine}>
                    <span>{mine ? "我的回答" : turn.answer.worker_name || "碳基小模型"}</span>
                    {answerText && <p>{privacySafeText(answerText, state.mutes)}</p>}
                    {turn.answer.media_locked && <LockedMessage />}
                    {turn.answer.image_url && <AnswerImage src={turn.answer.image_url} alt="上轮回答图片" blur={turn.answer.blur} />}
                    {turn.answer.audio_url && <audio controls preload="none" src={turn.answer.audio_url} />}
                  </div>
                )}
              </div>
            );
          })}
          {context.length > 0 && <div className="task-thread-divider">当前问题</div>}
          <PromptMedia message={current} conceal />
          {question && <blockquote className="task-thread-question">{question}</blockquote>}
          <div className="task-question-meta">
            {question !== promptCaption(current) && "已过滤屏蔽词 · "}思考强度 · {thinkingLabel(current.thinking_level)} · {formatTime(current.created_at)}
          </div>
          {state.worker.timeout_streak === 1 && !expired &&
            <p className="task-timeout-note">上一题已超时，这题再超时就会自动下班。</p>}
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
          <p className="task-expired" role="status">{busy === "answer" ? "正在提交回答…" : "本题已超时，正在同步工位…"}</p>
        ) : (
          <form className="answer-tool answer-text-tool" onSubmit={event => {
            event.preventDefault();
            if (canSend) void submitAnswer({ ...file, text: text.trim() });
          }}>
            <AttachmentPreview file={file} disabled={disabled} remove={() => setFile(undefined)} />
            <MessageTextarea device={state.device} act={act} notify={notify} file={file} setFile={setFile} onPasting={setPasting}
              aria-label="文字回答" className="worker-answer-input" disabled={disabled} rows={2}
              maxLength={200} placeholder={file ? "补充一句话（选填）" : "输入你的回答…"} value={text}
              onChange={event => {
                const input = event.currentTarget;
                setText(input.value);
                input.style.height = "auto";
                input.style.height = input.scrollHeight + "px";
              }}
              onKeyDown={event => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing ||
                    event.nativeEvent.keyCode === 229 || window.matchMedia("(pointer: coarse)").matches) return;
                event.preventDefault();
                if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit();
              }} />
            <div className="answer-tool-actions">
              <MediaButtons device={state.device} act={act} notify={notify} setFile={setFile}
                remaining={remaining} disabled={disabled || pasting} worker />
              {file?.voiceEffect ? <span className="tiny-counter">变声消耗 {PRICES.voiceEffect} 算力</span>
                : <span className="tool-hint">请勿透露个人信息</span>}
              <span className="tiny-counter">{text.length}/200</span>
              <button className="worker-send" title="发送回答" aria-label="发送回答" disabled={!canSend} type="submit">
                {busy === "answer" || pasting ? <LoaderCircle className="worker-spin" size={18} /> : <ArrowUp size={20} />}
              </button>
            </div>
          </form>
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
