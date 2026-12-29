import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { createAdminClient } from "./supabase/admin";
import type { DeviceRow } from "./types";

export const SESSION_COOKIE = "csm_session";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const PUBLIC_DEVICE_COLUMNS =
  "id,display_name,credits,mode,revealed,adult,restricted,accept_dm,link_global,model_level,model_color,stats_answered,stats_likes,stats_down,stats_perf,login_code,daily_multimodal_used,daily_multimodal_limit,daily_date,last_daily_bonus,created_at";

export function createAuthToken() {
  return randomBytes(24).toString("base64url");
}

export function createLoginCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () =>
    alphabet[Math.floor(Math.random() * alphabet.length)],
  ).join("");
}

export function sessionValue(device: Pick<DeviceRow, "id"> & { auth_token: string }) {
  return `${device.id}.${device.auth_token}`;
}

export async function setSessionCookie(device: Pick<DeviceRow, "id"> & { auth_token: string }) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionValue(device), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function getCurrentDevice(): Promise<DeviceRow | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const separator = raw.indexOf(".");
  if (separator <= 0) return null;
  const id = raw.slice(0, separator);
  const token = raw.slice(separator + 1);
  if (!token) return null;

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("devices")
    .select(PUBLIC_DEVICE_COLUMNS)
    .eq("id", id)
    .eq("auth_token", token)
    .maybeSingle().throwOnError();
  return (data as DeviceRow | null) ?? null;
}

export async function getOrCreateDevice(): Promise<DeviceRow> {
  const existing = await getCurrentDevice();
  if (existing) return existing;

  const supabase = createAdminClient();
  let code = createLoginCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: duplicate } = await supabase
      .from("devices")
      .select("id")
      .eq("login_code", code)
      .maybeSingle();
    if (!duplicate) break;
    code = createLoginCode();
  }

  const authToken = createAuthToken();
  const { data, error } = await supabase
    .from("devices")
    .insert({ auth_token: authToken, login_code: code, credits: 10 })
    .select(PUBLIC_DEVICE_COLUMNS)
    .single();
  if (error || !data) throw error ?? new Error("创建访客身份失败");

  const device = data as DeviceRow;
  await setSessionCookie({ id: device.id, auth_token: authToken });
  return device;
}
