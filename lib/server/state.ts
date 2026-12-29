import { createHmac } from "node:crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PUBLIC_DEVICE_COLUMNS } from "../auth";
import { broadcastRefresh } from "../realtime";
import { createAdminClient } from "../supabase/admin";
import { mailReady, verificationReady } from "./mail";
import type {
  AnswerRecord,
  AppState,
  BlockRecord,
  DeviceRow,
  LedgerRecord,
  NotificationRecord,
  ProjectSummary,
  QuestionRecord,
  PromptContent,
} from "../types";
import type { Mode } from "../config";

type DbQuestion = PromptContent & {
  id: string;
  room_id: string;
  device_id: string;
  text: string;
  mode: Mode;
  thinking_level: number;
  status: QuestionRecord["status"];
  assigned_device_id: string | null;
  deadline: string | null;
  reward: number;
  created_at: string;
  assigned_at: string | null;
  answered_at: string | null;
  expires_at: string;
};

type DbAnswer = {
  id: string;
  question_id: string;
  worker_device_id: string;
  text: string;
  image_url: string | null;
  audio_url: string | null;
  speech_text: string | null;
  voice_effect: number;
  duration_secs: number | null;
  draw_ms: number | null;
  blur: boolean;
  is_demo: boolean;
  super_count: number;
  created_at: string;
};

type DbRating = {
  answer_id: string;
  device_id: string;
  value: "up" | "down";
  super_count: number;
};

type DbProject = {
  id: string;
  owner_device_id: string;
  worker_device_id: string;
  title: string;
  status: ProjectSummary["status"];
  unread_owner: number;
  unread_worker: number;
  updated_at: string;
};

const CONTEXT_TURN_LIMIT = 6;

// Keep system messages consistent for both old and new notifications.
function formatNotification(item: NotificationRecord): NotificationRecord {
  switch (item.kind) {
    case "answer":
      return { ...item, title: "你的问题有回答了", body: item.body || "打开对话，看看对方发来的回答。" };
    case "project":
      return { ...item, title: "有人想继续和你聊", body: "你收到了一份长期项目委托。" };
    case "project_answer":
      return { ...item, title: "长期项目有新回复", body: "对方回复了你的项目消息。" };
    case "super_like":
      return { ...item, title: "收到超级赞", body: "有人给你的回答送了一个超级赞，你获得了 1 算力。" };
    case "rating":
      return item.data?.value === "up"
        ? { ...item, title: "收到一个赞", body: "有人赞同你的回答。" }
        : { ...item, title: "收到一条反馈", body: "有人对你的回答点了不赞同。" };
    default:
      return item;
  }
}

export function buildAnswerRecord(
  answer: DbAnswer,
  worker: { display_name: string; model_color: number; model_level: number } | undefined,
  ratings: DbRating[],
  deviceId: string,
): AnswerRecord {
  const mine = ratings.find((rating) => rating.device_id === deviceId);
  return {
    id: answer.id,
    question_id: answer.question_id,
    worker_device_id: answer.worker_device_id,
    worker_name: worker?.display_name || "匿名碳基小模型",
    worker_color: worker?.model_color ?? 0,
    worker_level: worker?.model_level ?? 0,
    text: answer.text,
    image_url: answer.image_url,
    audio_url: answer.audio_url,
    speech_text: answer.speech_text,
    voice_effect: answer.voice_effect,
    duration_secs: answer.duration_secs,
    draw_ms: answer.draw_ms,
    blur: answer.blur,
    is_demo: answer.is_demo,
    super_count: answer.super_count,
    up_count: ratings.filter((rating) => rating.value === "up").length,
    down_count: ratings.filter((rating) => rating.value === "down").length,
    my_rating: mine?.value ?? null,
    my_super_count: mine?.super_count ?? 0,
    created_at: answer.created_at,
  };
}

export function toQuestionRecord(
  question: DbQuestion,
  answer: AnswerRecord | null,
  viewer: Pick<DeviceRow, "adult" | "restricted">,
): QuestionRecord {
  const lock = !viewer.adult || viewer.restricted;
  return {
    request_image_url: lock ? null : question.request_image_url,
    request_audio_url: lock ? null : question.request_audio_url,
    request_locked: lock && !!(question.request_image_url || question.request_audio_url),
    reply_preference: question.reply_preference ?? question.mode,
    id: question.id,
    room_id: question.room_id,
    text: question.text,
    mode: question.mode,
    thinking_level: question.thinking_level,
    status: question.status,
    created_at: question.created_at,
    assigned_at: question.assigned_at,
    answered_at: question.answered_at,
    deadline: question.deadline,
    expires_at: question.expires_at,
    reward: question.reward,
    assigned_device_id: question.assigned_device_id,
    answer: lock && answer && (answer.image_url || answer.audio_url)
      ? { ...answer, image_url: null, audio_url: null, media_locked: true } : answer,
  };
}

export async function olderQuestions(db: SupabaseClient, viewer: DeviceRow, cursor: string) {
  const { data: anchor } = await db.from("questions").select("id,created_at")
    .eq("device_id", viewer.id).eq("id", cursor).maybeSingle().throwOnError();
  if (!anchor) return { questions: [], more: false };
  const { data } = await db.from("questions").select("*").eq("device_id", viewer.id)
    .or(`created_at.lt.${anchor.created_at},and(created_at.eq.${anchor.created_at},id.lt.${anchor.id})`)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(61).throwOnError();
  const records = (data ?? []).slice(0, 60) as DbQuestion[];
  if (!records.length) return { questions: [], more: false };
  const { data: raw } = await db.from("answers").select("*").in("question_id", records.map(q => q.id)).throwOnError();
  const answers = (raw ?? []) as DbAnswer[];
  const byQuestion = new Map<string, AnswerRecord>();
  if (answers.length) {
    const [workers, ratings] = await Promise.all([
      db.from("devices").select("id,display_name,model_color,model_level")
        .in("id", [...new Set(answers.map(a => a.worker_device_id))]).throwOnError(),
      db.from("ratings").select("answer_id,device_id,value,super_count")
        .in("answer_id", answers.map(a => a.id)).throwOnError(),
    ]);
    const workerMap = new Map(workers.data.map(worker => [worker.id, worker]));
    for (const answer of answers) {
      byQuestion.set(answer.question_id, buildAnswerRecord(answer, workerMap.get(answer.worker_device_id),
        ratings.data.filter(r => r.answer_id === answer.id), viewer.id));
    }
  }
  return { questions: records.map(q => toQuestionRecord(q, byQuestion.get(q.id) ?? null, viewer)),
    more: data.length > records.length };
}

async function claimIfAvailable(
  supabase: SupabaseClient,
  deviceId: string,
  online: boolean,
  currentQuestionId: string | null,
) {
  if (!online || currentQuestionId) return;
  const { data } = await supabase.rpc("claim_prompt", { p_device: deviceId }).throwOnError();
  const asker = data?.[0]?.device_id;
  if (asker) after(() => broadcastRefresh([asker]));
}

export async function buildAppState(
  deviceInput: DeviceRow,
  options: { claim?: boolean } = {},
): Promise<AppState> {
  const supabase = createAdminClient();
  const deviceId = deviceInput.id;

  const [worker, deviceResult] = await Promise.all([
    supabase.from("worker_sessions").select("*").eq("device_id", deviceId).maybeSingle().throwOnError(),
    supabase.from("devices").update({ last_seen: new Date().toISOString() })
      .eq("id", deviceId).select(PUBLIC_DEVICE_COLUMNS).single().throwOnError(),
    supabase.rpc("expire_prompts").throwOnError(),
  ]);
  let session = worker.data;
  if (!session) {
    const inserted = await supabase
      .from("worker_sessions")
      .insert({ device_id: deviceId, modes: ["normal"] })
      .select("*")
      .single();
    session = inserted.data;
  }

  // An expired or completed question must not keep the worker's desk occupied.
  const heldQuestionId = session?.current_question_id as string | null;
  if (heldQuestionId) {
    const { data: held, error } = await supabase
      .from("questions")
      .select("status,assigned_device_id")
      .eq("id", heldQuestionId)
      .maybeSingle();
    if (!error && (!held || held.status !== "assigned" || held.assigned_device_id !== deviceId)) {
      const cleared = await supabase
        .from("worker_sessions")
        .update({ current_question_id: null })
        .eq("device_id", deviceId)
        .eq("current_question_id", heldQuestionId)
        .select("*")
        .maybeSingle();
      if (cleared.data) session = cleared.data;
    }
  }

  const workerOnline = Boolean(session?.online);
  const workerModes = ((session?.modes as string[] | undefined) ?? ["normal"]).filter(
    (mode): mode is Mode =>
      ["normal", "photo", "draw", "voice"].includes(mode),
  );

  if (options.claim !== false) {
    await claimIfAvailable(
      supabase,
      deviceId,
      workerOnline,
      (session?.current_question_id as string | null) ?? null,
    );
  }

  const [workerResult, questionsResult, notificationsResult, ledgerResult, blocksResult, mutesResult, projectsResult, onlineWorkersResult, queuedResult] =
    await Promise.all([
      supabase.from("worker_sessions").select("*").eq("device_id", deviceId).maybeSingle(),
      supabase
        .from("questions")
        .select("*")
        .eq("device_id", deviceId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false }).limit(61),
      supabase
        .from("notifications")
        .select("*")
        .eq("device_id", deviceId)
        .order("created_at", { ascending: false })
        .limit(60),
      supabase
        .from("token_ledger")
        .select("id,delta,reason,created_at")
        .eq("device_id", deviceId)
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("worker_blocks")
        .select("id,blocked_device_id,scope,created_at")
        .eq("device_id", deviceId)
        .order("created_at", { ascending: false }),
      supabase.from("mute_words").select("word").eq("device_id", deviceId),
      supabase
        .from("projects")
        .select("*")
        .or(`owner_device_id.eq.${deviceId},worker_device_id.eq.${deviceId}`)
        .neq("status", "deleted")
        .order("updated_at", { ascending: false })
        .limit(50),
      supabase
        .from("worker_sessions")
        .select("device_id,devices!inner(last_seen)")
        .eq("online", true)
        .gte("devices.last_seen", new Date(Date.now() - 75_000).toISOString()),
      supabase
        .from("questions")
        .select("device_id,status")
        .in("status", ["queued", "assigned"])
        .gt("expires_at", new Date().toISOString()),
    ]);

  // Incomplete snapshots would make a successful write appear to have rolled back.
  for (const result of [workerResult, questionsResult, notificationsResult, ledgerResult, blocksResult, mutesResult, projectsResult]) {
    if (result.error) throw result.error;
  }
  const device = { ...((deviceResult.data as DeviceRow | null) ?? deviceInput), account: deviceInput.account };
  const currentSession = workerResult.data ?? session;
  const dbQuestions = (questionsResult.data ?? []).slice(0, 60) as DbQuestion[];
  const questionIds = dbQuestions.map((question) => question.id);

  const currentQuestionId = currentSession?.current_question_id as string | null;
  const allQuestionIds = [...questionIds];
  if (currentQuestionId && !allQuestionIds.includes(currentQuestionId)) {
    allQuestionIds.push(currentQuestionId);
  }

  const answersResult = allQuestionIds.length
    ? await supabase.from("answers").select("*").in("question_id", allQuestionIds).throwOnError()
    : { data: [] };
  const dbAnswers = (answersResult.data ?? []) as DbAnswer[];
  const answerIds = dbAnswers.map((answer) => answer.id);
  const workerIds = Array.from(new Set(dbAnswers.map((answer) => answer.worker_device_id)));

  const [workersResult, ratingsResult, currentQuestionResult, projectMessagesResult] =
    await Promise.all([
      workerIds.length
        ? supabase
            .from("devices")
            .select("id,display_name,model_color,model_level")
            .in("id", workerIds)
        : Promise.resolve({ data: [] }),
      answerIds.length
        ? supabase
            .from("ratings")
            .select("answer_id,device_id,value,super_count")
            .in("answer_id", answerIds).throwOnError()
        : Promise.resolve({ data: [] }),
      currentQuestionId
        ? supabase.from("questions").select("*").eq("id", currentQuestionId)
          .eq("assigned_device_id", deviceId).eq("status", "assigned").maybeSingle().throwOnError()
        : Promise.resolve({ data: null }),
      (projectsResult.data ?? []).length
        ? supabase
            .from("project_messages")
            .select("project_id,status,text,answer_text,created_at")
            .in(
              "project_id",
              ((projectsResult.data ?? []) as DbProject[]).map((project) => project.id),
            )
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

  const workerMap = new Map(
    ((workersResult.data ?? []) as Array<{
      id: string;
      display_name: string;
      model_color: number;
      model_level: number;
    }>).map((worker) => [worker.id, worker]),
  );
  const ratingRows = (ratingsResult.data ?? []) as DbRating[];
  const ratingsByAnswer = new Map<string, DbRating[]>();
  for (const rating of ratingRows) {
    const list = ratingsByAnswer.get(rating.answer_id) ?? [];
    list.push(rating);
    ratingsByAnswer.set(rating.answer_id, list);
  }

  const answerByQuestion = new Map<string, AnswerRecord>();
  for (const answer of dbAnswers) {
    const worker = workerMap.get(answer.worker_device_id);
    const ratings = ratingsByAnswer.get(answer.id) ?? [];
    answerByQuestion.set(
      answer.question_id,
      buildAnswerRecord(answer, worker, ratings, deviceId),
    );
  }

  const questions: QuestionRecord[] = dbQuestions.map((question) =>
    toQuestionRecord(question, answerByQuestion.get(question.id) ?? null, device),
  );

  let currentQuestion: QuestionRecord | null = null;
  const currentDb = currentQuestionResult.data as DbQuestion | null;
  if (currentDb) {
    currentQuestion = toQuestionRecord(
      currentDb,
      answerByQuestion.get(currentDb.id) ?? null,
      device,
    );
  }

  let workerContext: QuestionRecord[] = [];
  if (currentDb) {
    const contextQuestionsResult = await supabase
      .from("questions")
      .select("*")
      .eq("room_id", currentDb.room_id)
      .neq("id", currentDb.id)
      .eq("status", "answered")
      .lt("created_at", currentDb.created_at)
      .order("created_at", { ascending: false })
      .limit(CONTEXT_TURN_LIMIT);
    const contextDbQuestions = (contextQuestionsResult.data ?? []) as DbQuestion[];
    const contextQuestionIds = contextDbQuestions.map((question) => question.id);

    if (contextQuestionIds.length) {
      const contextAnswersResult = await supabase
        .from("answers")
        .select("*")
        .in("question_id", contextQuestionIds);
      const contextAnswerRows = (contextAnswersResult.data ?? []) as DbAnswer[];
      const contextWorkerIds = Array.from(
        new Set(contextAnswerRows.map((answer) => answer.worker_device_id)),
      );
      const contextWorkersResult = contextWorkerIds.length
        ? await supabase
            .from("devices")
            .select("id,display_name,model_color,model_level")
            .in("id", contextWorkerIds)
        : { data: [] };
      const contextWorkerMap = new Map(
        ((contextWorkersResult.data ?? []) as Array<{
          id: string;
          display_name: string;
          model_color: number;
          model_level: number;
        }>).map((worker) => [worker.id, worker]),
      );
      const contextAnswerByQuestion = new Map<string, AnswerRecord>();
      for (const answer of contextAnswerRows) {
        contextAnswerByQuestion.set(
          answer.question_id,
          buildAnswerRecord(
            answer,
            contextWorkerMap.get(answer.worker_device_id),
            [],
            deviceId,
          ),
        );
      }
      workerContext = contextDbQuestions
        .map((question) =>
          toQuestionRecord(question, contextAnswerByQuestion.get(question.id) ?? null, device),
        )
        .sort(
          (left, right) => Date.parse(left.created_at) - Date.parse(right.created_at),
        );
    }
  }

  const dbProjects = (projectsResult.data ?? []) as DbProject[];
  const projectMessageRows = (projectMessagesResult.data ?? []) as Array<{
    project_id: string;
    status: string;
    text: string;
    answer_text: string | null;
    created_at: string;
  }>;
  const partnerIds = Array.from(
    new Set(
      dbProjects.map((project) =>
        project.owner_device_id === deviceId
          ? project.worker_device_id
          : project.owner_device_id,
      ),
    ),
  );
  const partnersResult = partnerIds.length
    ? await supabase
        .from("devices")
        .select("id,display_name,model_color")
        .in("id", partnerIds)
    : { data: [] };
  const partnerMap = new Map(
    ((partnersResult.data ?? []) as Array<{
      id: string;
      display_name: string;
      model_color: number;
    }>).map((partner) => [partner.id, partner]),
  );

  const projects: ProjectSummary[] = dbProjects.map((project) => {
    const isOwner = project.owner_device_id === deviceId;
    const partnerId = isOwner ? project.worker_device_id : project.owner_device_id;
    const partner = partnerMap.get(partnerId);
    const rows = projectMessageRows.filter((row) => row.project_id === project.id);
    const latest = rows[0];
    return {
      id: project.id,
      title: project.title,
      role: isOwner ? "owner" : "worker",
      partner_id: partnerId,
      partner_name: partner?.display_name || (isOwner ? "匿名碳基小模型" : "匿名用户"),
      partner_color: partner?.model_color ?? 0,
      unread: isOwner ? project.unread_owner : project.unread_worker,
      pending_count: rows.filter((row) => row.status === "pending").length,
      last_text: latest?.answer_text || latest?.text || "还没有消息",
      updated_at: project.updated_at,
      status: project.status,
    };
  });

  const blockRows = (blocksResult.data ?? []) as Array<{
    id: string;
    blocked_device_id: string;
    scope: BlockRecord["scope"];
    created_at: string;
  }>;
  const blockedIds = blockRows.map((row) => row.blocked_device_id);
  const blockedNames = blockedIds.length
    ? await supabase.from("devices").select("id,display_name").in("id", blockedIds)
    : { data: [] };
  const blockedNameMap = new Map(
    ((blockedNames.data ?? []) as Array<{ id: string; display_name: string }>).map(
      (row) => [row.id, row.display_name],
    ),
  );

  const onlineWorkers = new Set(
    ((onlineWorkersResult.data ?? []) as Array<{ device_id: string }>).map(
      (row) => row.device_id,
    ),
  ).size;
  const waiting = queuedResult.data ?? [];
  const queuedRows = waiting.filter((row) => row.status === "queued");
  const askers = new Set(waiting.map((row) => row.device_id)).size;

  return {
    device,
    // Tabs sharing an identity share a Presence key, without exposing the
    // database ID or any session credentials to other channel subscribers.
    presenceKey: createHmac("sha256", process.env.SUPABASE_SECRET_KEY!)
      .update("presence:v1:" + deviceId).digest("base64url"),
    worker: {
      online: Boolean(currentSession?.online),
      modes: workerModes,
      current_question: currentQuestion,
      context: workerContext,
    },
    questions,
    moreQuestions: (questionsResult.data?.length ?? 0) > 60,
    room_id: questions[0]?.room_id ?? null,
    queue: {
      waiting: queuedRows.length,
      workers: onlineWorkers,
      est_seconds:
        queuedRows.length === 0
          ? 0
          : Math.max(12, Math.ceil((queuedRows.length * 35) / Math.max(1, onlineWorkers))),
    },
    projects,
    notifications: ((notificationsResult.data ?? []) as NotificationRecord[]).map(formatNotification),
    ledger: (ledgerResult.data ?? []) as LedgerRecord[],
    blocks: blockRows.map((row) => ({
      ...row,
      name: blockedNameMap.get(row.blocked_device_id) || "已停止响应的用户",
    })),
    mutes: ((mutesResult.data ?? []) as Array<{ word: string }>).map((row) => row.word),
    online: {
      workers: onlineWorkers,
      askers,
    },
    features: {
      reports: true,
      mail: mailReady(),
      registration: verificationReady(),
      ads: Boolean(process.env.NEXT_PUBLIC_AD_IFRAME_URL),
    },
  };
}
