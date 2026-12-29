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
const smooth = (t: number) => t * t * (3 - 2 * t);

// Start and end at the bottom of the heart. The entry and exit continue
// the two diagonals, so the pen crosses itself without lifting.
function heartLoop(x: number, y: number, size: number) {
  const point = (dx: number, dy: number) => `${x + dx * size} ${y + dy * size}`;
  return `C${point(-16, -14)} ${point(-52, -39)} ${point(-52, -61)}` +
    `C${point(-52, -91)} ${point(-16, -102)} ${point(0, -74)}` +
    `C${point(16, -102)} ${point(52, -91)} ${point(52, -61)}` +
    `C${point(52, -39)} ${point(16, -14)} ${point(0, 0)}`;
}

export function continueLine(screen: HTMLElement, finish: () => void) {
  const target = document.querySelector<SVGPathElement>("[data-welcome-line]");
  const stroke = screen.querySelector<SVGPathElement>("[data-ink]");
  const tip = screen.querySelector<SVGPathElement>("[data-nib]");
  if (!target || !stroke || !tip || !target.getScreenCTM() || !stroke.getScreenCTM() ||
      document.querySelector("dialog[open]") || !target.getClientRects().length) {
    const timer = window.setTimeout(finish, 180);
    return () => window.clearTimeout(timer);
  }

  const original = stroke.getAttribute("d")!;
  const underlineLength = stroke.getTotalLength();
  const css = getComputedStyle(stroke);
  const measure = document.createElementNS("http://www.w3.org/2000/svg", "path");
  measure.setAttribute("d", "M0 0" + heartLoop(0, 0, 1));
  const loopLength = measure.getTotalLength();
  const initialWidth = parseFloat(css.strokeWidth);
  const endWidth = parseFloat(getComputedStyle(target).strokeWidth);
  let previous = "";
  let total = 0;
  let stop = 0;
  let heartStart = 0;
  let heartEnd = 0;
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
    // Keep the entire loop above the domain, centered between the two titles.
    const x = (170 + start.x) / 2;
    const y = 63;
    const size = Math.max(.54, Math.min(.94, (y - start.y - 24) / 90));
    const left = x - 91 * size;
    const entry = `${original}C355 97 ${x + 48} ${y + 42} ${x} ${y}`;
    const exit = `C${x - 36 * size} ${y + 32 * size} ${left} ${y + 40 * size} ${left} ${y - 14 * size}` +
      `C${left} ${start.y + 15} ${start.x - 66} ${start.y + 15} ${start.x} ${start.y}`;
    const path = `${entry}${heartLoop(x, y, size)}${exit}Q${control.x} ${control.y} ${end.x} ${end.y}`;
    measure.setAttribute("d", entry);
    heartStart = measure.getTotalLength();
    heartEnd = heartStart + loopLength * size;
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
    welcome?.style.removeProperty("--ink-reveal");
  };
  target.style.animation = "none";
  target.style.visibility = "hidden";
  screen.dataset.linking = "true";

  const draw = (t: number) => {
    if (!project()) {
      stroke.style.opacity = tip.style.opacity = "0";
      return;
    }
    // The nib moves continuously. Only the tail slows near the crossing,
    // keeping the loop readable while the line heads for the welcome text.
    const lead = total * t;
    const cross = heartStart - 68;
    const lift = underlineLength * .88;
    const leave = unit((lead - heartEnd) / (total - heartEnd));
    const back = cross * smooth(unit((lead - lift) / (heartEnd - lift))) +
      (stop - cross) * smooth(unit((leave - .18) / .82));
    const titleFade = smooth(unit((lead - lift) / (heartStart - lift)));
    const reveal = smooth(unit((lead - heartStart + 30) / (heartEnd - heartStart)));
    screen.style.setProperty("--word-alpha", String(1 - titleFade));
    screen.style.setProperty("--ink-rose", `${100 * titleFade}%`);
    screen.style.setProperty("--ink-iris", `${100 * smooth(unit(leave / .85))}%`);
    screen.style.setProperty("--curtain", `${100 * (1 - reveal)}%`);
    welcome?.style.setProperty("--ink-reveal", String(smooth(unit((leave - .63) / .37))));
    const ratio = 100 / total;
    const alpha = unit(t * 24);
    stroke.style.strokeDasharray = `${Math.max(0, lead - back) * ratio} 101`;
    stroke.style.strokeDashoffset = String(-back * ratio);
    stroke.style.strokeWidth = String(initialWidth + (width - initialWidth) * t);
    stroke.style.opacity = String(alpha);
    tip.style.strokeDashoffset = String(-lead * ratio);
    tip.style.opacity = String(alpha * unit((1 - t) * 6));
  };
  draw(0);
  const playback = animate(0, 1, {
    // One cubic Bézier over the full arc length, no easing restart at the heart.
    duration: 1.02, ease: [.30, .08, .52, .96], onUpdate: draw,
    onComplete: () => { restore(); finish(); },
  });
  return () => {
    playback.stop();
    // A remounted effect must always start from the unextended title path.
    stroke.setAttribute("d", original);
    tip.setAttribute("d", original);
    restore();
  };
}
