import assert from "node:assert/strict";
import test from "node:test";
import { appendHistory, assignmentDeadline, firstPromptPage, isWaiting, keepArchive } from "../lib/queue.ts";
import { mediaMode, preferenceText, promptCaption, promptLabel } from "../lib/messages.ts";

const queued = { id: "old", status: "queued", created_at: "2025-01-01T00:00:00Z",
  expires_at: "2025-01-01T00:00:30Z", deadline: null };

for (const level of [1,2,3,4,5]) {
  test("level " + level + " never ends an unclaimed question, including legacy data", () => {
    const q = { ...queued, thinking_level: level };
    assert.equal(assignmentDeadline(q), Infinity);
    assert(isWaiting(q));
    assert.equal(assignmentDeadline({ ...q, expires_at: null }), Infinity);
  });
}

test("only an assignment has an alarm and the server decides when it ends", () => {
  const q = { ...queued, status: "assigned", deadline: "2025-01-01T01:00:30Z" };
  assert.equal(assignmentDeadline(q), Date.parse(q.deadline));
  assert(isWaiting(q));
  assert(!isWaiting({ ...q, answer: { id: "a" } }));
  for (const status of ["cancelled","expired","answered"]) {
    assert.equal(assignmentDeadline({ ...q, status }), Infinity);
    assert(!isWaiting({ ...q, status }));
  }
});

test("a reply to an archived prompt replaces the old row and cannot cross an identity boundary", () => {
  const state = { device: { id: "owner" }, questions: [{ id: "last" }], moreQuestions: true };
  const archive = appendHistory(state, [queued, {id:"older"}], false);
  const next = { ...state, questions: [{ ...queued, status:"answered", answer: {text:"back"} }] };
  const merged = keepArchive(archive,next);
  assert.equal(merged.questions.length,3);
  assert.equal(merged.questions[0].answer.text,"back");
  assert.equal(merged.questions.filter(q=>q.id==="old").length,1);
  assert.equal(keepArchive(archive,{...next,device:{id:"different"}}).questions.length,1);
  assert.equal(keepArchive(archive,{...next,device:{id:"owner",restricted:true}}).questions.length,1);
  assert.equal(keepArchive(archive,{...next,moreQuestions:false}).questions.length,1);
});

test("older live questions stay actionable without skipping history or duplicating pages", () => {
  const recent = Array.from({ length: 60 }, (_, i) => ({ id: String(i), status: "answered" }));
  const archived = { id: "60", status: "expired" };
  const second = { ...queued, id: "older", status: "assigned" };
  const page = firstPromptPage([...recent, archived, queued, second]);
  assert.equal(page.moreQuestions, true);
  assert.equal(page.feedCursor, "59");
  assert.deepEqual(page.olderPending, [queued, second]);
  assert.deepEqual(firstPromptPage([...recent, queued]).olderPending, [queued]);
  assert.equal(firstPromptPage(recent).moreQuestions, false);
  const base = { device: { id: "owner" }, ...page, questions: [...page.recent, ...page.olderPending] };
  const located = appendHistory(base, [second]);
  assert.equal(located.archive.cursor, "59");
  const loaded = appendHistory(located, [archived, queued, second], false);
  assert.equal(loaded.questions.length, 63);
  assert.equal(loaded.archive.more, false);
  const cancelled = { ...queued, status: "cancelled", cancelled_at: "2026-01-01T00:00:00Z" };
  const fresh = keepArchive(loaded, { ...base, questions: [cancelled, ...recent] });
  assert(!fresh.questions.some(isWaiting), "cached rows cannot resurrect a finished question");
  assert.equal(fresh.questions.filter(q => q.id === queued.id).length, 1);
  assert(fresh.questions.includes(archived));
});
test("the attachment and preference can differ or be omitted", () => {
  const voice = { audioDataUrl: "voice" };
  assert.equal(mediaMode(voice), "voice");
  assert.equal(mediaMode({ imageDataUrl: "img" }), "photo");
  assert.equal(mediaMode(), "normal");
  assert.equal(promptLabel("", voice), "[语音]");
  assert.equal(promptCaption({ request_audio_url: "media", text: "[语音]" }), "");
  assert.equal(promptCaption({ text: "[语音]" }), "[语音]");
  assert.equal(preferenceText({ mode: "voice", reply_preference: "photo" }, true), "对方想收到图片回复");
  assert.equal(preferenceText({ mode: "photo", reply_preference: "any" }, false), "");
});
