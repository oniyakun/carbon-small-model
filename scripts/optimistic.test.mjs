import test from "node:test";
import assert from "node:assert/strict";
import { applyChange, applyProjectEdit, mutationKey } from "../lib/optimistic.ts";

const at = "2026-12-29T08:00:00Z";
const change = (action, payload = {}, cost = 0) => ({ id: "sending:1", at, action, payload, cost });
const original = {
  device: { credits: 150, model_level: 0, model_color: 0, stats_answered: 2, accept_dm: false },
  worker: { online: false, modes: ["normal"], current_question: null, context: [] },
  online: { workers: 0 },
  mutes: [], blocks: [],
  questions: [{ id: "q", answer: { id: "a", my_rating: null, up_count: 2, down_count: 2, my_super_count: 0, super_count: 2 } }],
  notifications: [{ id: "n1", read_at: null }, { id: "n2", read_at: null }],
  projects: [{ id: "p", pending_count: 0, status: "active", unread: 1 }],
};

test("favoriting changes the list and balance once, without copying a conversation", () => {
  const model = { id: "worker", name: "小橘", color: 0, available: true };
  const state = { ...original, favorites: [], questions: [{id:"q", answer: {
    id:"a",worker_device_id:"worker",worker_name:"小橘",worker_color:0,
  }}] };
  const add = change("add_favorite_model", { workerId: "worker", answerId: "a" }, 10);
  const next = applyChange(state, add);
  assert.deepEqual(next.favorites, [model]);
  assert.equal(next.device.credits, 140);
  assert.equal(next.questions, state.questions);
  assert.equal(next.projects, state.projects);
  assert.equal(applyChange(next, add), next);
  assert.deepEqual(applyChange(state, add, {model}), next);
  assert.equal(state.device.credits, 150);
  assert.equal(state.favorites.length, 0);
});

test("direct media counts once against the attachment limit and never touches a concurrent desk job", () => {
  const start = { ...original, device:{ ...original.device, daily_date:at.slice(0,10), daily_multimodal_used:4 },
    worker:{ ...original.worker, current_question:{id:"job"} } };
  const ask = change("ask",{ text:"hello", recipient:"worker", mode:"voice",roomId:"r",level:1 });
  const waiting = applyChange(start, ask);
  assert.equal(waiting.questions[0].requested_worker_id, "worker");
  assert.equal(waiting.questions[0].room_id, "r");
  assert.equal(waiting.device.credits, start.device.credits);
  assert.equal(waiting.device.daily_multimodal_used, 5);
  const handIn = change("commission_answer",{ projectId:"p", questionId:"dm" });
  const sent = applyChange(start,handIn,{ gained:1 });
  assert.equal(sent.device.credits,151);
  assert.equal(sent.worker.current_question.id,"job");
  assert.equal(sent.device.stats_answered,3);
});

test("each pending change can be dropped independently, including its credit delta", () => {
  const first = change("super", { answerId: "a" }, 1);
  const second = change("set_accept_dm", { value: true });
  const snapshot = structuredClone(original);
  const view = applyChange(applyChange(original, first), second);
  assert.equal(view.device.credits, 149);
  assert.equal(view.questions[0].answer.up_count, 3);
  assert.equal(view.questions[0].answer.my_super_count, 1);
  const reverted = applyChange(original, second);
  assert.equal(reverted.device.accept_dm, true);
  assert.equal(reverted.device.credits, 150);
  assert.deepEqual(reverted.questions, original.questions);
  assert.deepEqual(original, snapshot);
});

test("switching or removing a rating computes a delta and a receipt takes precedence", () => {
  const rate = value => change("rate", { answerId: "a", value });
  const up = applyChange(original, rate("up"));
  const down = applyChange(up, rate("down"));
  assert.equal(down.questions[0].answer.up_count, 2);
  assert.equal(down.questions[0].answer.down_count, 3);
  assert.deepEqual(applyChange(down, rate("none")).questions, original.questions);
  const confirmed = applyChange(up, rate("down"), { up_count: 7, down_count: 4 });
  assert.equal(confirmed.questions[0].answer.up_count, 7);
  assert.equal(confirmed.questions[0].answer.down_count, 4);
  assert.equal(mutationKey("rate", { answerId: "a" }), mutationKey("super", { answerId: "a" }));
  assert.notEqual(mutationKey("rate", { answerId: "a" }), mutationKey("rate", { answerId: "b" }));
});

test("new conversations preview the correct intensity, mode and price, then use server IDs", () => {
  const edit = change("ask", { text: "画一只猫", level: 4, mode: "draw", roomId: null }, 3);
  const preview = applyChange(original, edit);
  assert.equal(preview.questions[0].room_id, edit.id);
  assert.equal(preview.questions[0].thinking_level, 4);
  assert.equal(preview.questions[0].mode, "draw");
  assert.equal(preview.device.credits, 147);
  const accepted = applyChange(original, edit, { roomId: "room", questionId: "real" });
  assert.equal(accepted.questions[0].id, "real");
  assert.equal(accepted.room_id, "room");
  assert.equal(accepted.device.credits, 147);
});

test("a shift starts immediately, and a late answer receipt cannot clear a newer task", () => {
  const start = change("toggle_worker", { online: true });
  const working = applyChange(original, start);
  assert.equal(working.online.workers, 1);
  assert.equal(working.worker.online, true);
  const active = { ...working, worker: { ...working.worker, current_question: { id: "new", reward: 2 } } };
  const late = applyChange(active, change("answer", { questionId: "old" }), { gained: 1 });
  assert.equal(late.worker.current_question.id, "new");
  const sent = applyChange(active, change("answer", { questionId: "new" }), { gained: 2 });
  assert.equal(sent.worker.current_question, null);
  assert.equal(sent.device.credits, 152);
  assert.equal(sent.device.stats_answered, 3);
});

test("a missed turn survives unrelated actions until a real answer, skip or new shift", () => {
  const state = { ...original, worker: { ...original.worker, online: true, timeout_streak: 1,
    current_question: { id: "desk", reward: 1 } } };
  const answer = change("answer", { questionId: "desk" });
  assert.equal(applyChange(state, answer).worker.timeout_streak, 1);
  assert.equal(applyChange(state, answer, { gained: 1 }).worker.timeout_streak, 0);
  assert.equal(applyChange(state, change("skip_job", { questionId: "desk" }), { skipped: true }).worker.timeout_streak, 0);
  assert.equal(applyChange(state, change("commission_answer", { questionId: "private" }), { gained: 1 }).worker.timeout_streak, 1);
  const stopped = { ...state, worker: { ...state.worker, online: false, current_question: null, timeout_streak: 2 } };
  assert.equal(applyChange(stopped, change("toggle_worker", { online: true })).worker.timeout_streak, 0);
  assert.equal(stopped.worker.timeout_streak, 2);
});

test("preference never determines the attachment, queue deadline or price", () => {
  const request = change("ask", { mode: "photo", imageDataUrl: "data:image/webp;base64,local", preference: "voice",
    text: "能认出来吗", level: 1 }, 2);
  const preview = applyChange(original, request);
  assert.equal(preview.questions[0].reply_preference, "voice");
  assert.equal(preview.questions[0].request_image_url, request.payload.imageDataUrl);
  assert.equal(preview.questions[0].expires_at, null);
  const saved = applyChange(original, request, { imageUrl: "uploaded" });
  assert.equal(saved.questions[0].request_image_url, "uploaded");
  assert.equal(saved.device.credits, original.device.credits - 2);
});

test("marking all read does not alter previously recorded read times", () => {
  const first = applyChange(original, change("notif_read", { id: "n1" }));
  const next = applyChange(first, { ...change("notif_read_all"), at: "later" });
  assert.deepEqual(next.notifications.map(item => item.read_at), [at, "later"]);
  assert.deepEqual(original.notifications.map(item => item.read_at), [null, null]);
});

test("project messages, replies and thread creation preserve the original detail for rollback", () => {
  const detail = { project: original.projects[0], messages: [], threads: [] };
  const create = change("project_new_thread", { title: "周末" });
  const pending = applyProjectEdit(detail, create);
  assert.equal(pending.threads[0].id, "creating");
  const created = applyProjectEdit(detail, create, { id: "t", title: "周末" });
  const send = change("project_send", { text: "一起来画画", threadId: "t", mode: "draw" });
  const draft = applyProjectEdit(created, send);
  assert.equal(draft.messages[0].id, "sending");
  const receipt = { ...draft.messages[0], id: "m" };
  const sent = applyProjectEdit(created, send, receipt);
  const replied = applyProjectEdit(sent, change("project_answer", { messageId: "m", imageDataUrl: "local-preview" }));
  assert.equal(replied.messages[0].status, "answered");
  assert.equal(replied.messages[0].answer_image_url, "local-preview");
  assert.equal(sent.messages[0].status, "pending");
  assert.equal(detail.messages.length, 0);
  assert.equal(detail.threads.length, 0);
});

test("cancel hides waiting promptly but only a confirmed refund changes credits, at most once", () => {
  const ask = applyChange(original, change("ask",{mode:"photo",text:"test",level:1},2),{questionId:"prompt"});
  const cancellation = change("cancel_question",{questionId:"prompt",status:"queued"});
  const optimistic = applyChange(ask,cancellation);
  assert.equal(optimistic.questions[0].status,"cancelled");
  assert.equal(optimistic.device.credits,148);
  assert.equal(ask.questions[0].status,"queued");
  const paid = applyChange(ask,cancellation,{refund:2,cancelledAt:at});
  assert.equal(paid.device.credits,150);
  assert.equal(paid.questions[0].cancel_refund,2);
  assert.equal(applyChange(paid,cancellation,{refund:2}).device.credits,150);
  assert.equal(applyChange(ask,cancellation,{refund:2,already:true}).device.credits,148);
  assert.equal(applyChange(ask,cancellation,{refund:0}).device.credits,148);
});
