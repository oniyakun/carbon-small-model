import { useState } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { caseLabels, count, date, section, type Overview, type Panel, type Screen } from "./model";
import { ConversationRows } from "./Records";
import s from "./admin.module.css";

function Trend({ series }: { series: Overview["series"] }) {
  const [span, setSpan] = useState(7);
  const [hover, setHover] = useState<number | null>(null);
  const reduce = useReducedMotion();
  const points = series.slice(-span);
  const keys = ["questions", "answers"] as const;
  const top = Math.max(4, Math.ceil(Math.max(...points.flatMap(p => [p.answers, p.questions])) / 4) * 4);
  const x = (i: number) => 100 * i / (span - 1);
  const y = (v: number) => 100 - 100 * v / top;
  const active = hover !== null ? points[hover] : null;
  return <section className={s.trend}>
    <div className={s.row}>
      <h2>问答趋势</h2>
      <div className={s.segment} role="group" aria-label="趋势时间范围">
        {[7, 14].map(days => <button key={days} aria-pressed={span === days}
          onClick={() => { setSpan(days); setHover(null); }}>{days} 天</button>)}
      </div>
    </div>
    <div className={s.legend}>
      <span>提问</span><span>回答</span>
    </div>
    <div className={s.chart}>
      {[0, 1, 2, 3, 4].map(n => <div key={n} className={s.gridline} style={{ top: n * 25 + "%" }}>
        <span>{count(top * (4 - n) / 4)}</span>
      </div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {keys.map((k) => (
          <motion.path key={k + span} fill="none" stroke={k === "questions" ? "var(--iris)" : "var(--green)"}
            strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
            d={points.map((p, i) => (i ? "L" : "M") + x(i) + "," + y(p[k])).join(" ")}
            initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: .55 }} />
        ))}
      </svg>
      <div className={s.hits} onMouseLeave={() => setHover(null)}>
        {points.map((p, i) => <button key={p.day} aria-label={p.day + "，提问 " + p.questions + "，回答 " + p.answers}
          className={s.day} style={{ left: x(i) + "%", width: 100 / (span - 1) + "%" }}
          onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
          onClick={() => setHover(i)} onKeyDown={(event) => { if (event.key === "Escape") setHover(null); }}>
          <span data-skip={span === 14 && i !== 0 && (i === 1 || i % 2 === 0)}>{p.day.slice(5).replace("-", "/")}</span>
        </button>)}
      </div>
      {hover !== null && active && <div className={s.indicator} style={{ left: x(hover) + "%" }}>
        {keys.map(k => <i key={k} style={{ top: y(active[k]) + "%", background: k === "questions" ? "var(--iris)" : "var(--green)" }} />)}
        <div data-flip={hover >= span / 2}>
          <strong>{active.day}</strong><span>提问 <b>{count(active.questions)}</b></span><span>回答 <b>{count(active.answers)}</b></span>
        </div>
      </div>}
    </div>
  </section>;
}

export function Dashboard({ data, navigate, open }: {
  data: Overview; navigate: (to: Screen) => void; open: (target: Panel) => void;
}) {
  const today = data.series[data.series.length - 1];
  return <>
    <div className={s.snapshot}>
      <div><i />在线小模型 <b>{count(data.working)}</b><span />等待回答的人类 <b>{count(data.waiting)}</b></div>
      <time dateTime={data.as_of}>更新于 {date(data.as_of).slice(-5)}</time>
    </div>
    <dl className={s.stats}>
      <div><dt>用户总数</dt><dd>{count(data.users)}</dd><small>今日新增 {count(data.new_users)}</small></div>
      <div><dt>对话总数</dt><dd>{count(data.conversations)}</dd><small>今日新增 {count(data.new_conversations)}</small></div>
      <div><dt>今日提问</dt><dd>{count(today.questions)}</dd><small>昨日 {count(data.series.at(-2)?.questions ?? 0)}</small></div>
      <div><dt>今日回答</dt><dd>{count(today.answers)}</dd><small>昨日 {count(data.series.at(-2)?.answers ?? 0)}</small></div>
    </dl>
    <div className={s.split}>
      <Trend series={data.series} />
      <section className={s.inbox}>
        <div className={s.row}><h2>待处理</h2><button className={s.link} onClick={() => navigate(section("cases"))}>
          查看全部 <ArrowUpRight /></button></div>
        {(["report", "complaint", "appeal"] as const).map(kind => (
          <button key={kind} className={s.queue} onClick={() => navigate(section("cases", kind))}>
            {caseLabels[kind]}<strong data-active={!!data.pending[kind]}>{count(data.pending[kind] ?? 0)}</strong><ChevronRight />
          </button>
        ))}
      </section>
    </div>
    <section className={s.recent}>
      <div className={s.row}><h2>最近对话</h2><button className={s.link} onClick={() => navigate(section("conversations"))}>
        查看全部 <ArrowUpRight /></button></div>
      <ConversationRows items={data.recent} open={open} />
      {!data.recent.length && <p className={s.empty}>还没有对话</p>}
    </section>
  </>;
}
