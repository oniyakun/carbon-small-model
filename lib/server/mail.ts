import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRODUCT_NAME } from "@/lib/config";

function senderConfig() {
  const from = process.env.MAIL_FROM?.trim();
  if (!from || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from)) return null;
  if (process.env.MAIL_PROVIDER === "cloudflare") {
    const key = process.env.CLOUDFLARE_EMAIL_TOKEN;
    const id = process.env.CLOUDFLARE_EMAIL_ACCOUNT;
    if (!key || !id || !/^[a-f\d]{32}$/i.test(id)) return null;
    return { from, key, provider: "cloudflare", url: "https://api.cloudflare.com/client/v4/accounts/" + id + "/email/sending/send" };
  }
  const key = process.env.RESEND_API_KEY;
  if (!key?.startsWith("re_")) return null;
  return { from, key, provider: "resend", url: "https://api.resend.com/emails" };
}

export const mailBudget = 90;
export function mailReady() {
  return !!senderConfig();
}

export function verificationReady() {
  return mailReady() || process.env.SUPABASE_OTP_TEMPLATE === "true";
}

function site() {
  return new URL(process.env.MAIL_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://chathuman.lol").origin;
}

function frame(heading: string, content: string) {
  return `<!doctype html><html lang="zh-CN"><body style="margin:0;padding:36px 18px;background:#f5f5f7;color:#202024;font:15px/1.7 system-ui,sans-serif"><div style="max-width:460px;margin:auto;background:#fff;border-radius:18px;padding:28px"><strong style="font-size:14px;color:#646070">${PRODUCT_NAME}</strong><h1 style="font-size:21px;margin:24px 0 12px">${heading}</h1>${content}</div></body></html>`;
}

async function deliver(to: string, subject: string, text: string, html: string, key: string) {
  const config = senderConfig();
  if (!config) throw new Error("MAIL_UNAVAILABLE");
  const resend = config.provider === "resend";
  const response = await fetch(config.url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: {
      "Content-Type": "application/json", Authorization: "Bearer " + config.key,
      ...(resend ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify({ from: resend ? PRODUCT_NAME + " <" + config.from + ">" : config.from,
      to: [to], subject, text, html }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || (resend ? !result?.id : !result?.success || result.result?.rejected?.length)) {
    throw new Error("MAIL_DELIVERY_FAILED");
  }
}

export async function sendVerification(email: string, code: string, reset: boolean, ticket: string) {
  if (!/^\d{6,10}$/.test(code)) throw new Error("INVALID_CODE");
  const title = reset ? "重设你的密码" : "欢迎来能工智人！";
  const body = reset ? "请回到刚才的页面，输入验证码，给账号换个新密码。" :
    "在刚才的页面输入验证码，就能把这台设备上的聊天记录带走啦。";
  const footer = "验证码 10 分钟内有效。请勿转发。如果这不是你的操作，请忽略这封邮件。";
  await deliver(email, PRODUCT_NAME + (reset ? " · 重置密码验证码" : " · 注册验证码"),
    [title, body, code, footer].join("\n\n"), frame(title,
      `<p>${body}</p><p style="font-size:29px;letter-spacing:4px;font-weight:600;background:#f4f2fb;padding:14px;text-align:center;border-radius:10px">${code}</p><p style="font-size:13px;color:#666">${footer}</p>`),
    "verification/" + ticket);
}

type MailJob = { id: string; recipient: string; unsubscribe: string; skip?: false } | { skip: true };

async function sendCommission(job: Exclude<MailJob, { skip: true }>) {
  const link = site() + "/#commissions";
  const stop = site() + "/unsubscribe#" + job.unsubscribe;
  const title = "有人点名找你啦";
  const line = "你收到了一份新委托。方便的时候，回来看看对方想聊什么吧。";
  await deliver(job.recipient, PRODUCT_NAME + " · 有新的指定委托",
    [title, line, "查看收到的委托 " + link, "关闭委托提醒 " + stop].join("\n\n"),
    frame(title, `<p>${line}</p><p style="margin:25px 0"><a href="${link}" style="padding:12px 20px;border-radius:24px;background:#26252a;color:#fff;text-decoration:none">查看收到的委托</a></p><p style="font-size:13px;color:#666">你在设置中开启了委托邮件提醒。<a href="${stop}">关闭此类邮件</a></p>`),
    "commission/" + job.id);
}

// Keep delivery off the chat response path. Unsent items stay in the database.
// A subsequent project event can reclaim a stale lease with the same idempotency key.
export async function flushCommissionMail() {
  if (!mailReady()) return;
  const db = createAdminClient();
  for (let i = 0; i < 3; i++) {
    const { data, error } = await db.rpc("account_mail_take", { p_budget: mailBudget });
    const job = data as MailJob | null;
    if (error || !job) return;
    if (job.skip) continue;
    let sent = false;
    try {
      await sendCommission(job);
      sent = true;
    } catch {
      console.warn("Commission email awaiting retry");
    }
    await db.rpc("account_mail_done", { p_event: job.id, p_sent: sent });
    if (!sent) return;
  }
}
