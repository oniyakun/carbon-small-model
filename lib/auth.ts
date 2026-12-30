import { cookies } from "next/headers";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { createAdminClient } from "./supabase/admin";
import type { DeviceRow } from "./types";

export const SESSION_COOKIE = "csm_session";
const ACCOUNT_COOKIE = process.env.NODE_ENV === "production" ? "__Host-csm_account" : "csm_account";
const FLOW_COOKIE = "csm_email_flow";
const secure = process.env.NODE_ENV === "production";

export function tokenHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function accountHash(flow = false) {
  const token = (await cookies()).get(flow ? FLOW_COOKIE : ACCOUNT_COOKIE)?.value;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? tokenHash(token) : null;
}

export async function setAccountCookie(value: string, flow = false) {
  (await cookies()).set(flow ? FLOW_COOKIE : ACCOUNT_COOKIE, value, {
    httpOnly: true, secure, sameSite: flow ? "strict" : "lax", path: flow ? "/api/account" : "/",
    maxAge: value ? (flow ? 600 : 30 * 86400) : 0,
  });
}
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const PUBLIC_DEVICE_COLUMNS =
  "id,display_name,credits,mode,revealed,adult,restricted,accept_dm,link_global,model_level,model_color,stats_answered,stats_likes,stats_down,stats_perf,login_code,daily_multimodal_used,daily_multimodal_limit,daily_date,last_daily_bonus,created_at";

export function createAuthToken() {
  return randomBytes(24).toString("base64url");
}

export function createLoginCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () =>
    alphabet[randomInt(alphabet.length)],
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
  const hash = await accountHash();
  if (hash) {
    const { data } = await createAdminClient().rpc("account_device", { p_session: hash }).throwOnError();
    if (data) return data as DeviceRow;
    await setAccountCookie("");
  }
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
    // The database supplies the starting balance only when the identity is created.
    .insert({ auth_token: authToken, login_code: code })
    .select(PUBLIC_DEVICE_COLUMNS)
    .single();
  if (error || !data) throw error ?? new Error("创建访客身份失败");

  const device = data as DeviceRow;
  await setSessionCookie({ id: device.id, auth_token: authToken });
  return device;
}
