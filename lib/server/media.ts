import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JPEG_QUALITY, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE } from "../image-policy.ts";

type MediaKind = "image" | "voice";
const limits = { image: MAX_IMAGE_BYTES, voice: 320 * 1024 };

export class MediaError extends Error {}

// The recorder outputs bare MPEG-2 Layer III frames at 24 kHz, 48 kbps,
// mono, without tags. One frame covers 576 samples, exactly 144 bytes.
function validateVoice(bytes: Buffer) {
  const frameSize = 144;
  if (bytes.length < 2 * frameSize || bytes.length % frameSize) return false;
  for (let offset = 0; offset < bytes.length; offset += frameSize) {
    if (bytes[offset] !== 0xff || bytes[offset + 1] !== 0xf3 ||
        bytes[offset + 2] !== 0x64 || (bytes[offset + 3] & 0xc0) !== 0xc0) return false;
  }
  return true;
}

async function normalizeImage(bytes: Buffer, mime: string) {
  const jpeg = mime === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  // Accept older clients' PNG/WebP drafts during a rolling deployment.
  const png = mime === "image/png" && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const webp = mime === "image/webp" && bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP";
  if (!jpeg && !png && !webp) throw new MediaError("请选择有效图片");
  const { default: sharp } = await import("sharp");
  try {
    const input = sharp(bytes, { limitInputPixels: MAX_IMAGE_EDGE * MAX_IMAGE_EDGE, failOn: "warning" });
    const meta = await input.metadata();
    if (meta.format !== mime.slice("image/".length) || meta.width > MAX_IMAGE_EDGE || meta.height > MAX_IMAGE_EDGE ||
        (meta.pages ?? 1) !== 1) throw new Error();
    // Re-encode pixels so no user-supplied metadata or trailing bytes reach storage.
    return await input.flatten({ background: "#fff" }).jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
  } catch {
    throw new MediaError("图片格式无效或尺寸过大，请重新选择");
  }
}

export async function uploadDataUrl(
  supabase: SupabaseClient,
  dataUrl: string,
  folder: "answers" | "projects" | "shares" | "questions",
  kind: MediaKind,
) {
  const limit = limits[kind];
  if (dataUrl.length > Math.ceil(limit / 3) * 4 + 32) {
    throw new MediaError(kind === "image" ? "图片太大，请压缩后重试" : "录音太长，请重新录制");
  }
  const match = /^data:(image\/(?:jpeg|webp|png)|audio\/mpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || (kind === "voice") !== (match[1] === "audio/mpeg")) {
    throw new MediaError(kind === "image" ? "仅支持图片，无法上传此文件" : "请使用站内录音发送语音");
  }
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > limit || bytes.toString("base64") !== match[2]) {
    throw new MediaError("文件内容无效，请重试");
  }
  if (kind === "voice" && !validateVoice(bytes)) throw new MediaError("录音格式无效，请重新录制");
  const buffer = kind === "image" ? await normalizeImage(bytes, match[1]) : bytes;
  const ext = kind === "image" ? "jpg" : "mp3";
  const path = `${folder}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("media").upload(path, buffer, {
    contentType: kind === "image" ? "image/jpeg" : "audio/mpeg",
    upsert: false,
    cacheControl: "31536000",
  });
  if (error) throw error;
  return { path, url: supabase.storage.from("media").getPublicUrl(path).data.publicUrl };
}
