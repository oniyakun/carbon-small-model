import { createHmac, randomBytes } from "node:crypto";
import { createClient, type Session } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { after, type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { accountHash, clearSessionCookie, getCurrentDevice, SESSION_COOKIE, setAccountCookie, tokenHash } from "@/lib/auth";
import { broadcastRefresh } from "@/lib/realtime";
import { createAdminClient } from "@/lib/supabase/admin";
import { mailBudget, mailReady, sendVerification, verificationReady } from "@/lib/server/mail";

const email = z.string().trim().toLowerCase().max(254).email();
const purpose = z.enum(["register", "reset"]);
const password = z.string().min(10).max(72).refine(value => value.trim().length >= 10 && Buffer.byteLength(value) <= 72);
const commands = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("send"), email, purpose }),
  z.strictObject({ action: z.literal("verify"), email, purpose, code: z.string().regex(/^\d{6,10}$/),
    password, reminders: z.boolean().default(false) }),
  z.strictObject({ action: z.literal("login"), email, password: z.string().min(1).max(128) }),
  z.strictObject({ action: z.literal("logout") }),
  z.strictObject({ action: z.literal("logout_all") }),
  z.strictObject({ action: z.literal("reminders"), enabled: z.boolean() }),
  z.strictObject({ action: z.literal("unsubscribe"), token: z.uuid() }),
]);

class AccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const badCode = () => new AccountError(400, "验证码不正确或已过期。请使用最新的验证码，或重新获取。");
const badLogin = () => new AccountError(400, "邮箱或密码不正确，请重试或找回密码。");
const limited = () => new AccountError(429, "操作有点频繁，请稍后再试。");
const noMailer = () => new AccountError(503, "暂时无法发送验证邮件。访客记录会保留，请稍后重试。");
const changed = () => new AccountError(409, "当前身份已变化，请刷新页面后再试。");

function respond(result: Record<string, unknown>, status = 200) {
  return NextResponse.json(result, { status, headers: { "Cache-Control": "private, no-store" } });
}

function authClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
  }).auth;
}

function digest(label: string, value: string) {
  return createHmac("sha256", process.env.SUPABASE_SECRET_KEY!).update(label + "/" + value).digest("hex");
}

async function exchange(session: Session, action: "register" | "login" | "reset", email: string,
  deviceId: string, ticket: string | null, reminders: boolean) {
  const { data } = await authClient().getClaims(session.access_token);
  const { user } = session;
  const authId = data?.claims.session_id;
  if (!authId || data?.claims.sub !== user.id || !user.email_confirmed_at ||
      user.email?.toLowerCase() !== email) throw badLogin();
  const guest = (await cookies()).get(SESSION_COOKIE)?.value;
  const token = randomBytes(32).toString("base64url");
  const { data: owner, error } = await createAdminClient().rpc("account_finish", {
    p_action: action, p_user: user.id, p_auth_session: authId, p_session: tokenHash(token),
    p_ticket: ticket, p_email_hash: digest("email", email), p_device: deviceId,
    p_guest_token: action === "register" && guest?.startsWith(deviceId + ".") ? guest.slice(deviceId.length + 1) : null,
    p_reminders: reminders && mailReady(),
  });
  if (error?.message === "ACCOUNT_CHALLENGE") throw badCode();
  if (error?.message === "ACCOUNT_CHANGED") throw changed();
  if (error?.message === "ACCOUNT_UNVERIFIED") throw badLogin();
  if (error || !owner) throw new AccountError(503, "暂时未能关联账号，请刷新后重试。");
  if (action === "register") await clearSessionCookie();
  await setAccountCookie(token);
  await setAccountCookie("", true);
  after(() => broadcastRefresh([owner, deviceId]));
}

export async function POST(req: NextRequest) {
  try {
    const host = req.headers.get("host");
    const site = req.headers.get("sec-fetch-site");
    if (!host || req.headers.get("origin") !== req.nextUrl.protocol + "//" + host ||
        (site && site !== "same-origin") || req.headers.get("content-type")?.split(";")[0] !== "application/json") {
      throw new AccountError(403, "请在本站进行账号操作。");
    }
    if (Number(req.headers.get("content-length")) > 4096) throw new AccountError(413, "内容过长。");
    const payload = commands.safeParse(await req.json().catch(() => null));
    if (!payload.success) throw new AccountError(400, "请检查邮箱、验证码和密码格式。密码至少需要 10 个字符，最多 72 字节。");
    const body = payload.data;
    const db = createAdminClient();
    if (body.action === "unsubscribe") {
      await db.rpc("account_mail_stop", { p_token: body.token }).throwOnError();
      return respond({ ok: true });
    }
    if (body.action === "logout" || body.action === "logout_all" || body.action === "reminders") {
      const session = await accountHash();
      if (body.action === "reminders" && body.enabled && !mailReady()) throw noMailer();
      if (session) {
        const { data: deviceId } = await db.rpc("account_manage", {
          p_session: session, p_action: body.action, p_value: body.action === "reminders" && body.enabled,
        }).throwOnError();
        if (deviceId) after(() => broadcastRefresh([deviceId]));
        if (!deviceId && body.action === "reminders") throw changed();
      } else if (body.action === "reminders") throw changed();
      if (body.action !== "reminders") {
        await setAccountCookie("");
        await setAccountCookie("", true);
      }
      return respond({ ok: true });
    }

    const device = await getCurrentDevice();
    if (!device || device.account || device.id !== req.headers.get("x-csm-device")) throw changed();
    const emailHash = digest("email", body.email);
    const auth = authClient();
    if (body.action === "verify") {
      const ticket = await accountHash(true);
      if (!ticket) throw badCode();
      const { data: allowed } = await db.rpc("account_attempt", {
        p_ticket: ticket, p_action: body.purpose, p_email_hash: emailHash, p_device: device.id,
      }).throwOnError();
      if (!allowed) throw badCode();
      const { data, error } = await auth.verifyOtp({ email: body.email, type: "email", token: body.code });
      if (error?.status === 429) throw limited();
      if (error || !data.session || data.user?.email?.toLowerCase() !== body.email) throw badCode();
      const { error: updateError } = await auth.updateUser({ password: body.password });
      if (updateError) throw new AccountError(400, "未能设置密码，请换一个更强的新密码并重新获取验证码。");
      await exchange(data.session, body.purpose, body.email, device.id, ticket, body.reminders);
      return respond({ ok: true });
    }

    if (body.action === "send" && !verificationReady()) throw noMailer();
    const ip = process.env.VERCEL ? req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "proxy" : "local";
    const nonce = randomBytes(32).toString("base64url");
    const { data: gate, error: gateError } = await db.rpc("account_begin", {
      p_action: body.action === "login" ? "login" : body.purpose, p_email: body.email,
      p_email_hash: emailHash, p_ticket: tokenHash(nonce), p_device: device.id,
      p_client: digest("ip", ip), p_budget: mailBudget,
    });
    if (gateError) throw changed();
    if (gate === "limited" || gate === "budget") throw limited();

    if (body.action === "login") {
      const { data, error } = await auth.signInWithPassword({ email: body.email, password: body.password });
      if (error?.status === 429) throw limited();
      if (error || !data.session) throw badLogin();
      await exchange(data.session, "login", body.email, device.id, null, false);
      return respond({ ok: true });
    }
    // Use the same client response for registered/unregistered addresses.
    if (gate === "ok") {
      if (mailReady()) {
        const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: body.email });
        if (error || !data.properties.email_otp) throw noMailer();
        try {
          await sendVerification(body.email, data.properties.email_otp, body.purpose === "reset", tokenHash(nonce));
        } catch { throw noMailer(); }
      } else {
        const { error } = await auth.signInWithOtp({ email: body.email, options: { shouldCreateUser: body.purpose === "register" } });
        if (error?.status === 429) throw limited();
        if (error) throw noMailer();
      }
    }
    await setAccountCookie(nonce, true);
    return respond({ ok: true });
  } catch (error) {
    if (error instanceof AccountError) return respond({ error: error.message }, error.status);
    return respond({ error: "账号服务暂时不可用，请稍后重试。" }, 503);
  }
}
