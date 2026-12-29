import type { PromptContent } from "@/lib/types";
import type { Mode } from "@/lib/config";

export const navLabels = {
  overview: "总览", conversations: "所有对话", users: "用户数据", cases: "投诉与举报", audit: "操作记录",
};
export type Section = keyof typeof navLabels;
export type Source = "room" | "project";
export type Category = "report" | "complaint" | "appeal";
export type Status = "pending" | "accepted" | "rejected";
export const caseLabels = { report: "举报", complaint: "投诉与反馈", appeal: "申诉" };
export const targetLabels = { user: "用户", question: "问题", answer: "回答", project_message: "委托消息" };
export const sourceLabels = { room: "普通对话", project: "历史委托对话" };
export const outcomes = {
  report: ["举报成立", "举报不成立"],
  appeal: ["通过申诉", "驳回申诉"],
  complaint: ["受理反馈", "不予采纳"],
};
export const actionNames = {
  view: "查看详情", login: "登录后台", logout: "退出登录", password: "修改密码",
  restrict: "限制为文字", restore: "解除限制", accept: "通过", reject: "驳回",
};

export type Conversation = {
  source: Source;
  id: string;
  title: string;
  owner_id: string;
  owner: string;
  project: string | null;
  project_id: string | null;
  status: "active" | "archived" | "blocked" | "deleted";
  created_at: string;
  last_at: string;
  turn_count: number;
};
export type Turn = PromptContent & {
  source: Source;
  id: string;
  mode: Mode;
  text: string;
  thinking_level: number | null;
  status: "queued" | "assigned" | "answered" | "expired" | "cancelled" | "pending";
  created_at: string;
  owner_id: string;
  worker_id: string | null;
  worker: string | null;
  answer_text: string | null;
  speech_text: string | null;
  image_url: string | null;
  audio_url: string | null;
  blur: boolean | null;
  answered_at: string | null;
  seed: boolean;
};
export type Discussion = { info: Conversation; turns: Turn[]; page: number };

export type User = {
  id: string; name: string; credits: number; model_level: number; model_color: number;
  restricted: boolean; working: boolean; answered: number; likes: number; dislikes: number;
  created_at: string; last_seen: string;
};
export type Profile = User & {
  questions: number; projects: number; reports: number; restriction_note: string | null;
  ledger: Array<{ delta: number; reason: string; created_at: string }>;
};

export type Ticket = {
  id: string; kind: Category; submitter: string; user_id: string; description: string;
  target_type: keyof typeof targetLabels | null; report_id: string | null;
  status: Status; created_at: string; reviewed_at: string | null;
  review_note: string | null; reviewed_by: string | null;
};
export type CaseFile = {
  item: Ticket;
  report: {
    id: string; reason: string; block_target: boolean;
    source: Source | null; conversation_id: string | null; turn_id: string | null;
    status: "open" | "accepted" | "rejected"; reporter_device_id: string;
  } | null;
  target: Pick<User, "id" | "name" | "restricted"> | null;
  evidence: Turn | null;
  appeals: Ticket[];
};

export type Audit = {
  id: string; username: string; action: keyof typeof actionNames; subject: Category | Source | "user" | null;
  subject_id: string | null; note: string | null; created_at: string;
};
export type Overview = {
  as_of: string; users: number; new_users: number; working: number; waiting: number;
  conversations: number; new_conversations: number;
  series: Array<{ day: string; questions: number; answers: number }>;
  pending: Partial<Record<Category, number>>;
  recent: Conversation[];
};
export type Records<T> = { items: T[]; total: number };
export type Screen =
  | { action: "overview" }
  | { action: "cases" | "users" | "conversations" | "audit"; search: string; filter: string; page: number;
      status?: string; userId?: string };
export type Panel =
  | { action: "account" }
  | { action: "user"; id: string }
  | { action: "conversation"; source: Source; id: string; focus?: string; page?: number }
  | { action: "case"; kind: Category; id: string };

export const shortId = (id: string) => id.slice(0, 8);
export const username = (name?: string | null) => name?.trim() || "匿名用户";
export const count = (n: number) => n.toLocaleString("zh-CN");

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function date(timestamp: string, full = false) {
  const value = new Date(timestamp);
  const year = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric" }).format(value);
  return (full ? year.replace("年", "/") : "") + dateFormat.format(value);
}

export function section(name: Section, filter = "all", userId?: string): Screen {
  if (name === "overview") return { action: name };
  const query = { action: name, search: "", page: 1, filter };
  if (name === "cases") return { ...query, status: "pending" };
  if (name === "conversations" && userId) return { ...query, userId };
  return query;
}
