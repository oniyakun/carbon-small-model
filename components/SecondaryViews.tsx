"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell, Brain, Check, ChevronRight, GraduationCap, Heart, Inbox, Layers, LockKeyhole,
  MessageCircle, RefreshCw, Search, Shield, Star, Trophy, UserRound,
} from "lucide-react";
import { MODEL_TITLES, modelTitle, nextModelTitle, MODE_ORDER, MODES, PRICES } from "@/lib/config";
import type { AppState, FollowUp, ViewName } from "@/lib/types";
import { ledgerLabels } from "@/lib/ledger";
import { ago, formatDate, formatNumber, getFollowUp } from "@/lib/utils";
import { ConfirmDialog, EmptyState, Loading, PageIntro, SearchBox, usePageAction, type PageProps } from "./SecondaryUi";
import { Choice } from "./Motion";
import "./secondary.css";

export { ProjectsView } from "./ProjectsView";
export { SettingsView } from "./SettingsView";
export type { Act } from "./SecondaryUi";

const rankingModes = ["total", ...MODE_ORDER] as const;

interface RankingEntry {
  rank: number | null;
  id: string;
  name: string;
  mv: number;
  up: number;
  answered: number;
  superCount: number;
  score: number;
  me: boolean;
}

interface RankingResult {
  list: RankingEntry[];
  mine: RankingEntry;
}

export function RankingView({ state, act }: Pick<PageProps, "state" | "act">) {
  const [period, setPeriod] = useState<"week" | "all">("week");
  const [mode, setMode] = useState<(typeof rankingModes)[number]>("total");
  const [result, setResult] = useState<RankingResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      void act("ranking", { period, mode }).then((data) => {
        if (!cancelled) setResult(data as RankingResult);
      }).catch((reason) => {
        if (!cancelled) setError(reason.message || "请稍后重试");
      }).finally(() => {
        if (!cancelled) setLoading(false);
      });
    });
    return () => { cancelled = true; };
  }, [act, period, mode, retry]);

  function load(nextPeriod = period, nextMode = mode) {
    setPeriod(nextPeriod);
    setMode(nextMode);
    setLoading(true);
    setError("");
    if (nextPeriod === period && nextMode === mode) setRetry((value) => value + 1);
  }

  const { device } = state;

  return (
    <section className="view-page sec-page">
      <PageIntro title="答题榜" description="答一题得 1 分，收获一个赞加 3 分，超级赞加 5 分。" />
      <dl className="sec-stats">
        <div><dt>累计回答</dt><dd>{formatNumber(device.stats_answered)}</dd></div>
        <div><dt>累计获赞</dt><dd>{formatNumber(device.stats_likes)}</dd></div>
        <div><dt>模型表现</dt><dd>{device.stats_perf == null ? "—" : device.stats_perf + "%"}</dd></div>
      </dl>
      <div className="sec-toolbar">
        <div className="segmented" role="group" aria-label="榜单周期">
          <Choice group="榜单周期" type="button" aria-pressed={period === "week"} onClick={() => period !== "week" && load("week")}>近 7 天</Choice>
          <Choice group="榜单周期" type="button" aria-pressed={period === "all"} onClick={() => period !== "all" && load("all")}>总榜</Choice>
        </div>
        <div className="sec-mode-pills" role="group" aria-label="榜单模式">
          {rankingModes.map((item) => (
            <Choice group="榜单模式" key={item} type="button" aria-pressed={mode === item}
              onClick={() => mode !== item && load(period, item)}>
              {item === "total" ? "综合" : MODES[item].shortLabel}
            </Choice>
          ))}
        </div>
      </div>
      {loading ? <Loading>正在读取榜单…</Loading>
        : error ? <EmptyState icon={<RefreshCw size={24} />} title="榜单加载失败" text={error}
          action={<button type="button" className="ghost-btn small" onClick={() => load()}>重试</button>} />
        : !result?.list.length ? <EmptyState icon={<Trophy size={24} />} title="暂时无人上榜"
          text="答完第一题，就有机会上榜啦。" />
        : <>
          <div className="sec-rank-row sec-rank-heading">
            <span>排名</span><span>碳基小模型</span><span>回答</span><span>获赞</span><span>超级赞</span><span>得分</span>
          </div>
          {result.list.map((entry) => (
            <div key={entry.id} className={`sec-rank-row${entry.me ? " me" : ""}`}>
              <span>{entry.rank}</span>
              <div><strong>{entry.name}{entry.me && "（我）"}</strong><small>{modelTitle(entry.mv).name}</small></div>
              <span>{entry.answered}</span><span>{entry.up}</span><span>{entry.superCount}</span>
              <strong>{entry.score}</strong>
            </div>
          ))}
          <div className="sec-my-rank">
            <strong>{result.mine.rank ? `我排在第 ${result.mine.rank} 名` : "暂未进入前 50 名"}</strong>
            {result.mine.rank && <span>获赞 {result.mine.up} · {result.mine.score} 分</span>}
          </div>
        </>}
    </section>
  );
}


const prices = [
  ["超级赞", PRICES.superLike],
  ["语音变声", PRICES.voiceEffect],
  ["添加喜欢的小模型", PRICES.favoriteModel],
  ["旧对话另开话题", PRICES.newProjectThread],
  ["修改昵称", PRICES.rename],
];

function PigFace() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 10Q1 7 3 3Q7 3 9 6M15 6Q17 3 21 3Q23 7 20 10" />
      <path d="M2.5 13C2.5 8 7 5.5 12 5.5S21.5 8 21.5 13c0 5-3.7 7.5-9.5 7.5S2.5 18 2.5 13Z" />
      <path d="M7.2 11v.6m9.6-.6v.6M10.5 15.2v.6m3-.6v.6" />
      <rect x="7.8" y="12.8" width="8.4" height="5.4" rx="2.7" />
    </svg>
  );
}

const titleIcons = [UserRound, Brain, Layers, GraduationCap, PigFace] as const;

export function TokenView({ state, act, notify }: PageProps) {
  const { busy, run } = usePageAction({ act, notify });
  const [purchase, setPurchase] = useState<(typeof MODEL_TITLES)[number] | "boost" | null>(null);
  const { device } = state;
  const current = modelTitle(device.model_color);
  const next = nextModelTitle(device.model_level);
  const used = device.daily_date === new Date().toISOString().slice(0, 10) ? device.daily_multimodal_used : 0;
  const quota = device.daily_multimodal_limit;
  const upgrade = purchase === "boost" ? null : purchase;
  const cost = upgrade?.price ?? PRICES.dailyBoost;

  return (
    <section className="view-page sec-page token-page">
      <PageIntro title="我的算力" description="提问花算力，答题和收到超级赞都能赚算力。" />
      <dl className="sec-stats">
        <div><dt>可用算力</dt><dd>{formatNumber(device.credits)}</dd></div>
        <div><dt>今日附件额度已用</dt><dd>{used} <span>/ {quota}</span></dd></div>
      </dl>
      <section className="sec-panel">
        <h2>称号</h2>
        <p className="sec-field-hint">显示在侧栏和答题榜，解锁后免费切换。</p>
        <div className="title-list" role="group" aria-label="称号">
          {MODEL_TITLES.map(title => {
            const Icon = titleIcons[title.level];
            const selected = title === current;
            const unlocked = title.level <= device.model_level;
            const canBuy = title === next && device.credits >= title.price;
            return (
              <button key={title.level} type="button" className="title-row" data-level={title.level}
                aria-pressed={selected} disabled={selected || !!busy || (!unlocked && !canBuy)}
                onClick={() => {
                  if (unlocked) void run("set_model_color", { color: title.level });
                  else if (canBuy) setPurchase(title);
                }}>
                <span className="title-symbol" aria-hidden="true"><Icon size={20} /></span>
                <span className="title-copy">
                  <strong>{title.name}</strong>
                  <small>{title.description}</small>
                </span>
                <span className="title-state">
                  {selected ? <><Check size={19} aria-hidden /><span className="sr-only">使用中</span></>
                    : unlocked ? "切换"
                    : canBuy ? <span className="title-unlock">{title.price} 算力解锁</span>
                    : <><LockKeyhole size={13} aria-hidden />{title.price} 算力</>}
                </span>
              </button>
            );
          })}
        </div>
        {next && device.credits < next.price && <p className="sec-field-hint">
          再攒 {next.price - device.credits} 算力，就能解锁「{next.name}」。
        </p>}
      </section>
      <section className="sec-panel">
        <div className="sec-setting-row sec-form-row">
          <div>
            <h2>委托附件额度</h2>
            <p>图片、绘画和语音请求共享每日额度，今日还可使用 {Math.max(0, quota - used)} 次。</p>
          </div>
          <button type="button" className="ghost-btn small" disabled={!!busy || device.credits < PRICES.dailyBoost}
            onClick={() => setPurchase("boost")}>用 {PRICES.dailyBoost} 算力增加 10 次</button>
        </div>
        <progress value={Math.min(used, quota)} max={Math.max(1, quota)} aria-label="今日已用额度" />
        <details className="sec-prices">
          <summary>算力使用说明 <ChevronRight size={16} /></summary>
          <dl>{prices.map(([name, price]) => <div key={name}><dt>{name}</dt><dd>{price} 算力</dd></div>)}</dl>
        </details>
      </section>
      <section className="sec-panel">
        <h2>算力明细</h2>
        {!state.ledger.length ? <p className="sec-field-hint">还没有收支记录。</p>
          : state.ledger.map((entry) => (
            <div key={entry.id} className="sec-setting-row">
              <div>
                <strong>{ledgerLabels[entry.reason] || entry.reason.replaceAll("_", " ")}</strong>
                <p><time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time></p>
              </div>
              <span className={entry.delta > 0 ? "sec-income" : ""}>
                {entry.delta > 0 && "+"}{entry.delta}
              </span>
            </div>
          ))}
      </section>
      {purchase && <ConfirmDialog title={upgrade ? `解锁「${upgrade.name}」？` : "增加今日附件额度？"}
        label={upgrade ? "确认解锁" : "确认增加"} busy={!!busy}
        disabled={device.credits < cost || (!!upgrade && upgrade !== next)}
        onClose={() => setPurchase(null)}
        onConfirm={async () => {
          setPurchase(null);
          if (upgrade) await run("upgrade_model", { level: upgrade.level }, `已解锁「${upgrade.name}」`);
          else await run("boost", {}, "今天又能多回 10 次啦");
        }}>
        <p>将扣除 {cost} 算力，当前余额 {device.credits} 算力。
          {upgrade ? "解锁后会自动使用新称号。" : "增加的 10 次额度仅限今日使用。"}</p>
      </ConfirmDialog>}
    </section>
  );
}

export function NotificationsView({ state, act, notify, initialId, onFollowUp, onAnswer, onCommission }: PageProps & {
  initialId?: string | null;
  onFollowUp: (item: FollowUp) => void;
  onAnswer: (questionId: string, notificationId: string) => void;
  onCommission: (id: string, notice: string) => void;
}) {
  const { busy, run } = usePageAction({ act, notify });
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [appeal, setAppeal] = useState<{ id: string; reportId: string } | null>(null);
  const [appealText, setAppealText] = useState("");
  const target = useRef<HTMLElement>(null);
  const unread = state.notifications.filter((entry) => !entry.read_at);
  const list = unreadOnly ? unread : state.notifications;
  const submitted = new Set(state.notifications.filter((item) => item.kind.startsWith("appeal_"))
    .map((item) => item.data?.reportId));
  const reviewed = new Set(state.notifications.filter((item) => ["report_upheld", "report_dismissed"].includes(item.kind))
    .map((item) => item.data?.reportId));

  useEffect(() => {
    if (!initialId) return;
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: "center" });
  }, [initialId]);

  return (
    <section className="view-page sec-page">
      <PageIntro title="通知" actions={
        <button type="button" className="ghost-btn small" disabled={!!busy || !unread.length}
          onClick={() => void act("notif_read_all").catch(() => undefined)}>
          <Check size={15} /> 全部已读
        </button>
      } />
      <div className="sec-toolbar">
        <div className="segmented" role="group" aria-label="通知筛选">
          <Choice group="通知筛选" type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>
            全部 {state.notifications.length}
          </Choice>
          <Choice group="通知筛选" type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>
            未读 {unread.length}
          </Choice>
        </div>
      </div>
      {!list.length && <EmptyState icon={<Bell size={24} />}
        title={unreadOnly ? "没有未读通知" : "暂时没有通知"} text="收到回答、委托或喜欢时，会在这里提醒你。" />}
      {list.map((item) => {
        const followUp = getFollowUp(item);
        const answerQuestion = item.kind === "answer" ? item.data?.questionId : undefined;
        const commissionId = item.kind === "commission" && typeof item.data?.roomId === "string"
          ? "direct:" + item.data.roomId : item.data?.projectId;
        const destination = state.projects.find(chat => chat.id === commissionId);
        const reportId = item.data?.reportId;
        const reported = item.kind === "report_upheld" ||
          (["answer_reported", "question_reported", "project_reported"].includes(item.kind) && !reviewed.has(reportId));
        const Icon = reported ? Shield : item.kind.includes("super") ? Star :
          item.kind === "model_favorite" ? Heart : item.kind === "commission" || item.kind.startsWith("project_") ? Inbox : item.kind === "answer" || followUp ? MessageCircle : Bell;
        return (
          <article key={item.id} className="sec-notification" tabIndex={-1}
            ref={item.id === initialId ? target : null}>
            <Icon size={18} aria-hidden className={item.kind === "model_favorite" ? "notice-favorite" : undefined} />
            <div>
              <header>
                <h2>{item.title}{!item.read_at && <span className="sec-unread-dot" aria-label="未读" />}</h2>
                <time dateTime={item.created_at}>{formatDate(item.created_at)}</time>
              </header>
              {item.body && <p>{item.body}</p>}
              <div className="sec-reply-actions">
                {destination && <button type="button" className="view-follow-up" onClick={() => onCommission(destination.id, item.id)}>
                  {destination.role === "worker" ? "查看委托" : "查看对话"} <ChevronRight size={14} /></button>}
                {typeof answerQuestion === "string" && <button type="button" className="view-follow-up"
                  onClick={() => onAnswer(answerQuestion, item.id)}>查看回答 <ChevronRight size={14} /></button>}
                {followUp && <button type="button" className="view-follow-up"
                  onClick={() => onFollowUp(followUp)}>查看后续 <ChevronRight size={14} /></button>}
                {!item.read_at && <button type="button" disabled={!!busy}
                  onClick={() => void act("notif_read", { id: item.id }).catch(() => undefined)}>标为已读</button>}
                {reported && typeof reportId === "string" && (submitted.has(reportId)
                  ? <span>已申诉</span>
                  : <button type="button" disabled={!!busy} onClick={() => {
                    setAppealText("");
                    setAppeal({ id: item.id, reportId });
                  }}>提交申诉</button>)}
              </div>
            </div>
          </article>
        );
      })}
      {appeal && <ConfirmDialog title="提交申诉" label="提交申诉" busy={!!busy} disabled={appealText.trim().length < 3}
        onClose={() => setAppeal(null)}
        onConfirm={async () => {
          setAppeal(null);
          if (await run("appeal", { reportId: appeal.reportId, text: appealText.trim() }, "已提交申诉")) {
            await run("notif_read", { id: appeal.id });
          } else setAppeal(appeal);
        }}>
        <div className="field">
          <label htmlFor="appeal-text">申诉理由（3–200 字）</label>
          <textarea className="textarea" id="appeal-text" maxLength={200} rows={4} value={appealText}
            disabled={!!busy} placeholder="请说明需要重新审核的原因…" onChange={(event) => setAppealText(event.target.value)} />
          <span className="sec-field-hint">{appealText.length}/200</span>
        </div>
      </ConfirmDialog>}
    </section>
  );
}

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  const needle = query.toLowerCase();
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === needle ? (
          <mark key={`${part}-${index}`}>{part}</mark>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

export function SearchView({
  state,
  onNavigate,
}: {
  state: AppState;
  onNavigate: (
    view: ViewName,
    options?: { projectId?: string; questionId?: string; notificationId?: string },
  ) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const questions = useMemo(
    () =>
      needle
        ? state.questions.filter(
            (item) =>
              item.text.toLowerCase().includes(needle) ||
              item.answer?.text.toLowerCase().includes(needle) ||
              item.answer?.speech_text?.toLowerCase().includes(needle) ||
              item.answer?.worker_name?.toLowerCase().includes(needle),
          )
        : [],
    [needle, state.questions],
  );
  const projects = useMemo(
    () =>
      needle
        ? state.projects.filter(
            (item) =>
              item.title.toLowerCase().includes(needle) ||
              item.last_text.toLowerCase().includes(needle) ||
              item.partner_name.toLowerCase().includes(needle),
          )
        : [],
    [needle, state.projects],
  );
  const notifications = useMemo(
    () =>
      needle
        ? state.notifications.filter(
            (item) =>
              item.title.toLowerCase().includes(needle) ||
              item.body.toLowerCase().includes(needle),
          )
        : [],
    [needle, state.notifications],
  );
  const total = questions.length + projects.length + notifications.length;

  return (
    <section className="view-page sec-page">
      <PageIntro title="搜索" />
      <SearchBox query={query} onChange={setQuery} placeholder="搜索对话、委托和通知" autoFocus />
      {!needle ? (
        <section className="sec-result-group">
          <h2>最近对话</h2>
          {state.questions.length ? state.questions
            .filter((question, index, all) => all.findIndex((item) => item.room_id === question.room_id) === index)
            .slice(0, 6).map((item) => (
              <button type="button" className="sec-result-card" key={item.id}
                onClick={() => onNavigate("ask", { questionId: item.id })}>
                <MessageCircle size={18} /><span><strong>{item.text}</strong></span>
                <time>{formatDate(item.created_at)}</time><ChevronRight size={17} />
              </button>
            )) : <p className="sec-muted-note">最近还没有对话。</p>}
        </section>
      ) : total === 0 ? (
        <EmptyState
          icon={<Search size={25} />}
          title={`没有找到“${query.trim()}”`}
          text="换一个更短的关键词，或确认内容是否在最近 60 条记录中。"
        />
      ) : (
        <div className="sec-search-results">
          <p className="sec-result-count" role="status">共找到 {total} 条结果</p>
          {questions.length ? (
            <section className="sec-result-group">
              <h2>
                <span>问答记录</span>
                <em>{questions.length}</em>
              </h2>
              {questions.map((question) => (
                <button
                  key={question.id}
                  type="button"
                  className="sec-result-card"
                  onClick={() => onNavigate("ask", { questionId: question.id })}
                >
                  <MessageCircle size={18} />
                  <span>
                    <strong>
                      <HighlightText text={question.text} query={needle} />
                    </strong>
                    <small>
                      {MODES[question.mode].shortLabel} · {formatDate(question.created_at)}
                    </small>
                    {question.answer ? (
                      <span className="sec-excerpt">
                        <HighlightText
                          text={[question.answer.worker_name, question.answer.text || question.answer.speech_text].filter(Boolean).join(" · ")}
                          query={needle}
                        />
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          ) : null}
          {projects.length ? (
            <section className="sec-result-group">
              <h2>
                  <span>委托与以前的对话</span>
                <em>{projects.length}</em>
              </h2>
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  className="sec-result-card"
                  onClick={() =>
                    onNavigate("projects", { projectId: project.id })
                  }
                >
                  <Inbox size={18} />
                  <span>
                    <strong>
                      <HighlightText text={project.title} query={needle} />
                    </strong>
                    <small>
                      {project.partner_name} · {ago(project.updated_at)}
                    </small>
                    <span className="sec-excerpt">
                      <HighlightText text={project.last_text} query={needle} />
                    </span>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          ) : null}
          {notifications.length ? (
            <section className="sec-result-group">
              <h2>
                <span>通知</span>
                <em>{notifications.length}</em>
              </h2>
              {notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  className="sec-result-card"
                  onClick={() => onNavigate("notifications", { notificationId: notification.id })}
                >
                  <Bell size={18} />
                  <span>
                    <strong>
                      <HighlightText text={notification.title} query={needle} />
                    </strong>
                    <small>{formatDate(notification.created_at)}</small>
                    <span className="sec-excerpt">
                      <HighlightText text={notification.body} query={needle} />
                    </span>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          ) : null}
        </div>
      )}
    </section>
  );
}
