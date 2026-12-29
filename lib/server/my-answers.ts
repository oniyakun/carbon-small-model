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
  const rows: Array<Parameters<typeof toQuestionRecord>[0]> = [];
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await db.from("questions").select("*")
      .eq("room_id", target.room_id).eq("device_id", target.device_id)
      .order("created_at", { ascending: true }).order("id", { ascending: true })
      .range(offset, offset + 199);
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
  const { data: workers, error: workerError } = await db.from("devices")
    .select("id,display_name,model_color,model_level")
    .in("id", [...new Set(answers.map((a) => a.worker_device_id))]);
  if (workerError) throw workerError;
  const workerMap = new Map((workers ?? []).map((w) => [w.id, w]));
  const answerMap = new Map(answers.map((a) => [a.question_id,
    buildAnswerRecord(a, workerMap.get(a.worker_device_id), [], deviceId)]));
  return rows.map((q) => toQuestionRecord(q, answerMap.get(q.id) ?? null, device));
}
