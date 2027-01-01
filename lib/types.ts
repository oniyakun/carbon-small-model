import type { Mode } from "./config";

export interface DeviceRow {
  id: string;
  account?: { emailHint: string; reminders: boolean; registeredAt: string };
  display_name: string;
  credits: number;
  mode: string;
  revealed: boolean;
  adult: boolean;
  restricted: boolean;
  accept_dm: boolean;
  link_global: boolean;
  model_level: number;
  model_color: number;
  stats_answered: number;
  stats_likes: number;
  stats_down: number;
  stats_perf: number | null;
  login_code: string | null;
  daily_multimodal_used: number;
  daily_multimodal_limit: number;
  daily_date: string;
  last_daily_bonus: string | null;
  created_at: string;
}

export interface AnswerRecord {
  id: string;
  question_id: string;
  worker_device_id: string;
  worker_name: string;
  worker_color: number;
  worker_level: number;
  text: string;
  image_url: string | null;
  audio_url: string | null;
  speech_text: string | null;
  voice_effect: number;
  duration_secs: number | null;
  draw_ms: number | null;
  blur: boolean;
  media_locked?: boolean;
  is_demo: boolean;
  super_count: number;
  up_count: number;
  down_count: number;
  my_rating: "up" | "down" | null;
  my_super_count: number;
  created_at: string;
}

export type ReplyPreference = Mode | "any";

export interface PromptContent {
  request_image_url?: string | null;
  request_audio_url?: string | null;
  request_locked?: boolean;
  reply_preference?: ReplyPreference | null;
}

export interface QuestionRecord extends PromptContent {
  requested_worker_id?: string | null;
  id: string;
  room_id: string;
  text: string;
  mode: Mode;
  thinking_level: number;
  status: "queued" | "assigned" | "answered" | "expired" | "cancelled";
  created_at: string;
  assigned_at: string | null;
  answered_at: string | null;
  deadline: string | null;
  expires_at: string | null;
  cancelled_at?: string | null;
  cancel_refund?: number;
  reward: number;
  answer?: AnswerRecord | null;
  assigned_device_id?: string | null;
  worker_name?: string;
  project_id?: string | null;
}

export interface MyAnswerSummary {
  answer_id: string;
  question_id: string;
  question_text: string;
  answer_text: string;
  mode: Mode;
  created_at: string;
}

export interface FavoriteModel {
  id: string;
  name: string;
  color: number;
  available: boolean;
}

export interface ProjectSummary {
  direct?: boolean;
  can_send?: boolean;
  id: string;
  title: string;
  role: "owner" | "worker";
  partner_id: string;
  partner_name: string;
  partner_color: number;
  unread: number;
  pending_count: number;
  last_text: string;
  updated_at: string;
  status: "active" | "blocked" | "deleted";
}

export interface ProjectThread {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  archived: boolean;
}

export interface ProjectMessage extends PromptContent {
  id: string;
  project_id: string;
  thread_id: string;
  sender_device_id: string;
  role: "owner" | "worker";
  text: string;
  mode: Mode;
  status: "pending" | "answered" | "cancelled";
  answer_text: string | null;
  answer_image_url: string | null;
  media_locked?: boolean;
  answer_audio_url: string | null;
  answer_speech_text: string | null;
  answer_voice_effect: number;
  answer_secs: number | null;
  rating: "up" | "down" | null;
  super_count: number;
  is_seed: boolean;
  created_at: string;
  answered_at: string | null;
}

export interface ProjectDetail {
  project: ProjectSummary;
  threads: ProjectThread[];
  messages: ProjectMessage[];
}

export interface NotificationRecord {
  id: string;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface FollowUp {
  answerId: string;
  questionId: string;
  notificationId: string;
  unread: boolean;
}

export interface LedgerRecord {
  id: string;
  delta: number;
  reason: string;
  created_at: string;
}

export interface BlockRecord {
  id: string;
  blocked_device_id: string;
  name: string;
  scope: "question" | "answer" | "dm";
  created_at: string;
}

export interface AppState {
  device: DeviceRow;
  presenceKey: string;
  worker: {
    online: boolean;
    timeout_streak: number;
    modes: Mode[];
    current_question: QuestionRecord | null;
    context: QuestionRecord[];
  };
  questions: QuestionRecord[];
  moreQuestions?: boolean;
  feedCursor?: string;
  archive?: { cursor?: string; more: boolean };
  room_id: string | null;
  queue: {
    waiting: number;
    workers: number;
    est_seconds: number;
  };
  favorites: FavoriteModel[];
  favoriteCount: number;
  projects: ProjectSummary[];
  notifications: NotificationRecord[];
  ledger: LedgerRecord[];
  blocks: BlockRecord[];
  mutes: string[];
  online: {
    workers: number;
    askers: number;
  };
  features: {
    reports: boolean;
    ads: boolean;
    mail?: boolean;
    registration?: boolean;
  };
}

export interface ApiError {
  error: string;
  code?: string;
}

export interface ActionResult {
  ok: true;
  data?: unknown;
}

export type ViewName =
  | "ask"
  | "ans"
  | "history"
  | "projects"
  | "commissions"
  | "ranking"
  | "notifications"
  | "search"
  | "settings"
  | "help"
  | "tokens";
