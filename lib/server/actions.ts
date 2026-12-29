import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MODEL_COLORS, MODES, PRICES, type Mode } from "../config";
import { clearSessionCookie, getOrCreateDevice, setSessionCookie } from "../auth";
import { broadcastRefresh } from "../realtime";
import { createAdminClient } from "../supabase/admin";
import type { DeviceRow, ProjectDetail, ProjectMessage, ProjectSummary, ProjectThread } from "../types";
import { clampText, isMode, randomCode } from "../utils";
import { MediaError, uploadDataUrl } from "./media";
import { listMyAnswers, myAnswerConversation } from "./my-answers";

export class ActionError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ActionError";
    this.status = status;
    this.code = code;
  }
}

function assertString(value: unknown, name: string, max = 2000) {
  if (typeof value !== "string") throw new ActionError(`${name}格式不正确`);
  return value.trim().slice(0, max);
}

function errorText(error: unknown) {
  if (typeof error === "object" && error && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function translateDbError(error: unknown): never {
  const message = errorText(error);
  if (message.includes("INSUFFICIENT_CREDITS")) {
    throw new ActionError("算力余额不足", 402, "INSUFFICIENT_CREDITS");
  }
  if (message.includes("ADULT_REQUIRED")) {
    throw new ActionError("该模式需要先确认已满 18 周岁", 403, "ADULT_REQUIRED");
  }
  if (message.includes("ROOM_FULL")) {
    throw new ActionError("当前对话已达到 100 条，请开启新对话", 409, "ROOM_FULL");
  }
  if (message.includes("RESTRICTED")) {
    throw new ActionError("当前账号仅可接收文字问题", 403, "RESTRICTED");
  }
  if (message.includes("ALREADY_ANSWERED")) {
    throw new ActionError("这条问题已经有人回答了", 409, "ALREADY_ANSWERED");
  }
  if (message.includes("EXPIRED")) {
    throw new ActionError("任务已超时", 410, "EXPIRED");
  }
  if (message.includes("NOT_ASSIGNED")) {
    throw new ActionError("任务已不在你的工作台", 403, "NOT_ASSIGNED");
  }
  if (message.includes("NOT_ALLOWED") || message.includes("PROJECT_SOURCE_INVALID")) {
    throw new ActionError("没有权限执行该操作", 403, "NOT_ALLOWED");
  }
  if (message.includes("MESSAGE_UNAVAILABLE")) {
    throw new ActionError("这条消息已经处理或取消", 409, "MESSAGE_UNAVAILABLE");
  }
  throw new ActionError("操作失败，请稍后再试", 500, message);
}

async function rpcOne<T>(
  supabase: SupabaseClient,
  name: string,
  params: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.rpc(name, params);
  if (error) translateDbError(error);
  const value = Array.isArray(data) ? data[0] : data;
  return value as T;
}

async function uploadMedia(
  supabase: SupabaseClient,
  value: unknown,
  folder: "answers" | "projects" | "shares",
  kind: "image" | "voice",
) {
  if (typeof value !== "string") throw new ActionError("文件格式不正确");
  try {
    return await uploadDataUrl(supabase, value, folder, kind);
  } catch (error) {
    if (error instanceof MediaError) throw new ActionError(error.message, 400, "INVALID_MEDIA");
    throw new ActionError("媒体上传失败，请重试", 502, "UPLOAD_FAILED");
  }
}

async function answerMedia(
  db: SupabaseClient,
  payload: Record<string, unknown>,
  folder: "answers" | "projects",
  mode: Mode,
  device: DeviceRow,
) {
  const image = payload.imageDataUrl != null;
  const voice = payload.audioDataUrl != null;
  if (image && voice) throw new ActionError("请一次只发送一种回答");
  if (!image && !voice) {
    if (typeof payload.text !== "string" || !payload.text.trim()) throw new ActionError("请输入回答");
    return { imageUrl: null, audioUrl: null };
  }
  if (device.restricted || ((mode === "photo" || mode === "voice") && !device.adult)) {
    throw new ActionError("当前身份无法发送此类回答", 403);
  }
  if ((image && mode !== "photo" && mode !== "draw") || (voice && mode !== "voice")) {
    throw new ActionError("请使用对应的回答方式");
  }
  return {
    imageUrl: image ? await uploadMedia(db, payload.imageDataUrl, folder, "image") : null,
    audioUrl: voice ? await uploadMedia(db, payload.audioDataUrl, folder, "voice") : null,
  };
}

async function getProjectForDevice(
  supabase: SupabaseClient,
  projectId: string,
  deviceId: string,
) {
  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) throw new ActionError("项目不存在", 404);
  if (
    project.owner_device_id !== deviceId &&
    project.worker_device_id !== deviceId
  ) {
    throw new ActionError("没有权限查看这个项目", 403);
  }
  return project as {
    id: string;
    owner_device_id: string;
    worker_device_id: string;
    title: string;
    status: ProjectSummary["status"];
    unread_owner: number;
    unread_worker: number;
    updated_at: string;
  };
}

async function handleAsk(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const text = clampText(assertString(payload.text, "问题", 400), 200);
  if (!text) throw new ActionError("请输入问题");
  const mode = isMode(payload.mode) ? payload.mode : "normal";
  const level = Math.max(1, Math.min(5, Number(payload.level) || 3));
  const newRoom = Boolean(payload.newRoom);
  const roomId = typeof payload.roomId === "string" && payload.roomId ? payload.roomId : null;
  if (roomId && !newRoom) {
    const { data: room } = await supabase.from("rooms").select("id")
      .eq("id", roomId).eq("device_id", device.id).maybeSingle().throwOnError();
    if (!room) throw new ActionError("找不到这段对话，请新建对话后再试。", 404);
  }
  const context = Array.isArray(payload.context)
    ? payload.context.filter((id): id is string => typeof id === "string").slice(-3)
    : [];

  const created = await rpcOne<{
    question_id: string;
    room_id: string;
    new_credits: number;
  }>(supabase, "create_question", {
    p_device: device.id,
    p_room: newRoom ? null : roomId,
    p_text: text,
    p_mode: mode,
    p_level: level,
    p_context: context,
    p_new_room: newRoom,
    p_room_title: text.slice(0, 24) || "新对话",
    p_demo: false,
  });

  after(() => broadcastRefresh([device.id], true));
  if (!newRoom && roomId === created.room_id) {
    after(() => notifyFollowUp(supabase, device.id, roomId, created.question_id));
  }
  return {
    questionId: created.question_id,
    roomId: created.room_id,
    credits: created.new_credits,
  };
}

// Resolve the previous turn from the stored timeline. Never take a recipient,
// answer ID or user-supplied context from the request as permission to notify.
async function notifyFollowUp(db: SupabaseClient, owner: string, roomId: string, questionId: string) {
  const { data: question } = await db.from("questions").select("created_at")
    .eq("id", questionId).eq("device_id", owner).eq("room_id", roomId).maybeSingle().throwOnError();
  if (!question) return;
  const { data: previous } = await db.from("questions").select("id")
    .eq("device_id", owner).eq("room_id", roomId).lt("created_at", question.created_at)
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .limit(1).maybeSingle().throwOnError();
  if (!previous) return;
  const { data: answer } = await db.from("answers").select("id,worker_device_id")
    .eq("question_id", previous.id).eq("is_demo", false).lte("created_at", question.created_at)
    .maybeSingle().throwOnError();
  const recipient = answer?.worker_device_id;
  if (!recipient || recipient === owner) return;
  const { data: blocked } = await db.from("worker_blocks").select("id")
    .or(`and(device_id.eq.${owner},blocked_device_id.eq.${recipient}),and(device_id.eq.${recipient},blocked_device_id.eq.${owner})`)
    .limit(1).maybeSingle().throwOnError();
  if (blocked) return;
  await db.from("notifications").upsert({
    id: questionId,
    device_id: recipient,
    kind: "follow_up",
    title: "你的回答有后续啦",
    body: "对方接着说了一句，去看看吧。",
    data: { answerId: answer.id, questionId },
  }, { onConflict: "id", ignoreDuplicates: true }).throwOnError();
  await broadcastRefresh([recipient]);
}

async function handleToggleWorker(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const online = Boolean(payload.online);
  const requested = Array.isArray(payload.modes) ? payload.modes.filter(isMode) : [];
  const modes: Mode[] = [
    "normal",
    ...Array.from(new Set(requested.filter((mode) => mode !== "normal"))),
  ];
  if (
    !device.adult &&
    modes.some((mode) => mode === "photo" || mode === "voice")
  ) {
    throw new ActionError("用图片或语音答题前，请先确认已满 18 周岁", 403, "ADULT_REQUIRED");
  }

  if (!online) {
    const { data: session } = await supabase
      .from("worker_sessions")
      .select("current_question_id")
      .eq("device_id", device.id)
      .maybeSingle().throwOnError();
    if (session?.current_question_id) {
      await supabase
        .from("questions")
        .update({
          status: "queued",
          assigned_device_id: null,
          assigned_at: null,
          deadline: null,
          skip_until: new Date(Date.now() + 45_000).toISOString(),
        })
        .eq("id", session.current_question_id)
        .eq("assigned_device_id", device.id)
        .eq("status", "assigned").throwOnError();
    }
  }

  await supabase.from("worker_sessions").upsert({
    device_id: device.id,
    online,
    modes,
    current_question_id: null,
    last_seen: new Date().toISOString(),
  }).throwOnError();
  after(() => broadcastRefresh([device.id], true));
  return { online, modes };
}

async function handleAnswer(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const questionId = assertString(payload.questionId, "任务", 80);
  const text = typeof payload.text === "string" ? payload.text.trim().slice(0, 2000) : "";
  const { data: question } = await supabase.from("questions")
    .select("device_id,mode,deadline").eq("id", questionId)
    .eq("assigned_device_id", device.id).eq("status", "assigned").maybeSingle();
  if (!question) throw new ActionError("该问题已结束或转交他人", 409);
  if (question.deadline && Date.parse(question.deadline) <= Date.now()) throw new ActionError("任务已超时", 410);
  const { imageUrl, audioUrl } = await answerMedia(supabase, payload, "answers", question.mode, device);
  const speechText =
    typeof payload.speechText === "string" ? payload.speechText.trim().slice(0, 2000) : null;
  const voiceEffect = Math.max(0, Math.min(7, Number(payload.voiceEffect) || 0));
  const durationSecs = Number.isFinite(Number(payload.durationSecs))
    ? Math.max(0, Math.round(Number(payload.durationSecs)))
    : null;
  const drawMs = Number.isFinite(Number(payload.drawMs))
    ? Math.max(0, Math.round(Number(payload.drawMs)))
    : null;
  const blur = Boolean(payload.blur);

  let chargedEffect = false;
  if (voiceEffect > 0) {
    await rpcOne<number>(supabase, "spend_credits", {
      p_device: device.id,
      p_amount: PRICES.voiceEffect,
      p_reason: "voice_effect",
      p_ref: questionId,
    });
    chargedEffect = true;
  }

  try {
    const result = await rpcOne<{
      answer_id: string;
      gained: number;
      new_credits: number;
    }>(supabase, "submit_answer", {
      p_worker: device.id,
      p_question: questionId,
      p_text: text,
      p_image: imageUrl,
      p_audio: audioUrl,
      p_speech: speechText,
      p_voice_effect: voiceEffect,
      p_duration: durationSecs,
      p_draw_ms: drawMs,
      p_blur: blur,
      p_demo: false,
    });
    after(() => broadcastRefresh([device.id, question.device_id], true));
    return result;
  } catch (error) {
    if (chargedEffect) {
      await supabase.rpc("add_credits", {
        p_device: device.id,
        p_amount: PRICES.voiceEffect,
        p_reason: "voice_effect_refund",
        p_ref: questionId,
      });
    }
    translateDbError(error);
  }
}

async function handleSkipJob(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const questionId = assertString(payload.questionId, "任务", 80);
  await supabase
    .from("questions")
    .update({
      status: "queued",
      assigned_device_id: null,
      assigned_at: null,
      deadline: null,
      skip_until: new Date(Date.now() + 90_000).toISOString(),
    })
    .eq("id", questionId)
    .eq("assigned_device_id", device.id)
    .eq("status", "assigned").throwOnError();
  await supabase
    .from("worker_sessions")
    .update({ current_question_id: null, last_seen: new Date().toISOString() })
    .eq("device_id", device.id)
    .eq("current_question_id", questionId).throwOnError();
  after(() => broadcastRefresh([device.id], true));
  return { skipped: true };
}

async function broadcastAnswerChange(supabase: SupabaseClient, answerId: string, actorId: string) {
  const { data: answer } = await supabase.from("answers")
    .select("question_id,worker_device_id").eq("id", answerId).maybeSingle();
  const { data: question } = answer
    ? await supabase.from("questions").select("device_id").eq("id", answer.question_id).maybeSingle()
    : { data: null };
  await broadcastRefresh([actorId, ...[answer?.worker_device_id, question?.device_id]
    .filter((id): id is string => typeof id === "string")]);
}

async function handleRate(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const answerId = assertString(payload.answerId, "回答", 80);
  const value = payload.value === "down" ? "down" : payload.value === "none" ? "none" : "up";
  const result = await rpcOne<{
    up_count: number;
    down_count: number;
    my_value: string | null;
  }>(supabase, "rate_answer", {
    p_device: device.id,
    p_answer: answerId,
    p_value: value,
  });
  after(() => broadcastAnswerChange(supabase, answerId, device.id));
  return result;
}

async function handleSuper(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const answerId = assertString(payload.answerId, "回答", 80);
  const result = await rpcOne<{ n: number; credits: number }>(supabase, "super_like", {
    p_device: device.id,
    p_answer: answerId,
  });
  after(() => broadcastAnswerChange(supabase, answerId, device.id));
  return result;
}

async function handleReportAnswer(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const answerId = assertString(payload.answerId, "回答", 80);
  const reason = assertString(payload.reason, "原因", 80);
  if (!reason) throw new ActionError("请选择举报原因");
  const block = Boolean(payload.block);
  const { data: answer } = await supabase
    .from("answers")
    .select("id,worker_device_id,question_id")
    .eq("id", answerId)
    .maybeSingle();
  if (!answer) throw new ActionError("回答不存在", 404);
  const { data: owned } = await supabase.from("questions").select("id")
    .eq("id", answer.question_id).eq("device_id", device.id).maybeSingle();
  if (!owned) throw new ActionError("无法操作该回答", 403);
  if (block || payload.blockOnly === true) {
    const { error: blockError } = await supabase.from("worker_blocks").upsert(
      {
        device_id: device.id,
        blocked_device_id: answer.worker_device_id,
        scope: "answer",
      },
      { onConflict: "device_id,blocked_device_id,scope" },
    );
    if (blockError) throw new ActionError("屏蔽失败，请重试");
    if (payload.blockOnly === true) {
      after(() => broadcastRefresh([device.id]));
      return { blocked: true };
    }
  }
  const { data: report, error } = await supabase
    .from("reports")
    .insert({
      reporter_device_id: device.id,
      target_type: "answer",
      target_id: answerId,
      reason,
      block_target: block,
    })
    .select("id")
    .single();
  if (error || !report) throw error ?? new ActionError("举报失败");
  await supabase.from("notifications").insert({
    device_id: answer.worker_device_id,
    kind: "answer_reported",
    title: "你的回答被举报",
    body: `原因：${reason}`,
    data: { reportId: report.id, answerId },
  });
  after(() => broadcastRefresh([device.id, answer.worker_device_id as string]));
  return { reportId: report.id, blocked: block };
}

async function handleReportQuestion(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const questionId = assertString(payload.questionId, "问题", 80);
  const reason = assertString(payload.reason, "原因", 80);
  const block = Boolean(payload.block);
  const { data: question } = await supabase
    .from("questions")
    .select("id,device_id")
    .eq("id", questionId)
    .maybeSingle();
  if (!question) throw new ActionError("问题不存在", 404);
  const { data: report, error } = await supabase
    .from("reports")
    .insert({
      reporter_device_id: device.id,
      target_type: "question",
      target_id: questionId,
      reason,
      block_target: block,
    })
    .select("id")
    .single();
  if (error || !report) throw error ?? new ActionError("举报失败");
  if (block) {
    await supabase.from("worker_blocks").upsert(
      {
        device_id: device.id,
        blocked_device_id: question.device_id,
        scope: "question",
      },
      { onConflict: "device_id,blocked_device_id,scope" },
    ).throwOnError();
  }
  await supabase.from("notifications").insert({
    device_id: question.device_id,
    kind: "question_reported",
    title: "你的问题被举报",
    body: `原因：${reason}`,
    data: { reportId: report.id, questionId },
  });
  after(() => broadcastRefresh([device.id, question.device_id as string]));
  return { reportId: report.id };
}

async function handleCreateProject(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const questionId = assertString(payload.questionId, "问题", 80);
  const answerId = assertString(payload.answerId, "回答", 80);
  const { data: answer } = await supabase
    .from("answers")
    .select("id,worker_device_id")
    .eq("id", answerId)
    .maybeSingle();
  if (!answer) throw new ActionError("回答不存在", 404);
  const result = await rpcOne<{
    project_id: string;
    thread_id: string;
    new_credits: number;
  }>(supabase, "create_project", {
    p_owner: device.id,
    p_worker: answer.worker_device_id,
    p_question: questionId,
    p_answer: answerId,
    p_title: typeof payload.title === "string" ? payload.title.slice(0, 30) : null,
  });
  after(() => broadcastRefresh([device.id, answer.worker_device_id as string]));
  return result;
}

async function handleProjectGet(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const projectId = assertString(payload.projectId, "项目", 80);
  const project = await getProjectForDevice(supabase, projectId, device.id);
  const isOwner = project.owner_device_id === device.id;
  const unreadField = isOwner ? "unread_owner" : "unread_worker";
  if (project[unreadField] > 0) {
    await supabase.from("projects")
      .update({ [unreadField]: 0 })
      .eq("id", projectId)
      .eq(unreadField, project[unreadField]).throwOnError();
  }
  const [threadsResult, messagesResult, partnerResult] = await Promise.all([
    supabase
      .from("project_threads")
      .select("*")
      .eq("project_id", projectId)
      .eq("archived", false)
      .order("created_at", { ascending: true }),
    supabase
      .from("project_messages")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true }),
    supabase
      .from("devices")
      .select("id,display_name,model_color")
      .eq(
        "id",
        isOwner ? project.worker_device_id : project.owner_device_id,
      )
      .maybeSingle(),
  ]);
  const partner = partnerResult.data;
  const summary: ProjectSummary = {
    id: project.id,
    title: project.title,
    role: isOwner ? "owner" : "worker",
    partner_id: isOwner ? project.worker_device_id : project.owner_device_id,
    partner_name:
      partner?.display_name || (isOwner ? "匿名碳基小模型" : "匿名用户"),
    partner_color: partner?.model_color ?? 0,
    unread: 0,
    pending_count: ((messagesResult.data ?? []) as ProjectMessage[]).filter(
      (message) => message.status === "pending",
    ).length,
    last_text:
      ((messagesResult.data ?? []) as ProjectMessage[]).at(-1)?.answer_text ||
      ((messagesResult.data ?? []) as ProjectMessage[]).at(-1)?.text ||
      "还没有消息",
    updated_at: project.updated_at,
    status: project.status,
  };
  const detail: ProjectDetail = {
    project: summary,
    threads: (threadsResult.data ?? []) as ProjectThread[],
    messages: (messagesResult.data ?? []) as ProjectMessage[],
  };
  return detail;
}

async function handleProjectSend(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const projectId = assertString(payload.projectId, "项目", 80);
  const project = await getProjectForDevice(supabase, projectId, device.id);
  if (project.owner_device_id !== device.id) {
    throw new ActionError("只有委托方可以发起项目请求", 403);
  }
  if (project.status !== "active") throw new ActionError("项目当前不可用", 409);
  const text = clampText(assertString(payload.text, "消息", 400), 200);
  if (!text) throw new ActionError("请输入消息");
  const mode = isMode(payload.mode) ? payload.mode : "normal";
  if (MODES[mode].adult && !device.adult) throw new ActionError("使用图片或语音前，请先确认已满 18 周岁。", 403);
  if (mode !== "normal" && device.restricted) throw new ActionError("目前只能发送文字请求", 403);
  const threadId =
    typeof payload.threadId === "string" && payload.threadId
      ? payload.threadId
      : (
          await supabase
            .from("project_threads")
            .select("id")
            .eq("project_id", projectId)
            .eq("archived", false)
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle()
        ).data?.id;
  if (!threadId) throw new ActionError("项目对话不存在", 404);

  const { data: freshDevice } = await supabase
    .from("devices")
    .select("daily_date,daily_multimodal_used,daily_multimodal_limit")
    .eq("id", device.id)
    .single();
  const today = new Date().toISOString().slice(0, 10);
  const used =
    freshDevice?.daily_date === today ? Number(freshDevice.daily_multimodal_used) : 0;
  const limit = Number(freshDevice?.daily_multimodal_limit ?? 20);
  if (mode !== "normal" && used >= limit) {
    throw new ActionError(
      "今日多模态项目额度已用完，可在算力中心花 10 算力增加 10 次",
      402,
      "DAILY_LIMIT",
    );
  }
  if (mode !== "normal") {
    await supabase
      .from("devices")
      .update({
        daily_date: today,
        daily_multimodal_used: used + 1,
      })
      .eq("id", device.id).throwOnError();
  }

  const { data: message, error } = await supabase
    .from("project_messages")
    .insert({
      project_id: projectId,
      thread_id: threadId,
      sender_device_id: device.id,
      role: "owner",
      text,
      mode,
      status: "pending",
    })
    .select("*")
    .single();
  if (error || !message) throw error ?? new ActionError("发送失败");
  await supabase
    .from("projects")
    .update({
      updated_at: new Date().toISOString(),
      unread_worker: project.unread_worker + 1,
    })
    .eq("id", projectId).throwOnError();
  await supabase.from("notifications").insert({
    device_id: project.worker_device_id,
    kind: "project_request",
    title: "长期项目有新请求",
    body: text.slice(0, 80),
    data: { projectId, messageId: message.id },
  });
  after(() => broadcastRefresh([device.id, project.worker_device_id]));
  return message;
}

async function handleProjectAnswer(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const messageId = assertString(payload.messageId, "消息", 80);
  const text = typeof payload.text === "string" ? payload.text.trim().slice(0, 2000) : "";
  const { data: message } = await supabase.from("project_messages")
    .select("project_id,mode").eq("id", messageId).eq("status", "pending").maybeSingle();
  if (!message) throw new ActionError("这条消息已经处理或取消", 409);
  const project = await getProjectForDevice(supabase, message.project_id, device.id);
  if (project.worker_device_id !== device.id || project.status !== "active") {
    throw new ActionError("无法回复此项目", 403);
  }
  const { imageUrl, audioUrl } = await answerMedia(supabase, payload, "projects", message.mode, device);
  const speechText =
    typeof payload.speechText === "string" ? payload.speechText.trim().slice(0, 2000) : null;
  const voiceEffect = Math.max(0, Math.min(7, Number(payload.voiceEffect) || 0));
  const result = await rpcOne<{ gained: number; new_credits: number }>(
    supabase,
    "answer_project_message",
    {
      p_worker: device.id,
      p_message: messageId,
      p_text: text,
      p_image: imageUrl,
      p_audio: audioUrl,
      p_speech: speechText,
      p_voice_effect: voiceEffect,
      p_secs: Number.isFinite(Number(payload.secs))
        ? Math.max(0, Math.round(Number(payload.secs)))
        : null,
    },
  );
  after(() => broadcastRefresh([device.id, project.owner_device_id]));
  return result;
}

async function handleProjectAction(
  supabase: SupabaseClient,
  device: DeviceRow,
  action: string,
  payload: Record<string, unknown>,
) {
  const projectId = assertString(payload.projectId, "项目", 80);
  const project = await getProjectForDevice(supabase, projectId, device.id);

  if (project.status !== "active" && action !== "project_delete" && action !== "project_report") {
    throw new ActionError("项目已结束，仅可查看记录。", 409);
  }
  if (action === "project_cancel") {
    if (project.owner_device_id !== device.id) throw new ActionError("没有权限取消", 403);
    const messageId = assertString(payload.messageId, "消息", 80);
    await supabase
      .from("project_messages")
      .update({ status: "cancelled" })
      .eq("id", messageId)
      .eq("project_id", projectId)
      .eq("status", "pending").throwOnError();
  } else if (action === "project_block") {
    await supabase
      .from("projects")
      .update({ status: "blocked" })
      .eq("id", projectId).throwOnError();
    const partnerId =
      project.owner_device_id === device.id
        ? project.worker_device_id
        : project.owner_device_id;
    await supabase.from("worker_blocks").upsert(
      {
        device_id: device.id,
        blocked_device_id: partnerId,
        scope: "dm",
      },
      { onConflict: "device_id,blocked_device_id,scope" },
    ).throwOnError();
  } else if (action === "project_delete") {
    await supabase
      .from("projects")
      .update({ status: "deleted" })
      .eq("id", projectId).throwOnError();
  } else if (action === "project_rate") {
    if (project.owner_device_id !== device.id) throw new ActionError("只有提问者可以评价回答", 403);
    const messageId = assertString(payload.messageId, "消息", 80);
    const value = payload.value === "down" ? "down" : payload.value === "none" ? null : "up";
    await supabase
      .from("project_messages")
      .update({ rating: value })
      .eq("id", messageId)
      .eq("project_id", projectId).throwOnError();
  } else if (action === "project_super") {
    if (project.owner_device_id !== device.id) throw new ActionError("只有委托方可以超级点赞", 403);
    const messageId = assertString(payload.messageId, "消息", 80);
    await rpcOne<number>(supabase, "spend_credits", {
      p_device: device.id,
      p_amount: PRICES.superLike,
      p_reason: "project_super_like",
      p_ref: messageId,
    });
    const { data: message } = await supabase
      .from("project_messages")
      .select("super_count")
      .eq("id", messageId)
      .eq("project_id", projectId)
      .single();
    const next = Number(message?.super_count ?? 0) + 1;
    await supabase
      .from("project_messages")
      .update({ super_count: next })
      .eq("id", messageId)
      .eq("project_id", projectId).throwOnError();
    await supabase.rpc("add_credits", {
      p_device: project.worker_device_id,
      p_amount: 1,
      p_reason: "project_super_like_earn",
      p_ref: messageId,
    });
    await supabase.from("notifications").insert({
      device_id: project.worker_device_id,
      kind: "super_like",
      title: "收到项目超级点赞",
      body: "你的长期项目回复被超级点赞了，算力余额 +1。",
      data: { projectId, messageId },
    });
  } else if (action === "project_new_thread") {
    if (project.owner_device_id !== device.id) throw new ActionError("只有委托方可以新建对话", 403);
    await rpcOne<number>(supabase, "spend_credits", {
      p_device: device.id,
      p_amount: PRICES.newProjectThread,
      p_reason: "project_new_thread",
      p_ref: projectId,
    });
    const title = assertString(payload.title, "标题", 40) || "新对话";
    const { data: thread, error } = await supabase
      .from("project_threads")
      .insert({
        project_id: projectId,
        title,
        created_by: device.id,
      })
      .select("*")
      .single();
    if (error || !thread) throw error ?? new ActionError("创建失败");
    after(() => broadcastRefresh([device.id, project.owner_device_id, project.worker_device_id]));
    return thread;
  } else if (action === "project_report") {
    const messageId =
      typeof payload.messageId === "string" ? payload.messageId : null;
    const reason = assertString(payload.reason, "原因", 80);
    const block = Boolean(payload.block);
    const { data: report, error } = await supabase
      .from("reports")
      .insert({
        reporter_device_id: device.id,
        target_type: "project_message",
        target_id: messageId || projectId,
        reason,
        block_target: block,
      })
      .select("id")
      .single();
    if (error || !report) throw error ?? new ActionError("举报失败");
    if (block) {
      await supabase
        .from("projects")
        .update({ status: "blocked" })
        .eq("id", projectId).throwOnError();
    }
    after(() => broadcastRefresh([device.id, project.owner_device_id, project.worker_device_id]));
    return { reportId: report.id };
  } else {
    throw new ActionError("未知的项目操作", 400);
  }
  after(() => broadcastRefresh([device.id, project.owner_device_id, project.worker_device_id]));
  return { ok: true };
}

async function handleSettings(
  supabase: SupabaseClient,
  device: DeviceRow,
  action: string,
  payload: Record<string, unknown>,
) {
  if (action === "set_name") {
    const name = clampText(assertString(payload.name, "用户名", 40), 12);
    if (name.length < 2) throw new ActionError("用户名至少需要 2 个字符");
    if (name === device.display_name) return { name };
    if (device.display_name) {
      await rpcOne<number>(supabase, "spend_credits", {
        p_device: device.id,
        p_amount: PRICES.rename,
        p_reason: "rename",
        p_ref: null,
      });
    }
    await supabase.from("devices").update({ display_name: name }).eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { name };
  }
  if (action === "set_adult") {
    await supabase.from("devices").update({ adult: true }).eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { adult: true };
  }
  if (action === "set_accept_dm") {
    await supabase
      .from("devices")
      .update({ accept_dm: Boolean(payload.value) })
      .eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { value: Boolean(payload.value) };
  }
  if (action === "set_link_global") {
    await supabase
      .from("devices")
      .update({ link_global: Boolean(payload.value) })
      .eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { value: Boolean(payload.value) };
  }
  if (action === "upgrade_model") {
    if (device.model_level >= MODEL_COLORS.length - 1) {
      throw new ActionError("你已解锁全部演化称号");
    }
    const next = MODEL_COLORS[device.model_level + 1];
    await rpcOne<number>(supabase, "spend_credits", {
      p_device: device.id,
      p_amount: next.price,
      p_reason: "model_color_upgrade",
      p_ref: null,
    });
    await supabase
      .from("devices")
      .update({ model_level: next.level, model_color: next.level })
      .eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { level: next.level };
  }
  if (action === "set_model_color") {
    const color = Math.max(0, Math.min(device.model_level, Number(payload.color) || 0));
    await supabase.from("devices").update({ model_color: color }).eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { color };
  }
  if (action === "boost") {
    await rpcOne<number>(supabase, "spend_credits", {
      p_device: device.id,
      p_amount: PRICES.dailyBoost,
      p_reason: "daily_boost",
      p_ref: null,
    });
    const today = new Date().toISOString().slice(0, 10);
    const sameDay = device.daily_date === today;
    await supabase
      .from("devices")
      .update({
        daily_date: today,
        daily_multimodal_used: sameDay ? device.daily_multimodal_used : 0,
        daily_multimodal_limit: sameDay
          ? device.daily_multimodal_limit + 10
          : 30,
      })
      .eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { limit: sameDay ? device.daily_multimodal_limit + 10 : 30 };
  }
  if (action === "generate_login_code") {
    let code = device.login_code;
    if (!code || payload.renew) {
      code = randomCode();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const duplicate = await supabase
          .from("devices")
          .select("id")
          .eq("login_code", code)
          .neq("id", device.id)
          .maybeSingle();
        if (!duplicate.data) break;
        code = randomCode();
      }
      await supabase.from("devices").update({ login_code: code }).eq("id", device.id).throwOnError();
    }
    return { code };
  }
  if (action === "login_code") {
    const code = assertString(payload.code, "转移码", 20).toUpperCase();
    const { data: target } = await supabase
      .from("devices")
      .select("id,auth_token")
      .eq("login_code", code)
      .maybeSingle();
    if (!target) throw new ActionError("转移码不存在或已失效", 404);
    await setSessionCookie(target as { id: string; auth_token: string });
    after(() => broadcastRefresh([device.id]));
    return { deviceId: target.id };
  }
  if (action === "logout_code") {
    await clearSessionCookie();
    const fresh = await getOrCreateDevice();
    after(() => broadcastRefresh([device.id]));
    return { deviceId: fresh.id };
  }
  if (action === "add_mute") {
    const word = clampText(assertString(payload.word, "屏蔽词", 40), 20);
    if (word.length < 1) throw new ActionError("请输入屏蔽词");
    const { count } = await supabase
      .from("mute_words")
      .select("id", { count: "exact", head: true })
      .eq("device_id", device.id);
    if ((count ?? 0) >= 30) throw new ActionError("最多添加 30 个屏蔽词");
    const { error } = await supabase
      .from("mute_words")
      .upsert({ device_id: device.id, word }, { onConflict: "device_id,word" });
    if (error) translateDbError(error);
    after(() => broadcastRefresh([device.id]));
    return { word };
  }
  if (action === "delete_mute") {
    const word = assertString(payload.word, "屏蔽词", 40);
    await supabase
      .from("mute_words")
      .delete()
      .eq("device_id", device.id)
      .eq("word", word).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { word };
  }
  if (action === "unblock") {
    const blockId = assertString(payload.blockId, "屏蔽项", 80);
    await supabase
      .from("worker_blocks")
      .delete()
      .eq("id", blockId)
      .eq("device_id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { blockId };
  }
  if (action === "notif_read") {
    const id = assertString(payload.id, "通知", 80);
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id)
      .eq("device_id", device.id).throwOnError();
    return { id };
  }
  if (action === "notif_read_all") {
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("device_id", device.id)
      .is("read_at", null).throwOnError();
    return { ok: true };
  }
  if (action === "appeal") {
    const reportId = assertString(payload.reportId, "举报记录", 80);
    const text = clampText(assertString(payload.text, "申诉理由", 400), 200);
    if (text.length < 3) throw new ActionError("请填写申诉理由");
    const { data: report } = await supabase
      .from("reports")
      .select("id,status")
      .eq("id", reportId)
      .maybeSingle();
    if (!report) throw new ActionError("举报记录不存在", 404);
    const { error } = await supabase.from("appeals").insert({
      report_id: reportId,
      device_id: device.id,
      text,
    });
    if (error) translateDbError(error);
    await supabase.from("notifications").insert({
      device_id: device.id,
      kind: "appeal_submitted",
      title: "申诉已提交",
      body: "运营会在核对内容后处理你的申诉。",
      data: { reportId },
    });
    after(() => broadcastRefresh([device.id]));
    return { reportId };
  }
  if (action === "erase_all") {
    await Promise.all([
      supabase.from("notifications").delete().eq("device_id", device.id),
      supabase.from("token_ledger").delete().eq("device_id", device.id),
      supabase.from("mute_words").delete().eq("device_id", device.id),
      supabase.from("worker_blocks").delete().eq("device_id", device.id),
      supabase.from("ratings").delete().eq("device_id", device.id),
      supabase.from("questions").delete().eq("device_id", device.id),
      supabase
        .from("projects")
        .delete()
        .or(`owner_device_id.eq.${device.id},worker_device_id.eq.${device.id}`),
      supabase
        .from("worker_sessions")
        .update({ online: false, current_question_id: null })
        .eq("device_id", device.id),
    ]);
    await supabase
      .from("devices")
      .update({
        display_name: "",
        credits: 0,
        revealed: false,
        adult: false,
        accept_dm: true,
        link_global: true,
        model_level: 0,
        model_color: 0,
        stats_answered: 0,
        stats_likes: 0,
        stats_down: 0,
        stats_perf: null,
        daily_multimodal_used: 0,
        daily_multimodal_limit: 20,
      })
      .eq("id", device.id).throwOnError();
    after(() => broadcastRefresh([device.id]));
    return { erased: true };
  }
  if (action === "ad_event") {
    await supabase.from("ad_events").insert({
      device_id: device.id,
      slot: assertString(payload.slot, "广告位", 40),
      event: assertString(payload.event, "事件", 40),
    });
    return { ok: true };
  }
  throw new ActionError("未知的设置操作", 400);
}

async function handleRanking(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const period = payload.period === "all" ? "all" : "week";
  const mode =
    payload.mode === "total" || !isMode(payload.mode) ? "total" : payload.mode;
  const since =
    period === "week"
      ? new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()
      : null;

  let questionQuery = supabase
    .from("questions")
    .select("id,mode,assigned_device_id,answered_at")
    .eq("status", "answered")
    .not("assigned_device_id", "is", null);
  if (since) questionQuery = questionQuery.gte("answered_at", since);
  if (mode !== "total") questionQuery = questionQuery.eq("mode", mode);
  const { data: questions } = await questionQuery.limit(2000);
  const questionRows = (questions ?? []) as Array<{
    id: string;
    mode: Mode;
    assigned_device_id: string;
  }>;
  const questionIds = questionRows.map((row) => row.id);
  const answers = questionIds.length
    ? await supabase
        .from("answers")
        .select("id,question_id,worker_device_id,is_demo,super_count")
        .in("question_id", questionIds)
    : { data: [] };
  const answerRows = ((answers.data ?? []) as Array<{
    id: string;
    question_id: string;
    worker_device_id: string;
    is_demo: boolean;
    super_count: number;
  }>).filter((answer) => !answer.is_demo);
  const answerIds = answerRows.map((answer) => answer.id);
  const ratings = answerIds.length
    ? await supabase
        .from("ratings")
        .select("answer_id,value,super_count")
        .in("answer_id", answerIds)
    : { data: [] };
  const ratingRows = (ratings.data ?? []) as Array<{
    answer_id: string;
    value: "up" | "down";
    super_count: number;
  }>;
  const answerMap = new Map(answerRows.map((row) => [row.id, row]));
  const scores = new Map<
    string,
    { up: number; down: number; answered: number; superCount: number; score: number }
  >();
  for (const answer of answerRows) {
    const current = scores.get(answer.worker_device_id) ?? {
      up: 0,
      down: 0,
      answered: 0,
      superCount: 0,
      score: 0,
    };
    current.answered += 1;
    current.superCount += answer.super_count;
    scores.set(answer.worker_device_id, current);
  }
  for (const rating of ratingRows) {
    const answer = answerMap.get(rating.answer_id);
    if (!answer) continue;
    const current = scores.get(answer.worker_device_id);
    if (!current) continue;
    if (rating.value === "up") current.up += 1;
    else current.down += 1;
  }
  for (const [workerId, current] of scores) {
    current.score = current.up * 3 + current.superCount * 5 + current.answered;
    scores.set(workerId, current);
  }
  const ranked = [...scores.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 50);
  const workerIds = ranked.map(([workerId]) => workerId);
  const devices = workerIds.length
    ? await supabase
        .from("devices")
        .select("id,display_name,model_color,model_level")
        .in("id", workerIds)
    : { data: [] };
  const deviceMap = new Map(
    ((devices.data ?? []) as Array<{
      id: string;
      display_name: string;
      model_color: number;
      model_level: number;
    }>).map((row) => [row.id, row]),
  );
  const list = ranked.map(([workerId, stats], index) => {
    const worker = deviceMap.get(workerId);
    return {
      rank: index + 1,
      id: workerId,
      name: worker?.display_name || "匿名碳基小模型",
      mv: worker?.model_color ?? 0,
      level: worker?.model_level ?? 0,
      up: stats.up,
      down: stats.down,
      answered: stats.answered,
      superCount: stats.superCount,
      score: stats.score,
      me: workerId === device.id,
    };
  });
  const mineIndex = list.findIndex((item) => item.me);
  return {
    mode,
    period,
    list,
    mine:
      mineIndex >= 0
        ? list[mineIndex]
        : { rank: null, up: 0, down: 0, answered: 0, score: 0 },
  };
}

async function handleCreateShare(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const questionId = assertString(payload.questionId, "问题", 80);
  const answerId = assertString(payload.answerId, "回答", 80);
  const { data: question } = await supabase
    .from("questions")
    .select("id,text,mode")
    .eq("id", questionId)
    .eq("device_id", device.id)
    .maybeSingle();
  const { data: answer } = await supabase
    .from("answers")
    .select("id,text,image_url,worker_device_id")
    .eq("id", answerId)
    .eq("question_id", questionId)
    .maybeSingle();
  if (!question || !answer) throw new ActionError("分享内容不存在", 404);
  const imageUrl = payload.imageDataUrl == null ? null
    : await uploadMedia(supabase, payload.imageDataUrl, "shares", "image");
  const { data: worker } = await supabase
    .from("devices")
    .select("model_color")
    .eq("id", answer.worker_device_id)
    .maybeSingle();
  let id = randomCode(10).toLowerCase();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await supabase.from("shares").select("id").eq("id", id).maybeSingle();
    if (!existing.data) break;
    id = randomCode(10).toLowerCase();
  }
  const { error } = await supabase.from("shares").insert({
    id,
    question_id: questionId,
    answer_id: answerId,
    device_id: device.id,
    question_text: question.text,
    answer_text: answer.text || "",
    image_url: imageUrl,
    model_color: worker?.model_color ?? 0,
  });
  if (error) translateDbError(error);
  return { id };
}

export async function handleAction(
  action: string,
  payload: Record<string, unknown>,
  device: DeviceRow,
) {
  const supabase = createAdminClient();

  if (action === "my_answers") {
    const offset = Math.max(0, Math.min(1_000_000, Math.floor(Number(payload.offset) || 0)));
    return listMyAnswers(supabase, device.id, offset);
  }
  if (action === "my_answer_conversation") {
    return myAnswerConversation(supabase, device.id, assertString(payload.answerId, "回答", 80));
  }

  if (action === "ask") return handleAsk(supabase, device, payload);
  if (action === "toggle_worker") return handleToggleWorker(supabase, device, payload);
  if (action === "answer") return handleAnswer(supabase, device, payload);
  if (action === "skip_job") return handleSkipJob(supabase, device, payload);
  if (action === "rate") return handleRate(supabase, device, payload);
  if (action === "super") return handleSuper(supabase, device, payload);
  if (action === "report_answer") return handleReportAnswer(supabase, device, payload);
  if (action === "report_question") return handleReportQuestion(supabase, device, payload);
  if (action === "create_project") return handleCreateProject(supabase, device, payload);
  if (action === "project_get") return handleProjectGet(supabase, device, payload);
  if (action === "project_send") return handleProjectSend(supabase, device, payload);
  if (action === "project_answer") return handleProjectAnswer(supabase, device, payload);
  if (action === "ranking") return handleRanking(supabase, device, payload);
  if (action === "create_share") return handleCreateShare(supabase, device, payload);
  if (
    action === "project_cancel" ||
    action === "project_block" ||
    action === "project_delete" ||
    action === "project_rate" ||
    action === "project_super" ||
    action === "project_new_thread" ||
    action === "project_report"
  ) {
    return handleProjectAction(supabase, device, action, payload);
  }
  if (
    action === "set_name" ||
    action === "set_adult" ||
    action === "set_accept_dm" ||
    action === "set_link_global" ||
    action === "upgrade_model" ||
    action === "set_model_color" ||
    action === "boost" ||
    action === "generate_login_code" ||
    action === "login_code" ||
    action === "logout_code" ||
    action === "add_mute" ||
    action === "delete_mute" ||
    action === "unblock" ||
    action === "notif_read" ||
    action === "notif_read_all" ||
    action === "appeal" ||
    action === "erase_all" ||
    action === "ad_event"
  ) {
    return handleSettings(supabase, device, action, payload);
  }
  throw new ActionError("未知操作", 400, "UNKNOWN_ACTION");
}
