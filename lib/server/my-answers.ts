import type { SupabaseClient } from "@supabase/supabase-js";
import type { DeviceRow, MyAnswerSummary, QuestionRecord } from "../types";
import { buildAnswerRecord, toQuestionRecord } from "./state";

export async function listMyAnswers(db: SupabaseClient, deviceId: string, offset: number) {
  const { data, error } = await db.from("answers")
    .select("id,question_id,text,speech_text,image_url,audio_url,draw_ms,created_at")
    .eq("worker_device_id", deviceId)
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + 20);
  if (error) throw error;
  const rows = data ?? [];
  const page = rows.slice(0, 20);
  const { data: questions, error: questionError } = page.length
    ? await db.from("questions").select("id,text,mode").in("id", page.map((a) => a.question_id))
    : { data: [], error: null };
  if (questionError) throw questionError;
  const byId = new Map((questions ?? []).map((q) => [q.id, q]));
  const items: MyAnswerSummary[] = page.flatMap((answer) => {
    const question = byId.get(answer.question_id);
    return question ? [{ answer_id: answer.id, question_id: question.id,
      question_text: question.text, answer_text: answer.text || answer.speech_text || "",
      mode: answer.audio_url ? "voice" : answer.image_url ? (answer.draw_ms != null ? "draw" : "photo") : "normal", created_at: answer.created_at }] : [];
  });
  return { items, nextOffset: rows.length > 20 ? offset + 20 : null };
}

export async function myAnswerConversation(db: SupabaseClient, device: DeviceRow, answerId: string): Promise<QuestionRecord[]> {
  const deviceId = device.id;
  const { data: own, error: ownError } = await db.from("answers").select("question_id")
    .eq("id", answerId).eq("worker_device_id", deviceId).maybeSingle();
  if (ownError) throw ownError;
  if (!own) throw new Error("找不到这条回答");
  const { data: target, error: targetError } = await db.from("questions").select("*")
    .eq("id", own.question_id).maybeSingle();
  if (targetError) throw targetError;
  if (!target) throw new Error("找不到对应对话");
  return readTurns(db, device, target);
}

// A commission opens the existing room only through the latest message
// addressed to this worker. Later turns and other recipients' messages stay private.
export async function receivedCommission(db: SupabaseClient, device: DeviceRow, roomId: string) {
  const { data: target } = await db.from("questions").select("device_id,room_id,created_at")
    .eq("requested_worker_id", device.id).eq("room_id", roomId)
    .in("status", ["queued", "answered"]).order("created_at", { ascending: false }).limit(1).maybeSingle().throwOnError();
  if (!target) return null;
  return readTurns(db, device, target, target.created_at);
}

async function readTurns(db: SupabaseClient, device: DeviceRow,
  target: { room_id: string; device_id: string }, through?: string): Promise<QuestionRecord[]> {
  const deviceId = device.id;
  const rows: Array<Parameters<typeof toQuestionRecord>[0]> = [];
  for (let offset = 0; ; offset += 200) {
    const query = db.from("questions").select("*")
      .eq("room_id", target.room_id).eq("device_id", target.device_id)
      .or(`requested_worker_id.is.null,requested_worker_id.eq.${deviceId}`)
      .order("created_at", { ascending: true }).order("id", { ascending: true })
      .range(offset, offset + 199);
    if (through) query.lte("created_at", through).neq("status", "cancelled");
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data ?? []) as typeof rows);
    if (!data || data.length < 200) break;
  }
  const answers: Array<Parameters<typeof buildAnswerRecord>[0]> = [];
  for (let offset = 0; offset < rows.length; offset += 200) {
    const { data, error } = await db.from("answers").select("*")
      .in("question_id", rows.slice(offset, offset + 200).map((q) => q.id));
    if (error) throw error;
    answers.push(...(data ?? []) as typeof answers);
  }
  const { data: workers, error: workerError } = answers.length ? await db.from("devices")
    .select("id,display_name,model_color,model_level")
    .in("id", [...new Set(answers.map((a) => a.worker_device_id))]) : { data: [], error: null };
  if (workerError) throw workerError;
  const workerMap = new Map((workers ?? []).map((w) => [w.id, w]));
  const answerMap = new Map(answers.map((a) => [a.question_id,
    buildAnswerRecord(a, workerMap.get(a.worker_device_id), [], deviceId)]));
  return rows.map((q) => toQuestionRecord(q, answerMap.get(q.id) ?? null, device));
}
