"use client";

import { useRef, type CSSProperties } from "react";
import { ChevronDown, Zap } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { MODES, THINKING_LABELS, thinkingLabel, type Mode } from "@/lib/config";
import { SPRING } from "@/lib/motion";
import { AnchoredPanel } from "./AnchoredPanel";
import "./thinking.css";

const tones = [
  ["#8ce9d3", "#4aafaf", "#7ae6c4"],
  ["#8dddfd", "#448cc4", "#6eded5"],
  ["#acbdff", "#536dff", "#8cc1ff"],
  ["#c2a8ff", "#7744d9", "#89aaff"],
  ["#e5adff", "#8328eb", "#9b76ff"],
];

// Fixed coordinates avoid re-randomizing the stars while the slider moves.
const stars = Array.from({ length: 30 }, (_, index) => ({
  left: (3 + (index * 37) % 95) + "%",
  top: (12 + (index * index * 13 + index * 19) % 74) + "%",
  animationDelay: -index * 0.29 + "s",
}));

export function ThinkingControl({
  level, mode, open, onChange, onToggle, onClose,
}: {
  level: number;
  mode: Mode;
  open: boolean;
  onChange: (level: number) => void;
  onToggle: () => void;
  onClose: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const reduce = useReducedMotion();
  const label = thinkingLabel(level);
  const seconds = MODES[mode].seconds[level - 1];
  const [accent, end, start] = tones[level - 1];
  const theme = {
    "--intensity": accent, "--sky-end": end, "--sky-start": start,
    "--fill": (level - 1) / (THINKING_LABELS.length - 1),
  } as CSSProperties;
  const valueText = label + "，回答时间 " + seconds + " 秒";

  return (
    <>
      <button className="thinking-trigger" style={theme} ref={button} aria-expanded={open}
        aria-label={"思考强度，" + valueText} title="调整思考强度" onClick={onToggle}>
        <Zap size={15} fill="currentColor" aria-hidden />
        <span className="thinking-prefix">思考强度</span>
        <motion.span className="thinking-label" key={level}
          initial={reduce ? false : { opacity: 0.5, y: 3 }}
          animate={{ opacity: 1, y: 0 }} transition={SPRING.snappy}>{label}</motion.span>
        <ChevronDown size={13} aria-hidden />
      </button>
      {open && (
        <AnchoredPanel anchor={button} label="思考强度" close={onClose} align="end" className="intensity-panel">
          <div className="intensity" style={theme}>
            <div className="intensity-readout">
              <Zap aria-hidden size={16} fill="currentColor" />
              <motion.strong key={level} initial={reduce ? false : { opacity: .5, y: 4 }}
                animate={{ opacity: 1, y: 0 }} transition={SPRING.snappy}>{label}</motion.strong>
              <span>思考强度 · 回答时间 {seconds} 秒</span>
            </div>
            <div className="intensity-slider">
              <div className="intensity-track" aria-hidden>
                <div className="intensity-sky">
                  {stars.map((style, i) => <i key={i} style={style} />)}
                </div>
                <div className="intensity-stops">{THINKING_LABELS.map((name) => <b key={name} />)}</div>
              </div>
              <input type="range" min={1} max={THINKING_LABELS.length} step={1} value={level}
                aria-label="思考强度" aria-valuetext={valueText}
                onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    onClose();
                    button.current?.focus({ preventScroll: true });
                  }
                }}
              />
            </div>
            <div className="intensity-foot"><span>快速</span><span>不额外消耗算力</span><span>极致</span></div>
          </div>
        </AnchoredPanel>
      )}
    </>
  );
}
