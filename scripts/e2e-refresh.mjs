import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: process.env.E2E_BROWSER || (process.platform === "win32"
    ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" : undefined),
  headless: true,
});
const contexts = [];
const created = [];
async function action(context, action, payload = {}) {
  const response = await context.request.post(`${baseURL}/api/action`, { data: { action, payload } });
  const result = await response.json();
  if (!response.ok() || !result.ok) throw new Error(`${action}: ${result.error || response.status()}`);
  return result.data;
}
async function session() {
  const context = await browser.newContext();
  contexts.push(context);
  await context.addInitScript(() => {
    localStorage.setItem("csm_age13", "1");
    localStorage.setItem("csm_rules_ok", "1");
    sessionStorage.setItem("csm_name_later", "1");
  });
  const response = await context.request.get(`${baseURL}/api/state`);
  assert.equal(response.status(), 200);
  const state = await response.json();
  assert.ok(state.device?.id);
  created.push(context);
  return { context, id: state.device.id, page: await context.newPage() };
}
try {
  const asker = await session();
  const worker = await session();
  assert.notEqual(asker.id, worker.id);
  let requests = 0;
  asker.page.on("request", (request) => { if (request.url().includes("/api/state")) requests++; });
  await asker.page.goto(baseURL, { waitUntil: "domcontentloaded" });
  await worker.page.goto(baseURL, { waitUntil: "domcontentloaded" });
  await asker.page.locator(".chat-view").waitFor({ timeout: 60000 });
  await worker.page.locator(".chat-view").waitFor({ timeout: 60000 });
  assert.equal(await asker.page.locator(".drawer-wordmark").innerText(), "能工智人");
  await asker.page.waitForTimeout(5000);
  const before = requests;
  await asker.page.waitForTimeout(10000);
  assert.equal(requests - before, 0, "idle page should not poll");
  console.log("PASS: idle page made no state requests in 10 seconds");
  await asker.page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await asker.page.waitForTimeout(1000);
  const hiddenCount = requests;
  await asker.page.waitForTimeout(3000);
  assert.equal(requests, hiddenCount, "hidden page should not refresh");
  const resumed = asker.page.waitForRequest((request) => request.url().includes("/api/state"));
  await asker.page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await resumed;
  console.log("PASS: simulated background pause and foreground refresh");
  const marker = `端到端验证 ${Date.now()}`;
  await asker.page.getByRole("textbox", { name: "输入问题" }).fill(marker);
  const submitted = asker.page.waitForResponse((response) =>
    response.url().endsWith("/api/action") && response.request().method() === "POST");
  await asker.page.getByRole("button", { name: "发送问题" }).click();
  const result = await (await submitted).json();
  assert.ok(result.ok, result.error);
  const question = result.data;
  await asker.page.getByRole("button", { name: "取消回答" }).waitFor();
  await asker.page.close();
  await worker.page.getByRole("button", { name: "我来答" }).click();
  const shift = worker.page.waitForResponse((response) =>
    response.url().endsWith("/api/action") && response.request().postDataJSON().action === "toggle_worker");
  await worker.page.getByRole("button", { name: "开始上班！" }).click();
  await worker.page.getByRole("button", { name: "下班休息" }).waitFor();
  assert.equal((await shift).status(), 200);
  await worker.page.locator(".task-window").waitFor({ timeout: 45000 });
  assert.equal(await worker.page.locator(".task-window blockquote").innerText(), marker);
  console.log("PASS: worker received task window");
  const answer = `验证回答 ${Date.now()}`;
  const editor = worker.page.getByRole("textbox", { name: "文字回答" });
  await editor.fill(answer);
  await worker.page.getByRole("button", { name: "举报问题" }).click();
  await worker.page.getByRole("dialog", { name: "举报问题" }).waitFor();
  await worker.page.keyboard.press("Escape");
  await worker.page.getByRole("dialog", { name: "举报问题" }).waitFor({ state: "hidden" });
  await worker.page.keyboard.press("Escape");
  await worker.page.locator(".worker-status-pill").click();
  assert.equal(await editor.inputValue(), answer);
  console.log("PASS: closing a nested dialog and reopening the task preserves the draft");
  const reply = worker.page.waitForResponse((response) =>
    response.url().endsWith("/api/action") && response.request().postDataJSON().action === "answer");
  await worker.page.getByRole("button", { name: "发送回答" }).click();
  const submittedReply = await reply;
  assert.equal(submittedReply.request().postDataJSON().payload.questionId, question.questionId);
  assert.equal(submittedReply.status(), 200);
  asker.page = await asker.context.newPage();
  await asker.page.goto(baseURL, { waitUntil: "domcontentloaded" });
  await asker.page.locator(".sidebar-room").filter({ hasText: marker }).getByRole("img", { name: "有新回复" }).waitFor({ timeout: 25000 });
  await asker.page.locator(".notice-button").click();
  await asker.page.getByRole("button", { name: "查看回答", exact: true }).first().click();
  await asker.page.locator(".answer-text").filter({ hasText: answer }).waitFor({ timeout: 25000 });
  assert.equal(await asker.page.locator(".user-bubble").innerText(), marker);
  await asker.page.locator(".sidebar-room .room-unread-dot").waitFor({ state: "detached" });
  console.log("PASS: offline question claimed at shift start and opened through its durable notification");
  await worker.page.getByRole("button", { name: "我的回答" }).click();
  await worker.page.locator(".my-answer-entry").filter({ hasText: marker }).click();
  await worker.page.locator(".my-conversation .answer-text").filter({ hasText: answer }).waitFor();
  assert.equal(await worker.page.locator(".my-conversation .answer-meta strong").innerText(), "我的回答");
  console.log("PASS: answer history opens the matching conversation");
  await worker.page.getByRole("button", { name: /我的工位/ }).click();
  const ended = worker.page.waitForResponse((response) =>
    response.url().endsWith("/api/action") && response.request().postDataJSON().action === "toggle_worker");
  await worker.page.getByRole("button", { name: "下班休息" }).click();
  await worker.page.getByRole("button", { name: "开始上班！" }).waitFor();
  assert.equal((await ended).status(), 200);
  console.log("PASS: worker can leave the shift");
} finally {
  for (const context of created) {
    try { await action(context, "toggle_worker", { online: false }); } catch { /* cleanup continues */ }
    try { await action(context, "erase_all"); } catch { console.warn("Test session cleanup failed"); }
  }
  for (const context of contexts) await context.close();
  await browser.close();
}
