import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { usePresence, useReducedMotion } from "motion/react";
import { PRODUCT_NAME } from "@/lib/config";
import { continueLine } from "./WelcomeUnderline";
import styles from "./LaunchScreen.module.css";

// Rounded, individually timed strokes keep the Chinese title independent of
// the fonts installed on the device. The accessible title remains plain text.
const title = [
  [ // 能
    "M19 5Q14 15 5 21Q18 21 31 19M25 11L33 22",
    "M9 63V32Q9 29 12 29H27Q30 29 30 32V59Q30 64 22 62",
    "M10 40H29M10 51H29",
    "M61 9Q52 14 41 16M41 6V24Q41 30 48 30H56Q63 30 63 22",
    "M61 41Q51 46 41 48M41 38V56Q41 62 48 62H56Q63 62 63 54",
  ],
  [ // 工
    "M10 11H60", "M35 12V59", "M5 60H65",
  ],
  [ // 智
    "M15 5Q12 13 6 17M14 10H34",
    "M22 11Q21 29 6 36M6 23H35M20 25L33 34",
    "M43 29V13Q43 10 46 10H59Q62 10 62 13V29Q62 32 59 32H46Q43 32 43 29",
    "M15 63V44Q15 41 18 41H52Q55 41 55 44V63M16 52H54M16 63H54",
  ],
  [ // 人
    "M35 6C34 31 28 49 6 62", "M35 17Q40 48 64 62",
  ],
];

const h = "M2 2V25M2 16C2 7 16 5 16 16V25";
const a = "M17 9V25M17 17C17 6 2 6 2 17S17 28 17 17";
const domain = [
  [0, "M16 11C10 5 2 10 2 17C2 24 10 29 16 23"],
  [20, h], [40, a], [61, "M5 4V20Q5 26 12 25M1 10H12"], [77, h],
  [97, "M2 9V18C2 28 16 28 16 18M16 9V25"],
  [118, "M2 9V25M2 16C2 7 14 6 14 15V25M14 16C14 7 26 6 26 15V25"],
  [149, a], [170, "M2 9V25M2 16C2 7 16 5 16 16V25"],
] as const;

// The handoff starts here after the chat is ready. Nothing waits at the end
// of the underline, even when the page takes a while to load.
const flourish = "M23 95C85 82 248 83 310 91";

function Lettering() {
  return (
    <svg viewBox="0 0 340 164" className={styles.lettering} aria-hidden="true"
      fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <linearGradient id="launch-ink" gradientUnits="userSpaceOnUse" x1="23" x2="310">
          <stop color="#a592ff" /><stop offset=".6" color="#cfbdff" /><stop offset="1" color="#ffc197" />
        </linearGradient>
      </defs>
      <g transform="translate(18 9)" strokeWidth="6.2" stroke="#f7f6fc">
        {title.map((strokes, index) => (
          <g key={index} transform={`translate(${index * 78} 0)`}>
            <g className={styles.glyph} style={{ animationDelay: `${index * .18}s` }}>
              <path d={strokes.join(" ")} stroke="#494754" />
              {strokes.map((d, i) => (
                <path key={d} className={styles.write} d={d} pathLength="1"
                  style={{ animationDelay: `${index * .1 + i * .052}s` }} />
              ))}
            </g>
          </g>
        ))}
      </g>
      <g transform="translate(54 116)" stroke="#c3c0cd" strokeWidth="3.2">
        {domain.map(([x,d]) => <path key={x} transform={`translate(${x} 0)`} d={d} />)}
        <circle cx="193" cy="24" r="2.45" fill="#cfbcff" stroke="none" />
        <path stroke="#c6b8ff" d="M201 2V25M208.5 17C208.5 6 223.5 6 223.5 17S208.5 28 208.5 17M231 2V25" />
      </g>
      <path data-ink="" className={styles.trail} d={flourish} pathLength="100" strokeWidth="3.2" stroke="url(#launch-ink)" />
      <path data-nib="" className={styles.tip} d={flourish} pathLength="100" strokeWidth="6" stroke="#ffe0c8" />
    </svg>
  );
}

export function LaunchScreen({ error, retry }: { error: string | null; retry: () => Promise<void> }) {
  const [present, remove] = usePresence();
  const screen = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const [reconnecting, setReconnecting] = useState(false);
  const [slow, setSlow] = useState(false);
  const offline = !!error && !reconnecting;
  // Typing and presence updates can replace Motion's removal callback.
  // Read its latest value when the pen lands without restarting the stroke.
  const finish = useEffectEvent(() => remove?.());

  useLayoutEffect(() => {
    if (present) return;
    if (reduce || !screen.current || document.hidden) {
      // AnimatePresence registers the exit in its parent layout effect.
      // Completing synchronously here can leave the loading line over the app.
      queueMicrotask(() => finish());
      return;
    }
    return continueLine(screen.current, () => finish());
  }, [present, reduce]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, []);

  async function reconnect() {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      await retry();
    } finally {
      setReconnecting(false);
    }
  }

  return (
    <main ref={screen} className={`loading-screen ${styles.screen}`} data-theme="dark"
      data-offline={offline} inert={!present}>
      <div className={styles.center}>
        <h1>
          <span className="sr-only">{PRODUCT_NAME} · chathuman.lol</span>
          <Lettering />
        </h1>
        <div role="status" className={offline || reconnecting || slow ? styles.status : "sr-only"} aria-atomic="true">
          {offline ? <>
            <strong>暂时没连上</strong>
            <span>{error}</span>
          </> : reconnecting ? "正在重新连接…" : slow ? "网络有点慢，还在连接…" : "正在准备你的对话"}
        </div>
        {offline && <button type="button" className="pill-btn small" onClick={() => void reconnect()}>重新连接</button>}
      </div>
    </main>
  );
}
