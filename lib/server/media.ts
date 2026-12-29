import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
};

export async function uploadDataUrl(
  supabase: SupabaseClient,
  dataUrl: string,
  folder: string,
) {
  const match = /^data:([^,]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) throw new Error("INVALID_MEDIA");
  const mime = match[1].split(";")[0].trim().toLowerCase();
  const ext = MIME_EXTENSIONS[mime];
  if (!ext) throw new Error("UNSUPPORTED_MEDIA");
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.byteLength > 6 * 1024 * 1024) throw new Error("MEDIA_TOO_LARGE");
  return uploadBuffer(supabase, buffer, mime, ext, folder);
}

export async function uploadBuffer(
  supabase: SupabaseClient,
  buffer: Buffer,
  mime: string,
  ext: string,
  folder: string,
) {
  const path = `${folder}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("media").upload(path, buffer, {
    contentType: mime,
    upsert: false,
    cacheControl: "31536000",
  });
  if (error) throw error;
  const { data } = supabase.storage.from("media").getPublicUrl(path);
  return data.publicUrl;
}

export async function uploadSvg(
  supabase: SupabaseClient,
  svg: string,
  folder: string,
) {
  return uploadBuffer(
    supabase,
    Buffer.from(svg, "utf8"),
    "image/svg+xml",
    "svg",
    folder,
  );
}
