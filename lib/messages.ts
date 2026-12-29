import type { Mode } from "./config";
import type { PromptContent, ReplyPreference } from "./types";

export interface Attachment {
  sourceQuestionId?: string;
  imageDataUrl?: string;
  audioDataUrl?: string;
  voiceEffect?: number;
  durationSecs?: number;
  drawMs?: number;
  blur?: boolean;
}

export function mediaMode(attachment?: Attachment): Mode {
  if (attachment?.audioDataUrl) return "voice";
  if (attachment?.imageDataUrl) return "photo";
  return "normal";
}

export function promptLabel(text: string, attachment?: Attachment) {
  return text.trim() || (attachment?.imageDataUrl ? "[图片]" : attachment?.audioDataUrl ? "[语音]" : "");
}

export function promptCaption(message: PromptContent & { text: string }) {
  if ((message.request_image_url || message.request_audio_url || message.request_locked) &&
      (message.text === "[图片]" || message.text === "[语音]")) return "";
  return message.text;
}

export const preferenceNames: Record<ReplyPreference, string> = {
  any: "都可以", normal: "文字", photo: "图片", voice: "语音", draw: "绘画",
};

export function preferenceText(message: PromptContent & { mode: Mode }, incoming: boolean) {
  const preferred = message.reply_preference ?? message.mode;
  if (preferred === "any") return incoming ? "回复方式不限" : "";
  return (incoming ? "对方想收到" : "希望收到") + preferenceNames[preferred] + "回复";
}
