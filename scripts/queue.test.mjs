import assert from "node:assert/strict";
import test from "node:test";
import { expirePending, questionCutoff, queueSeconds } from "../lib/queue.ts";
import { mediaMode, preferenceText, promptCaption, promptLabel } from "../lib/messages.ts";

const start = Date.parse("2026-12-29T10:00:00Z");
const at = seconds => new Date(start + seconds * 1000).toISOString();
const queued = { status: "queued", thinking_level: 3, created_at: at(0), expires_at: at(1800) };
for (const [i, seconds] of [30,45,60,75,90].entries()) {
  test("queue level " + (i + 1) + " expires after " + seconds + " seconds even on legacy rows", () => {
    const q = { ...queued, thinking_level: i + 1 };
    assert.equal(queueSeconds(i + 1), seconds);
    assert.equal(questionCutoff(q), Date.parse(at(seconds)));
    const states = [q, { ...q, status: "answered" }];
    assert.equal(expirePending(states, Date.parse(at(seconds)) - 1), states);
    assert.deepEqual(expirePending(states, Date.parse(at(seconds))).map(q => q.status), ["expired", "answered"]);
    assert.equal(q.status, "queued");
  });
}
test("a last-second claim gets a full answer window even after queue expiry", () => {
  const q = { ...queued, status: "assigned", expires_at: at(60), deadline: at(119) };
  assert.equal(expirePending([q], Date.parse(at(118)))[0].status, "assigned");
  assert.equal(expirePending([q], Date.parse(at(119)))[0].status, "expired");
  assert.equal(questionCutoff({ ...queued, expires_at: at(12) }), Date.parse(at(12)));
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
