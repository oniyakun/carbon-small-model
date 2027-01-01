import type { AppState, AnswerRecord, DeviceRow, FavoriteModel, ProjectDetail, ProjectMessage, ProjectSummary, ProjectThread, QuestionRecord } from "./types";
import type { Mode } from "./config";
import { isWaiting } from "./queue.ts";

type Payload = Record<string, unknown>;

// Pending chat attachments move into the message preview until the upload returns a URL.
export type Change = {
  action: string;
  payload: Payload;
  id: string;
  at: string;
  cost: number;
};

export function mutationKey(action: string, payload: Payload) {
  switch (action) {
    case "toggle_worker":
    case "answer":
    case "skip_job":
    case "report_question":
      return "desk";
    case "rate":
    case "super":
      return "feedback:" + payload.answerId;
    case "add_mute":
    case "delete_mute":
      return "word:" + payload.word;
    case "notif_read":
    case "notif_read_all":
      return "read";
    case "add_favorite_model":
      return "favorite:" + payload.workerId;
    case "ask":
      return "room:" + (payload.roomId ?? payload.localId);
    case "cancel_question":
      return "cancel:" + payload.questionId;
    case "upgrade_model":
    case "set_model_color":
      return "title";
    default:
      return payload.projectId ? "project:" + payload.projectId : action;
  }
}

function withDevice(state: AppState, patch: Partial<DeviceRow>): AppState {
  return { ...state, device: { ...state.device, ...patch } };
}

function withProject(state: AppState, id: unknown, patch: Partial<ProjectSummary>): AppState {
  return { ...state, projects: state.projects.map((item) => item.id === id ? { ...item, ...patch } : item) };
}

function feedback(answer: AnswerRecord, change: Change, result?: Payload): AnswerRecord {
  const superLike = change.action === "super";
  const selected = superLike ? "up" : change.payload.value;
  const rating = selected === "down" || selected === "up" ? selected : null;
  const count = (value: "up" | "down", before: number) =>
    Math.max(0, before + Number(rating === value) - Number(answer.my_rating === value));
  return {
    ...answer,
    my_rating: rating,
    up_count: Number(result?.up_count ?? count("up", answer.up_count)),
    down_count: Number(result?.down_count ?? count("down", answer.down_count)),
    super_count: answer.super_count + Number(superLike),
    my_super_count: Number(result?.n ?? (answer.my_super_count + Number(superLike))),
  };
}

// Apply exactly the same change before the request and on acknowledgement.
// A rollback drops just this entry, leaving independent edits intact.
export function applyChange(state: AppState, change: Change, result?: Payload): AppState {
  const { action, payload: p, id, at, cost } = change;
  const credits = Math.max(0, state.device.credits - cost);
  const base = cost ? withDevice(state, { credits }) : state;
  switch (action) {
    case "ask": {
      const question: QuestionRecord = {
        id: String(result?.questionId ?? id),
        room_id: String(result?.roomId ?? p.roomId ?? id),
        text: String(p.text),
        mode: p.mode as Mode,
        reply_preference: p.preference as QuestionRecord["reply_preference"],
        request_image_url: (result?.imageUrl ?? p.imageDataUrl) as string | undefined,
        request_audio_url: (result?.audioUrl ?? p.audioDataUrl) as string | undefined,
        thinking_level: Number(p.level),
        status: "queued",
        requested_worker_id: typeof p.recipient === "string" ? p.recipient : null,
        created_at: at,
        assigned_at: null,
        answered_at: null,
        deadline: null,
        expires_at: null,
        reward: p.recipient ? 1 : cost,
      };
      const next = { ...base, room_id: question.room_id, questions: [question, ...state.questions] };
      if (!p.recipient || p.mode === "normal") return next;
      const today = at.slice(0, 10);
      const used = next.device.daily_date === today ? next.device.daily_multimodal_used : 0;
      return withDevice(next, { daily_date: today, daily_multimodal_used: used + 1 });
    }
    case "cancel_question": {
      const target = base.questions.find(q => q.id === p.questionId);
      if (!target || !isWaiting(target)) return base;
      const refund = Number(result?.refund ?? 0);
      return {
        ...base,
        device: { ...base.device, credits: base.device.credits + (result?.already ? 0 : refund) },
        questions: base.questions.map(q => q.id !== target.id ? q : {
          ...q, status: "cancelled", deadline: null, expires_at: null, assigned_device_id: null,
          cancelled_at: result ? String(result.cancelledAt ?? at) : null, cancel_refund: refund,
        }),
      };
    }
    case "rate":
    case "super":
      return { ...base, questions: base.questions.map((q) =>
        q.answer && q.answer.id === p.answerId ? { ...q, answer: feedback(q.answer, change, result) } : q) };
    case "toggle_worker": {
      const online = Boolean(p.online);
      const modes = Array.isArray(result?.modes) ? result.modes as Mode[]
        : base.worker.modes;
      return {
        ...base,
        worker: { ...base.worker, online, modes, timeout_streak: 0,
          ...(!online && result ? { current_question: null, context: [] } : {}) },
        online: { ...base.online, workers: Math.max(0, base.online.workers + Number(online) - Number(base.worker.online)) },
      };
    }
    case "skip_job":
    case "answer": {
      const task = state.worker.current_question;
      if (!task || task.id !== p.questionId || !result) return base;
      const next = { ...base, worker: { ...base.worker, current_question: null, context: [], timeout_streak: 0 } };
      return action === "skip_job" ? next : withDevice(next, {
        credits: credits + Number(result.gained ?? task.reward),
        stats_answered: base.device.stats_answered + 1,
      });
    }
    case "set_name": return withDevice(base, { display_name: String(p.name) });
    case "set_adult": return withDevice(base, { adult: true });
    case "set_accept_dm": return withDevice(base, { accept_dm: Boolean(p.value) });
    case "set_link_global": return withDevice(base, { link_global: Boolean(p.value) });
    case "set_model_color": return withDevice(base, { model_color: Number(p.color) });
    case "upgrade_model": {
      const level = Number(result?.level ?? base.device.model_level + 1);
      return withDevice(base, { model_level: level, model_color: level });
    }
    case "boost": {
      const today = at.slice(0, 10);
      const sameDay = base.device.daily_date === today;
      return withDevice(base, {
        daily_date: today,
        daily_multimodal_used: sameDay ? base.device.daily_multimodal_used : 0,
        daily_multimodal_limit: Number(result?.limit ?? (sameDay ? base.device.daily_multimodal_limit + 10 : 30)),
      });
    }
    case "generate_login_code":
      return result?.code ? withDevice(base, { login_code: String(result.code) }) : base;
    case "add_mute":
      return { ...base, mutes: Array.from(new Set([...base.mutes, String(p.word)])) };
    case "delete_mute":
      return { ...base, mutes: base.mutes.filter((word) => word !== p.word) };
    case "unblock":
      return { ...base, blocks: base.blocks.filter((item) => item.id !== p.blockId) };
    case "notif_read":
    case "notif_read_all":
      return { ...base, notifications: base.notifications.map((item) =>
        !item.read_at && (action === "notif_read_all" || p.id === item.id) ? { ...item, read_at: at } : item) };
    case "add_favorite_model": {
      const answer = state.questions.find(q => q.answer?.id === p.answerId)?.answer;
      const model = result?.model as FavoriteModel | undefined ?? (answer ? {
        id: answer.worker_device_id, name: answer.worker_name, color: answer.worker_color, available: true,
      } : undefined);
      if (!model || state.favorites?.some(item => item.id === model.id)) return state;
      return { ...base, favorites: [model, ...(state.favorites ?? [])] };
    }
    case "commission_answer": {
      const updated = withProject(base, p.projectId, { pending_count: 0, last_text: "已回复" });
      return result ? withDevice(updated, { credits: credits + Number(result.gained ?? 1),
        stats_answered: state.device.stats_answered + 1 }) : updated;
    }
    case "project_delete":
      return { ...base, projects: base.projects.filter((item) => item.id !== p.projectId) };
    case "project_block":
    case "project_report":
      return action === "project_block" || p.block ? withProject(base, p.projectId, { status: "blocked" }) : base;
    case "project_send":
    case "project_cancel":
    case "project_answer": {
      const project = state.projects.find((item) => item.id === p.projectId);
      if (!project) return base;
      const next = withProject(base, p.projectId, {
        last_text: action === "project_cancel" ? "请求已取消" : String(p.text || "收到新回复"),
        pending_count: Math.max(0, project.pending_count + (action === "project_send" ? 1 : -1)),
      });
      if (action === "project_send" && p.mode !== "normal") {
        const today = at.slice(0, 10);
        const used = next.device.daily_date === today ? next.device.daily_multimodal_used : 0;
        return withDevice(next, { daily_date: today, daily_multimodal_used: used + 1 });
      }
      return next;
    }
    case "project_get":
      return withProject(base, p.projectId, { unread: 0 });
    default: return base;
  }
}

export type ProjectEdit = { action: string; payload: Payload; at: string; sender: string };

export function applyProjectEdit(detail: ProjectDetail, edit: ProjectEdit, receipt?: unknown): ProjectDetail {
  const { action, payload: p, at, sender } = edit;
  if (action === "project_new_thread") {
    const thread = (receipt as ProjectThread | undefined) ?? {
      id: "creating", project_id: detail.project.id, title: String(p.title), created_at: at, archived: false,
    };
    if (detail.threads.some((t) => t.id === thread.id)) return detail;
    return { ...detail, threads: [...detail.threads, thread] };
  }
  if (action === "project_send") {
    const message = (receipt as ProjectMessage | undefined) ?? {
      id: "sending", project_id: detail.project.id, thread_id: String(p.threadId),
      role: "owner", sender_device_id: sender, mode: p.mode as Mode, status: "pending",
      text: String(p.text), created_at: at, answered_at: null, rating: null, super_count: 0,
      reply_preference: p.preference as ProjectMessage["reply_preference"],
      request_image_url: p.imageDataUrl as string | undefined,
      request_audio_url: p.audioDataUrl as string | undefined,
      answer_text: null, answer_image_url: null, answer_audio_url: null, answer_speech_text: null,
      answer_voice_effect: 0, answer_secs: null, is_seed: false,
    };
    if (detail.messages.some((m) => m.id === message.id)) return detail;
    return { ...detail, messages: [...detail.messages, message] };
  }
  if (action === "project_block" || (action === "project_report" && p.block)) {
    return { ...detail, project: { ...detail.project, status: "blocked" } };
  }
  return { ...detail, messages: detail.messages.map((m): ProjectMessage => {
    if (m.id !== p.messageId) return m;
    switch (action) {
      case "project_rate":
        return { ...m, rating: p.value === "up" || p.value === "down" ? p.value : null };
      case "project_super": return { ...m, super_count: m.super_count + 1 };
      case "project_cancel": return { ...m, status: "cancelled" };
      case "project_answer":
        return { ...m, status: "answered", answered_at: at,
          answer_text: typeof p.text === "string" ? p.text : null,
          answer_audio_url: typeof p.audioDataUrl === "string" ? p.audioDataUrl : null,
          answer_image_url: typeof p.imageDataUrl === "string" ? p.imageDataUrl : null,
        };
      default: return m;
    }
  }) };
}
