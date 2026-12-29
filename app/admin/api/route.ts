import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AdminError, adminRequest, changePassword, clearAdminCookie, signIn } from "@/lib/admin/auth";
import { broadcastRefresh } from "@/lib/realtime";

const id = z.uuid();
const page = z.number().int().min(1).max(1_000_000).default(1);
const note = z.string().trim().min(2).max(300);
const password = z.string().min(1).max(128);
const kind = z.enum(["report", "appeal", "complaint"]);
const source = z.enum(["room", "project"]);
const search = z.string().trim().max(100).default("");
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("login"), username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,40}$/), password }),
  z.strictObject({ action: z.literal("password"), password, nextPassword: z.string().min(12).max(128).refine(v => v.trim().length >= 12) }),
  z.strictObject({ action: z.literal("logout") }),
  z.strictObject({ action: z.literal("overview") }),
  z.strictObject({ action: z.literal("users"), page, search, filter: z.enum(["all", "working", "restricted"]) }),
  z.strictObject({ action: z.literal("conversations"), page, search, filter: z.enum(["all", "room", "project"]), userId: id.optional() }),
  z.strictObject({ action: z.literal("cases"), page, search, filter: z.enum(["all", "report", "appeal", "complaint"]),
    status: z.enum(["all", "pending", "accepted", "rejected"]) }),
  z.strictObject({ action: z.literal("audit"), page, search, filter: z.enum(["all", "account", "review", "read"]) }),
  z.strictObject({ action: z.literal("conversation"), source, id, page, focus: id.optional() }),
  z.strictObject({ action: z.literal("case"), kind, id }),
  z.strictObject({ action: z.literal("user"), id }),
  z.strictObject({ action: z.literal("review"), kind, id, accept: z.boolean(), note,
    reportStatus: z.enum(["open", "accepted", "rejected"]).optional(), appealCount: z.number().int().nonnegative() }),
  z.strictObject({ action: z.literal("restriction"), id, restricted: z.boolean(), note }),
]);

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

// Use POST for queries too. Search text and object IDs stay out of URLs, access logs and history.
export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    const host = request.headers.get("host");
    if (!host || !origin || origin !== `${request.nextUrl.protocol}//${host}` ||
        (site && site !== "same-origin") || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      throw new AdminError(403, "请在本站的管理后台操作。");
    }
    if (Number(request.headers.get("content-length")) > 8192) throw new AdminError(413, "提交内容过长。");
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new AdminError(400, "请检查输入格式后重试。");
    const body = parsed.data;
    const client = process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "proxy" : "local";
    if (body.action === "login") {
      await signIn(body.username, body.password, client);
      return reply({ ok: true });
    }
    if (body.action === "password") {
      await changePassword(body.password, body.nextPassword, client);
      return reply({ ok: true });
    }
    if (body.action === "logout") {
      try {
        await adminRequest("logout");
      } catch (error) {
        if (!(error instanceof AdminError && error.status === 401)) throw error;
      }
      await clearAdminCookie();
      return reply({ ok: true });
    }
    const { action, ...input } = body;
    if (action === "review" || action === "restriction") {
      const { recipients } = await adminRequest<{ recipients: string[] }>(action, input);
      after(() => broadcastRefresh(recipients));
      return reply({ ok: true });
    }
    return reply(await adminRequest(action, input));
  } catch (error) {
    if (error instanceof AdminError) return reply({ error: error.message }, error.status);
    return reply({ error: "操作失败，请稍后重试。" }, 500);
  }
}
