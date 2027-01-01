import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MODEL_TITLES, nextModelTitle, PRICES, type Mode } from "../config";
import { clearSessionCookie, createLoginCode, getOrCreateDevice, setSessionCookie } from "../auth";
import { broadcastRefresh } from "../realtime";
import { createAdminClient } from "../supabase/admin";
import type { DeviceRow, FavoriteModel, ProjectDetail, ProjectMessage, ProjectSummary, ProjectThread } from "../types";
import { clampText, isMode, randomCode } from "../utils";
import { MediaError, uploadDataUrl } from "./media";
import { flushCommissionMail } from "./mail";
import { listMyAnswers, myAnswerConversation, receivedCommission } from "./my-answers";
import { olderQuestions, roomForQuestion, syncWorker } from "./state";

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

function roomPending() {
  return new ActionError("上一条还在等回答。收到回答或取消后，就能发送下一条。", 409, "ROOM_PENDING");
}

function translateDbError(error: unknown): never {
  const message = errorText(error);
  if (message.includes("ROOM_PENDING") || message.includes("questions_one_pending_per_room")) {
    throw roomPending();
  }
  if (message.includes("ALREADY_FAVORITE") || message.includes("favorite_models_pkey")) {
    throw new ActionError("Ta 已经是你喜欢的小模型了", 409, "ALREADY_FAVORITE");
  }
  if (message.includes("MODEL_UNAVAILABLE") || message.includes("MODEL_NOT_SAVED")) {
    throw new ActionError("这位小模型暂时不能接收委托，请换一位试试。", 409, "MODEL_UNAVAILABLE");
  }
  if (message.includes("MEDIA_QUOTA")) throw new ActionError("今日委托附件额度已用完", 402);
  if (message.includes("COMPLAINT_LIMIT")) throw new ActionError("24 小时内最多提交 5 条投诉与反馈", 429);
  if (message.includes("APPEAL_EXISTS")) throw new ActionError("这条举报已经申诉过了", 409);
  if (message.includes("REPORT_DISMISSED")) throw new ActionError("这条举报未成立，无需申诉", 409);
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
  if (message.includes("PROMPT_CHANGED")) {
    throw new ActionError("接题状态刚刚发生了变化，已保留问题，请确认最新状态后再取消。", 409, "PROMPT_CHANGED");
  }
  if (message.includes("QUESTION_CANCELLED")) {
    throw new ActionError("提问者已取消这道题。", 409, "QUESTION_CANCELLED");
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
  folder: "answers" | "projects" | "shares" | "questions",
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

function replyPreference(payload: Record<string, unknown>) {
  if (payload.preference === "any") return "any";
  if (isMode(payload.preference)) return payload.preference;
  return isMode(payload.mode) ? payload.mode : "any";
}

function promptText(payload: Record<string, unknown>) {
  const text = typeof payload.text === "string" ? clampText(payload.text.trim(), 200) : "";
  if (text) return text;
  if (payload.imageDataUrl != null) return "[图片]";
  if (payload.audioDataUrl != null) return "[语音]";
  throw new ActionError("请输入文字、添加图片或录制语音");
}

async function messageMedia(
  db: SupabaseClient,
  payload: Record<string, unknown>,
  folder: "answers" | "projects" | "questions",
  device: DeviceRow,
) {
  const image = payload.imageDataUrl != null;
  const voice = payload.audioDataUrl != null;
  if (image && voice) throw new ActionError("一次只能添加一张图片或一条语音");
  if (!image && !voice) {
    if (typeof payload.text !== "string" || !payload.text.trim()) throw new ActionError("请输入回答");
    return { imageUrl: null, audioUrl: null, uploadedPath: null };
  }
  if (device.restricted) throw new ActionError("当前账号仅可发送文字", 403);
  if (!device.adult) throw new ActionError("请先确认已满 18 周岁", 403, "ADULT_REQUIRED");
  const upload = image
    ? await uploadMedia(db, payload.imageDataUrl, folder, "image")
    : await uploadMedia(db, payload.audioDataUrl, folder, "voice");
  return { imageUrl: image ? upload.url : null, audioUrl: voice ? upload.url : null, uploadedPath: upload.path };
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
  if (!project) throw new ActionError("对话不存在", 404);
  if (
    project.owner_device_id !== deviceId &&
    project.worker_device_id !== deviceId
  ) {
    throw new ActionError("没有权限查看这段对话", 403);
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
  const text = promptText(payload);
  const level = Math.max(1, Math.min(5, Math.trunc(Number(payload.level)) || 3));
  const newRoom = Boolean(payload.newRoom);
  const recipient = payload.recipient == null ? null : assertString(payload.recipient, "小模型", 80);
  if (recipient !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(recipient)) {
    throw new ActionError("请选择有效的小模型", 400);
  }
  const roomId = typeof payload.roomId === "string" && payload.roomId ? payload.roomId : null;
  if (roomId && !newRoom) {
    // Check with ownership in one read, before decoding or storing any attachment.
    const { data: room } = await supabase.from("rooms").select("id,questions(id)")
      .eq("id", roomId).eq("device_id", device.id)
      .in("questions.status", ["queued", "assigned"]).maybeSingle().throwOnError();
    if (!room) throw new ActionError("找不到这段对话，请新建对话后再试。", 404);
    if (room.questions.length) throw roomPending();
  }
  const context = Array.isArray(payload.context)
    ? payload.context.filter((id): id is string => typeof id === "string").slice(-3)
    : [];

  const reuse = typeof payload.sourceQuestionId === "string" ? payload.sourceQuestionId : null;
  const attachment = !!reuse || payload.imageDataUrl != null || payload.audioDataUrl != null;
  if (recipient && attachment) {
    // A pending upload may race with a block or removal. Check again in the RPC.
    const { data: allowed } = await supabase.from("favorite_models").select("worker_id")
      .eq("owner_id", device.id).eq("worker_id", recipient).maybeSingle().throwOnError();
    if (!allowed) throw new ActionError("请先添加这位小模型", 403);
    if (device.daily_date === new Date().toISOString().slice(0, 10) &&
        device.daily_multimodal_used >= device.daily_multimodal_limit) throw new ActionError("今日委托附件额度已用完", 402);
  }
  if (!recipient && device.credits < (attachment ? 2 : 1)) throw new ActionError("算力余额不足", 402, "INSUFFICIENT_CREDITS");
  let imageUrl: string | null = null;
  let audioUrl: string | null = null;
  let uploadedPath: string | null = null;
  if (reuse) {
    if (device.restricted || !device.adult) throw new ActionError("当前账号无法使用附件", 403);
    // Never trust a URL supplied by the browser. Reuse only this user's stored object.
    const { data: original } = await supabase.from("questions").select("request_image_url,request_audio_url")
      .eq("id", reuse).eq("device_id", device.id).eq("room_id", roomId).maybeSingle();
    if (!original?.request_image_url && !original?.request_audio_url) throw new ActionError("原附件已不可用，请重新添加。", 404);
    imageUrl = original.request_image_url;
    audioUrl = original.request_audio_url;
  } else {
    ({ imageUrl, audioUrl, uploadedPath } = await messageMedia(supabase, payload, "questions", device));
  }
  const created = await rpcOne<{
    question_id: string;
    room_id: string;
    new_credits: number;
    expires_at: string | null;
  }>(supabase, recipient ? "send_model_prompt" : "send_prompt", {
    p_device: device.id,
    p_room: newRoom ? null : roomId,
    p_text: text,
    p_preference: replyPreference(payload),
    ...(recipient ? { p_worker: recipient } : { p_level: level }),
    p_context: context,
    p_image: imageUrl,
    p_audio: audioUrl,
  }).catch((error: unknown) => {
    // Another tab can win during an upload. Never remove a reused file or
    // assume a failed network response means the database did not commit.
    const path = uploadedPath;
    if (path && error instanceof ActionError && error.status < 500) {
      after(async () => {
        const { error: cleanupError } = await supabase.storage.from("media").remove([path]);
        if (cleanupError) console.warn("Could not remove rejected question attachment");
      });
    }
    throw error;
  });

  if (recipient) {
    after(() => broadcastRefresh([device.id, recipient]));
    after(flushCommissionMail);
  } else {
    after(() => broadcastRefresh([device.id], true));
    if (!newRoom && roomId === created.room_id) {
      after(() => notifyFollowUp(supabase, device.id, roomId, created.question_id));
    }
  }
  return {
    questionId: created.question_id,
    roomId: created.room_id,
    credits: created.new_credits,
    expiresAt: created.expires_at, imageUrl, audioUrl,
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

  if (!online) {
    const owner = await rpcOne<string | null>(supabase, "release_prompt", {
      p_device: device.id, p_question: null, p_leave: true,
    });
    after(() => broadcastRefresh(owner ? [device.id, owner] : [device.id], !!owner));
    return { online };
  }
  const session = await syncWorker(supabase, device.id, true);
  return { online: session.online, modes: session.modes };
}

async function cancelQuestion(db: SupabaseClient, device: DeviceRow, payload: Record<string, unknown>) {
  const id = assertString(payload.questionId, "问题", 48);
  const expected = payload.status;
  const assignedAt = payload.assignedAt;
  if (!/^[0-9a-f-]{36}$/i.test(id) || (expected !== "assigned" && expected !== "queued") ||
      (expected === "assigned" && (typeof assignedAt !== "string" || !Number.isFinite(Date.parse(assignedAt))))) {
    throw new ActionError("取消信息无效，请刷新后重试。");
  }
  const result = await rpcOne<{ refund: number; worker?: string; already: boolean; cancelledAt: string }>(
    db, "cancel_prompt", {
      p_device: device.id, p_question: id, p_expected: expected,
      p_assigned_at: expected === "assigned" ? assignedAt : null,
    },
  );
  if (!result.already) after(() => broadcastRefresh(result.worker ? [device.id, result.worker] : [device.id]));
  return { id, refund: result.refund, already: result.already, cancelledAt: result.cancelledAt };
}

async function handleAnswer(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
  direct = false,
) {
  const questionId = assertString(payload.questionId, "任务", 80);
  const text = typeof payload.text === "string" ? payload.text.trim().slice(0, 2000) : "";
  const { data: question } = await supabase.from("questions")
    .select("device_id,deadline").eq("id", questionId)
    .eq(direct ? "requested_worker_id" : "assigned_device_id", device.id)
    .eq("status", direct ? "queued" : "assigned").maybeSingle().throwOnError();
  if (!question) throw new ActionError("该问题已结束或转交他人", 409);
  if (question.deadline && Date.parse(question.deadline) <= Date.now()) throw new ActionError("任务已超时", 410);
  const { imageUrl, audioUrl } = await messageMedia(supabase, payload, "answers", device);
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
    after(() => broadcastRefresh([device.id, question.device_id]));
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
    if (error instanceof ActionError) throw error;
    translateDbError(error);
  }
}

async function handleSkipJob(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const questionId = assertString(payload.questionId, "任务", 80);
  const owner = await rpcOne<string | null>(supabase, "release_prompt", {
    p_device: device.id, p_question: questionId, p_leave: false,
  });
  after(() => broadcastRefresh(owner ? [device.id, owner] : [device.id], true));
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
      subject_device_id: answer.worker_device_id,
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
  direct = false,
) {
  const questionId = assertString(payload.questionId, "问题", 80);
  const reason = assertString(payload.reason, "原因", 80);
  if (!reason) throw new ActionError("请选择举报原因");
  const block = Boolean(payload.block);
  const { data: question } = await supabase
    .from("questions")
    .select("id,device_id")
    .eq("id", questionId)
    .eq(direct ? "requested_worker_id" : "assigned_device_id", device.id)
    .eq("status", direct ? "queued" : "assigned")
    .maybeSingle().throwOnError();
  if (!question) throw new ActionError("问题不存在", 404);
  const { data: report, error } = await supabase
    .from("reports")
    .insert({
      reporter_device_id: device.id,
      target_type: "question",
      target_id: questionId,
      subject_device_id: question.device_id,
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
  if (direct && block) {
    await rpcOne(supabase, "cancel_prompt", {
      p_device: question.device_id, p_question: questionId, p_expected: "queued", p_assigned_at: null,
    });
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

async function addFavoriteModel(db: SupabaseClient, device: DeviceRow, payload: Record<string, unknown>) {
  const answerId = assertString(payload.answerId, "回答", 80);
  const result = await rpcOne<{ model: FavoriteModel; credits: number }>(db, "add_favorite_model", {
    p_owner: device.id, p_answer: answerId,
  });
  // A favorite is an anonymous in-app event, never a commission or an email.
  after(() => broadcastRefresh([device.id, result.model.id]));
  return result;
}

async function handleProjectGet(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const projectId = assertString(payload.projectId, "对话", 80);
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
    messages: ((messagesResult.data ?? []) as ProjectMessage[]).map(message => {
      if (device.adult && !device.restricted) return message;
      return { ...message, request_locked: !!(message.request_audio_url || message.request_image_url),
        request_audio_url: null, request_image_url: null,
        media_locked: !!(message.answer_audio_url || message.answer_image_url),
        answer_audio_url: null, answer_image_url: null };
    }),
  };
  return detail;
}

async function handleProjectSend(
  supabase: SupabaseClient,
  device: DeviceRow,
  payload: Record<string, unknown>,
) {
  const projectId = assertString(payload.projectId, "对话", 80);
  const project = await getProjectForDevice(supabase, projectId, device.id);
  if (project.owner_device_id !== device.id) {
    throw new ActionError("只有委托方可以发送委托", 403);
  }
  if (project.status !== "active") throw new ActionError("对话当前不可用", 409);
  const text = promptText(payload);
  const threadId = assertString(payload.threadId, "话题", 80);
  const { data: thread } = await supabase.from("project_threads").select("id")
    .eq("id", threadId).eq("project_id", projectId).eq("archived", false).maybeSingle();
  if (!thread) throw new ActionError("话题不存在", 404);
  if ((payload.imageDataUrl != null || payload.audioDataUrl != null) &&
      device.daily_date === new Date().toISOString().slice(0, 10) &&
      device.daily_multimodal_used >= device.daily_multimodal_limit) {
    throw new ActionError("今日委托附件额度已用完", 402);
  }
  const { imageUrl, audioUrl } = await messageMedia(supabase, payload, "projects", device);
  const message = await rpcOne<ProjectMessage>(supabase, "send_project_prompt", {
    p_device: device.id, p_project: projectId, p_thread: threadId, p_text: text,
    p_image: imageUrl, p_audio: audioUrl, p_preference: replyPreference(payload),
  });
  after(() => broadcastRefresh([device.id, project.worker_device_id]));
  after(flushCommissionMail);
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
    throw new ActionError("无法回复这条委托", 403);
  }
  const { imageUrl, audioUrl } = await messageMedia(supabase, payload, "projects", device);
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
  const projectId = assertString(payload.projectId, "对话", 80);
  const project = await getProjectForDevice(supabase, projectId, device.id);

  if (project.status !== "active" && action !== "project_delete" && action !== "project_report") {
    throw new ActionError("对话已结束，仅可查看记录。", 409);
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
      title: "收到委托超级赞",
      body: "你的委托回复被超级点赞了，算力余额 +1。",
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
    const messageId = assertString(payload.messageId, "委托消息", 80);
    const reason = assertString(payload.reason, "原因", 80);
    if (!reason) throw new ActionError("请选择举报原因");
    const isOwner = project.owner_device_id === device.id;
    const target = isOwner ? project.worker_device_id : project.owner_device_id;
    const { data: message } = await supabase.from("project_messages").select("id,status")
      .eq("project_id", projectId).eq("id", messageId).maybeSingle();
    if (!message || (isOwner && message.status !== "answered")) throw new ActionError("找不到要举报的委托消息", 404);
    const block = Boolean(payload.block);
    const { data: report, error } = await supabase
      .from("reports")
      .insert({
        reporter_device_id: device.id,
        target_type: "project_message",
        target_id: messageId,
        subject_device_id: target,
        reason,
        block_target: block,
      })
      .select("id")
      .single();
    if (error || !report) throw error ?? new ActionError("举报失败");
    await supabase.from("notifications").insert({
      device_id: target, kind: "project_reported", title: "你的委托消息被举报",
      body: `原因：${reason}`, data: { reportId: report.id, messageId },
    });
    if (block) {
      await supabase
        .from("projects")
        .update({ status: "blocked" })
        .eq("id", projectId).throwOnError();
    }
    after(() => broadcastRefresh([device.id, project.owner_device_id, project.worker_device_id]));
    return { reportId: report.id };
  } else {
    throw new ActionError("未知的对话操作", 400);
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
    const next = nextModelTitle(device.model_level);
    if (!next) throw new ActionError("你已解锁全部称号");
    if (payload.level !== undefined && payload.level !== next.level) {
      throw new ActionError("称号进度已更新，请重新确认。", 409);
    }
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
    const color = payload.color;
    if (typeof color !== "number" || !Number.isInteger(color) || !MODEL_TITLES[color] || color > device.model_level) {
      throw new ActionError("请先解锁这个称号。");
    }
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
  if (device.account && ["generate_login_code", "login_code", "logout_code"].includes(action)) {
    throw new ActionError("已注册账号请使用邮箱登录或退出。", 403);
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
        code = createLoginCode();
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
  if (action === "complaint") {
    const text = assertString(payload.text, "投诉与反馈", 501);
    if (text.length < 5 || text.length > 500) throw new ActionError("请填写 5–500 字的具体情况");
    const complaintId = await rpcOne<string>(supabase, "submit_complaint", { p_device: device.id, p_text: text });
    after(() => broadcastRefresh([device.id]));
    return { complaintId };
  }
  if (action === "appeal") {
    const reportId = assertString(payload.reportId, "举报记录", 80);
    const text = clampText(assertString(payload.text, "申诉理由", 400), 200);
    if (text.length < 3) throw new ActionError("请填写申诉理由");
    await rpcOne<string>(supabase, "submit_appeal", {
      p_device: device.id, p_report: reportId, p_text: text,
    });
    after(() => broadcastRefresh([device.id]));
    return { reportId };
  }
  if (action === "erase_all") {
    await Promise.all([
      supabase.from("notifications").delete().eq("device_id", device.id),
      supabase.from("favorite_models").delete().or(`owner_id.eq.${device.id},worker_id.eq.${device.id}`).throwOnError(),
      supabase.from("questions").update({ status: "cancelled", cancelled_at: new Date().toISOString() })
        .eq("requested_worker_id", device.id).eq("status", "queued").throwOnError(),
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
        .update({ online: false, current_question_id: null, timeout_streak: 0 })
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
        .select("id,question_id,worker_device_id,is_demo,super_count,audio_url,image_url,draw_ms")
        .in("question_id", questionIds)
    : { data: [] };
  const answerRows = ((answers.data ?? []) as Array<{
    id: string;
    question_id: string;
    worker_device_id: string;
    is_demo: boolean;
    super_count: number;
    audio_url: string | null;
    image_url: string | null;
    draw_ms: number | null;
  }>).filter((answer) => {
    const actual = answer.audio_url ? "voice" : answer.image_url ? (answer.draw_ms != null ? "draw" : "photo") : "normal";
    return !answer.is_demo && (mode === "total" || mode === actual);
  });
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
    : (await uploadMedia(supabase, payload.imageDataUrl, "shares", "image")).url;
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

  if (action === "older_questions") return olderQuestions(supabase, device, assertString(payload.cursor, "对话", 48));
  if (action === "my_answers") {
    const offset = Math.max(0, Math.min(1_000_000, Math.floor(Number(payload.offset) || 0)));
    return listMyAnswers(supabase, device.id, offset);
  }
  if (action === "my_answer_conversation") {
    return myAnswerConversation(supabase, device, assertString(payload.answerId, "回答", 80));
  }

  if (action === "answer_room") {
    const records = await roomForQuestion(supabase, device, assertString(payload.questionId, "问题", 48));
    if (!records) throw new ActionError("这段对话已不可用。", 404);
    return records;
  }
  if (action === "cancel_question") return cancelQuestion(supabase, device, payload);
  if (action === "ask") return handleAsk(supabase, device, payload);
  if (action === "toggle_worker") return handleToggleWorker(supabase, device, payload);
  if (action === "answer") return handleAnswer(supabase, device, payload);
  if (action === "skip_job") return handleSkipJob(supabase, device, payload);
  if (action === "rate") return handleRate(supabase, device, payload);
  if (action === "super") return handleSuper(supabase, device, payload);
  if (action === "report_answer") return handleReportAnswer(supabase, device, payload);
  if (action === "report_question") return handleReportQuestion(supabase, device, payload);
  if (action === "add_favorite_model") return addFavoriteModel(supabase, device, payload);
  if (action === "commission_get") {
    const roomId = assertString(payload.roomId, "对话", 48);
    const records = await receivedCommission(supabase, device, roomId);
    if (!records) throw new ActionError("这条委托已撤回或不可用", 404);
    return records;
  }
  if (action === "commission_answer") return handleAnswer(supabase, device, payload, true);
  if (action === "commission_report") return handleReportQuestion(supabase, device, payload, true);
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
    action === "complaint" ||
    action === "appeal" ||
    action === "erase_all" ||
    action === "ad_event"
  ) {
    return handleSettings(supabase, device, action, payload);
  }
  throw new ActionError("未知操作", 400, "UNKNOWN_ACTION");
}
