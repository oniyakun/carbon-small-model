import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashPassword, verifyPassword } from "./password";

const secure = process.env.NODE_ENV === "production";
const cookieName = secure ? "__Secure-csm_admin" : "csm_admin";
const cookieOptions = { httpOnly: true, sameSite: "strict", secure, path: "/admin" } as const;

export class AdminError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

async function rpc<T>(name: string, parameters: Record<string, unknown>) {
  const { data, error } = await createAdminClient().rpc(name, parameters);
  if (!error) return data as T;
  switch (error.message) {
    case "ADMIN_UNAUTHORIZED": throw new AdminError(401, "登录已过期，请重新登录。");
    case "ADMIN_CONFLICT": throw new AdminError(409, "这条记录有新进展，请刷新后再处理。");
    case "ADMIN_NOT_FOUND": throw new AdminError(404, "找不到这条记录，内容可能已被删除。");
    case "ADMIN_NOTE": throw new AdminError(400, "请填写 2–300 字的处理意见。");
    default: throw new AdminError(503, "暂时无法连接管理服务，请稍后重试。");
  }
}

async function passwordCheck(username: string, password: string, client: string) {
  const { limited, digest } = await rpc<{ limited?: boolean; digest: string | null }>(
    "admin_login_attempt", { p_username: username, p_client: hash(client) },
  );
  if (limited) throw new AdminError(429, "尝试次数过多，请在 10 分钟后重试。");
  if (!await verifyPassword(password, digest) || !digest) {
    throw new AdminError(400, "账号或密码不正确。");
  }
  return digest;
}

export async function signIn(username: string, password: string, client: string) {
  const digest = await passwordCheck(username, password, client);
  const token = randomBytes(32).toString("base64url");
  const opened = await rpc<boolean>("admin_start_session", {
    p_username: username, p_digest: digest, p_session: hash(token), p_client: hash(client),
  });
  if (!opened) throw new AdminError(400, "账号或密码不正确。");
  (await cookies()).set(cookieName, token, { ...cookieOptions, maxAge: 12 * 3600 });
}

export async function adminRequest<T>(action: string, input: Record<string, unknown> = {}) {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) throw new AdminError(401, "请先登录管理后台。");
  return rpc<T>("admin_console", { p_session: hash(token), p_action: action, p_input: input });
}

export async function currentAdmin() {
  try {
    return await adminRequest<{ username: string }>("session");
  } catch (error) {
    if (error instanceof AdminError && error.status === 401) return null;
    throw error;
  }
}

export async function changePassword(password: string, nextPassword: string, client: string) {
  const { username } = await adminRequest<{ username: string }>("session");
  const previous = await passwordCheck(username, password, client);
  if (password === nextPassword) throw new AdminError(400, "新密码和当前密码相同。");
  const digest = await hashPassword(nextPassword);
  await adminRequest("change_password", { previous, digest });
  await clearAdminCookie();
}

export async function clearAdminCookie() {
  (await cookies()).set(cookieName, "", { ...cookieOptions, maxAge: 0 });
}
