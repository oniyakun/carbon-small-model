"use client";

import { animate } from "motion/react";

// These three points define both the final section of the traveling stroke
// and the permanent underline. The two paths meet without a position jump.
const curve = [[2, 7], [27, -1], [66, 4]] as const;

export function WelcomeUnderline() {
  return (
    <svg aria-hidden="true" viewBox="0 0 68 10">
      <path data-welcome-line="" d={`M${curve[0]} Q${curve[1]} ${curve[2]}`} pathLength="1" />
    </svg>
  );
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

export function continueLine(screen: HTMLElement, finish: () => void) {
  const target = document.querySelector<SVGPathElement>("[data-welcome-line]");
  const stroke = screen.querySelector<SVGPathElement>("[data-ink]");
  const tip = screen.querySelector<SVGPathElement>("[data-nib]");
  if (!target || !stroke || !tip || !target.getScreenCTM() || !stroke.getScreenCTM() ||
      document.querySelector("dialog[open]") || !target.getClientRects().length) {
    const timer = window.setTimeout(finish, 180);
    return () => window.clearTimeout(timer);
  }

  // Read the exact visible segment of the paused loading animation. A slow
  // response may arrive while the tail is retracting, or during the smile.
  const css = getComputedStyle(stroke);
  const offset = parseFloat(css.strokeDashoffset) / 100;
  const opacity = Number(css.opacity);
  const original = stroke.getAttribute("d")!;
  const length = stroke.getTotalLength();
  const head = length * unit(1 - offset);
  const tail = length * unit(-offset);
  const dot = stroke.getPointAtLength(length);
  const duration = .78 - .14 * head / length;
  const initialWidth = parseFloat(css.strokeWidth);
  const endWidth = parseFloat(getComputedStyle(target).strokeWidth);
  let previous = "";
  let total = length;
  let stop = length;
  let width = initialWidth;

  // Track the welcome text as the sidebar, page entrance and viewport move.
  const project = () => {
    const from = stroke.getScreenCTM();
    const to = target.getScreenCTM();
    if (!from || !to || !target.isConnected || !target.getClientRects().length) return false;
    const matrix = from.inverse().multiply(to);
    // getScreenCTM can return a legacy SVGMatrix, not a DOMMatrix.
    const { a, b, c, d, e, f } = matrix;
    const key = [a, b, c, d, e, f].join();
    if (key === previous) return true;
    previous = key;
    const [start, control, end] = curve.map(([x, y]) => ({
      x: a * x + c * y + e, y: b * x + d * y + f,
    }));
    const left = Math.min(dot.x, start.x) - 75;
    const lift = start.y + (dot.y - start.y) * .32;
    const arc = `C${dot.x} ${dot.y + 52} ${left} ${dot.y + 32} ${left} ${dot.y - 16}` +
      `C${left} ${lift} ${start.x - 56} ${start.y + 12} ${start.x} ${start.y}`;
    const path = `${original}${arc}Q${control.x} ${control.y} ${end.x} ${end.y}`;
    stroke.setAttribute("d", path);
    tip.setAttribute("d", path);
    total = stroke.getTotalLength();
    stop = total - target.getTotalLength() * matrix.a;
    width = endWidth * matrix.a;
    return true;
  };

  const welcome = target.closest<HTMLElement>(".chat-view-empty");
  const restore = () => {
    target.style.visibility = "";
    welcome?.style.removeProperty("--ink-delay");
  };
  for (const part of [stroke, tip]) part.style.animation = "none";
  target.style.animation = "none";
  target.style.visibility = "hidden";
  screen.dataset.linking = "true";
  welcome?.style.setProperty("--ink-delay", `${duration * .63}s`);

  const draw = (t: number) => {
    if (!project()) {
      stroke.style.opacity = tip.style.opacity = "0";
      return;
    }
    const lead = head + (total - head) * (1 - (1 - t) ** 2.25);
    const chase = unit((t - .04) / .72);
    const back = tail + (stop - tail) * chase * chase * (3 - 2 * chase);
    const ratio = 100 / total;
    const alpha = opacity + (1 - opacity) * unit(t * 7);
    stroke.style.strokeDasharray = `${Math.max(0, lead - back) * ratio} 101`;
    stroke.style.strokeDashoffset = String(-back * ratio);
    stroke.style.strokeWidth = String(initialWidth + (width - initialWidth) * t);
    stroke.style.opacity = String(alpha);
    tip.style.strokeDashoffset = String(-lead * ratio);
    tip.style.opacity = String(alpha * unit((1 - t) * 6));
  };
  draw(0);
  const playback = animate(0, 1, {
    duration, ease: "linear", onUpdate: draw,
    onComplete: () => { restore(); finish(); },
  });
  return () => { playback.stop(); restore(); };
}
