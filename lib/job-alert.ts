import { PRODUCT_NAME } from "./config";

let audio: AudioContext | undefined;

function soundEnabled() {
  return window.localStorage.getItem("carbon-sound") !== "off";
}

// Start Web Audio inside the shift button's user gesture. Reuse that context
// when a server assignment arrives after the user switches tabs.
export function prepareJobSound() {
  if (!soundEnabled()) return;
  try {
    const Context = window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    if (!audio || audio.state === "closed") audio = new Context();
    if (audio.state === "suspended") void audio.resume().catch(() => {});
  } catch {
    // Some devices have no available audio output. The title cue still works.
  }
}

export function releaseJobSound() {
  const ctx = audio;
  audio = undefined;
  if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
}

function playChime(questionId: string) {
  if (!soundEnabled()) return;
  prepareJobSound();
  const ctx = audio;
  if (!ctx || ctx.state !== "running") return;
  try {
    // Two open tabs can receive the same assignment. Only one should ring.
    if (window.localStorage.getItem("carbon-last-chime") === questionId) return;
    window.localStorage.setItem("carbon-last-chime", questionId);
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, ctx.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.13, ctx.currentTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.42);
  } catch {
    // Sound is optional and must not interrupt question handling.
  }
}

export function alertForJob(id: string, deadline: string | null) {
  const end = Date.parse(deadline ?? "");
  if (!Number.isFinite(end) || end <= Date.now()) return;
  playChime(id);
  if (window.localStorage.getItem("carbon-vibration") !== "off" && "vibrate" in navigator) {
    navigator.vibrate([120, 70, 120]);
  }
  if (!document.hidden) return;
  const original = document.title;
  const attention = "【来题啦！】" + PRODUCT_NAME;
  let popup: Notification | undefined;
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      popup = new Notification(PRODUCT_NAME, {
        body: "来题啦！有人在等你的回答。", tag: "carbon-job", silent: true,
      });
      popup.onclick = () => { window.focus(); stop(); };
    } catch {
      // The title never includes a user's actual question.
    }
  }
  document.title = attention;
  const timer = window.setInterval(() => {
    if (!document.hidden || Date.now() >= end) return stop();
    document.title = document.title === attention ? original : attention;
  }, 1200);
  const expiry = window.setTimeout(stop, Math.max(0, end - Date.now()));
  function stop() {
    window.clearInterval(timer);
    window.clearTimeout(expiry);
    if (document.title === attention) document.title = original;
    document.removeEventListener("visibilitychange", stop);
    window.removeEventListener("pagehide", stop);
    popup?.close();
  }
  document.addEventListener("visibilitychange", stop);
  window.addEventListener("pagehide", stop);
  return stop;
}
