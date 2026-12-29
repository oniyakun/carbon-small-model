import { MODEL_COLORS, MODES, type Mode } from "./config";
import type { FollowUp, NotificationRecord } from "./types";

export function getFollowUp(item: NotificationRecord): FollowUp | null {
  if (item.kind !== "follow_up") return null;
  const { answerId, questionId } = item.data ?? {};
  if (typeof answerId !== "string" || typeof questionId !== "string") return null;
  return { answerId, questionId, notificationId: item.id, unread: !item.read_at };
}

export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat("zh-CN").format(value);
}

export function formatTime(value: string | number | Date) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDate(value: string | number | Date) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function ago(value: string | number | Date) {
  const diff = Date.now() - new Date(value).getTime();
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

export function modeLabel(mode: Mode) {
  return MODES[mode]?.label ?? mode;
}

export function modelColors(color: number) {
  return MODEL_COLORS[Math.max(0, Math.min(6, color))]?.colors ?? MODEL_COLORS[0].colors;
}

export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && value in MODES;
}

export function clampText(value: string, max: number) {
  return value.trim().slice(0, max);
}

export function safeJson<T>(value: unknown, fallback: T): T {
  try {
    return typeof value === "string" ? (JSON.parse(value) as T) : (value as T);
  } catch {
    return fallback;
  }
}

export function randomCode(length = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length }, () =>
    alphabet[Math.floor(Math.random() * alphabet.length)],
  ).join("");
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

export function truncate(value: string, max = 60) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}
