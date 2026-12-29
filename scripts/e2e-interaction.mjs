// Run against the local app. All API and Realtime traffic is intercepted.
// Hold responses until the DOM proves that the click already took effect.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const base = process.env.E2E_BASE_URL || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: process.env.E2E_BROWSER || (process.platform === "win32"
    ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" : undefined),
  headless: true,
});

const timestamp = new Date().toISOString();
const question = {
  id: "q1", room_id: "r1", mode: "normal", text: "旧对话", thinking_level: 3,
  created_at: timestamp, status: "answered", reward: 1,
  answer: { id: "a1", worker_device_id: "other", worker_name: "小树", text: "收到你的问题啦。",
    up_count: 0, down_count: 0, super_count: 0, my_rating: null, my_super_count: 0, created_at: timestamp },
};
const owner = { id: "p1", role: "owner", title: "周末计划", partner_name: "小树", updated_at: timestamp,
  status: "active", pending_count: 0, unread: 0, last_text: "去海边" };
const job = { ...owner, id: "p2", role: "worker", title: "猫咪插画", pending_count: 1 };

function fixture() {
  return {
    device: {
      id: "local-user", credits: 120, display_name: "小宇", adult: true, restricted: false,
      model_level: 0, model_color: 0, stats_likes: 0, stats_answered: 0, stats_perf: null,
      daily_multimodal_limit: 20, daily_multimodal_used: 0, daily_date: timestamp.slice(0, 10),
      accept_dm: true, link_global: false,
    },
    worker: { online: false, modes: ["normal"], current_question: null, context: [] },
    online: { workers: 2, askers: 0 }, queue: { waiting: 0, workers: 2, est_seconds: 0 },
    questions: [structuredClone(question)], room_id: "r1", projects: [owner, job],
    notifications: [{ id: "n1", title: "新回复", body: "打开看看", created_at: timestamp, kind: "answer" }],
    mutes: [], blocks: [], ledger: [], features: { reports: true },
  };
}

const errors = [];
const pages = [];
async function setup(width = 1280, task = false) {
  const page = await browser.newPage({
    viewport: { width, height: 800 }, serviceWorkers: "block", reducedMotion: width < 500 ? "reduce" : "no-preference",
  });
  pages.push(page);
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(6000);
  const state = fixture();
  if (task) {
    state.worker.online = true;
    state.worker.current_question = { ...question, answer: null, status: "assigned",
      assigned_at: timestamp, deadline: new Date(Date.now() + 90_000).toISOString() };
  }
  const requests = [];
  await page.addInitScript(() => {
    localStorage.setItem("csm_age13", "1");
    localStorage.setItem("csm_rules_ok", "1");
    localStorage.setItem("carbon-sound", "off");
  });
  await page.routeWebSocket(/supabase/, () => {});
  let deferred;
  await page.route("**/api/state", (route) => {
    if (!deferred) return route.fulfill({ json: state });
    const capture = deferred;
    deferred = null;
    const old = structuredClone(state);
    capture(() => route.fulfill({ json: old }));
  });
  function holdRead() {
    return new Promise(resolve => { deferred = resolve; });
  }
  await page.route("**/api/action", async (route) => {
    const { action, payload } = route.request().postDataJSON();
    if (action === "project_get") {
      const project = state.projects.find((item) => item.id === payload.projectId);
      return route.fulfill({ json: { ok: true, data: {
        project, threads: [{ id: "t1", title: "项目对话" }],
        messages: [{ id: "m1", thread_id: "t1", mode: "normal", text: "一起去哪里？",
          status: project.role === "owner" ? "answered" : "pending", answer_text: "去海边",
          created_at: timestamp, answered_at: timestamp, super_count: 0, rating: null }],
      } } });
    }
    const reply = await new Promise((resolve) => requests.push({ action, payload, resolve }));
    await route.fulfill(reply);
  });
  await page.goto(base, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator(".chat-view").waitFor({ timeout: 30000 });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const next = async (action) => {
    await expect.poll(() => requests[0]?.action).toBe(action);
    const { payload, resolve } = requests.shift();
    return {
      payload, succeed: (data = {}) => resolve({ json: { ok: true, data } }),
      fail: () => resolve({ status: 409, json: { error: "模拟保存失败" } }),
    };
  };
  return { state, page, next, button, holdRead };
}

async function chat() {
  const { page, state, next, button } = await setup();
  const input = page.getByRole("textbox", { name: "输入问题" });
  await input.fill("先问一个问题");
  await button("我来答").click();
  await expect(page.locator(".sidebar-room")).toContainText("猫咪插画");
  await expect(page.getByText("旧对话")).toHaveCount(0);
  await button("我来问").click();
  await expect(input).toHaveValue("先问一个问题");
  await page.locator(".thinking-trigger").click();
  const slider = page.getByRole("slider", { name: "思考强度" });
  await slider.press("End");
  await expect(slider).toHaveValue("5");
  await expect(page.locator(".intensity-readout")).toContainText("90 秒");
  await slider.press("Escape");
  await button("发送问题").click();
  const sent = await next("ask");
  assert.equal(sent.payload.level, 5);
  await expect(input).toHaveValue("");
  await expect(page.locator(".user-bubble")).toHaveText("先问一个问题");
  await expect(page.locator(".credit-pill")).toContainText("119");
  await input.fill("下一段没写完");
  sent.fail();
  await expect(page.locator(".toast-error")).toHaveCount(1);
  await expect(page.locator(".user-bubble")).toHaveCount(0);
  await expect(page.locator(".credit-pill")).toContainText("120");
  await expect(input).toHaveValue("下一段没写完");
  await page.locator(".failed-draft").click();
  await expect(input).toHaveValue("先问一个问题");
  await input.press("Enter");
  const retry = await next("ask");
  await expect(page.locator(".user-bubble")).toHaveCount(1);
  await page.locator(".user-bubble").evaluate((el) => el.dataset.sent = "true");
  const q = { ...question, room_id: "r2", id: "q2", text: retry.payload.text,
    thinking_level: 5, status: "queued", answer: null, created_at: new Date().toISOString() };
  state.questions.unshift(q);
  state.device.credits--;
  retry.succeed({ roomId: q.room_id, questionId: q.id, credits: 119 });
  await expect(page.locator(".chat-wait-card")).toBeVisible();
  await expect(page.locator(".user-bubble")).toHaveAttribute("data-sent", "true");
  await expect(page.locator(".user-bubble")).toHaveCount(1);
  await input.fill("追问");
  await input.press("Enter");
  const follow = await next("ask");
  assert.equal(follow.payload.roomId, "r2");
  await button("我来答").click();
  follow.fail();
  await expect(page.locator(".toast-error").first()).toBeVisible();
  await button("我来问").click();
  await expect(input).toHaveValue("追问");
  await page.locator(".sidebar-room").filter({hasText: "旧对话"}).click();
  const up = button("赞同这个回答");
  const down = button("不赞同这个回答");
  await up.click();
  const vote = await next("rate");
  await expect(up).toHaveAttribute("aria-pressed", "true");
  await down.click();
  await expect(down).toHaveAttribute("aria-pressed", "true");
  vote.fail();
  const second = await next("rate");
  assert.equal(second.payload.value, "down");
  await expect(down).toHaveAttribute("aria-pressed", "true");
  Object.assign(state.questions[1].answer, { my_rating: "down", down_count: 1 });
  second.succeed({ up_count: 0, down_count: 1, my_value: "down" });
  await button("超级点赞，花费 1 算力").click();
  const star = await next("super");
  await expect(page.locator(".credit-pill")).toContainText("118");
  await expect(up).toHaveAttribute("aria-pressed", "true");
  star.fail();
  await expect(page.locator(".credit-pill")).toContainText("119");
  await expect(down).toHaveAttribute("aria-pressed", "true");
  await button("更多操作").click();
  await button("建立长期项目").click();
  await button("继续").click();
  const creation = await next("create_project");
  await expect(page.locator(".sec-project-detail")).toBeVisible();
  await expect(page.locator(".credit-pill")).toContainText("109");
  creation.fail();
  await expect(page.locator(".credit-pill")).toContainText("119");
  await expect(page.locator(".sec-project-detail")).toHaveCount(0);
  await expect(page.locator(".sec-result-card")).toHaveCount(1);
  console.log("PASS draft retention, optimistic chat, rapid reactions and independent rollback");
}

async function desk() {
  const { page, state, next, button, holdRead } = await setup(390);
  await button("我来答").click();
  await button("开始上班！").click();
  const start = await next("toggle_worker");
  await expect(button("下班休息")).toBeVisible();
  await expect(page.locator(".worker-status-pill")).toBeVisible();
  start.fail();
  await expect(button("开始上班！")).toBeVisible();
  const draw = page.locator(".worker-skill").filter({hasText:"绘画"});
  await draw.click();
  const add = await next("toggle_worker");
  await expect(draw).toHaveAttribute("aria-pressed", "true");
  const voice = page.locator(".worker-skill").filter({ hasText: "语音" });
  await voice.click();
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  add.fail();
  const voiceOnly = await next("toggle_worker");
  assert.deepEqual(voiceOnly.payload.modes, ["normal", "voice"]);
  await expect(draw).toHaveAttribute("aria-pressed", "false");
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  voiceOnly.fail();
  await expect(voice).toHaveAttribute("aria-pressed", "false");
  await draw.click();
  const saved = await next("toggle_worker");
  state.worker.modes = ["normal", "draw"];
  saved.succeed({ modes: state.worker.modes, online: false });
  await button("开始上班！").click();
  const again = await next("toggle_worker");
  assert.ok(again.payload.modes.includes("draw"));
  state.worker.online = true;
  again.succeed({ modes: state.worker.modes, online: true });
  await button("我来问").click();
  await expect(page.locator(".worker-status-pill")).toContainText("上班中");
  await page.locator(".thinking-trigger").click();
  const slider = page.getByRole("slider");
  const bounds = await slider.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 6, bounds.y + bounds.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(slider).toHaveValue("1");
  await expect(page.locator(".intensity-readout")).toContainText("30 秒");
  await slider.press("Enter");
  await page.locator(".menu-trigger").click();
  await page.locator("dialog .drawer-user").click();
  const dm = page.getByRole("switch", { name: "接受长期委托" });
  const global = page.getByRole("switch", { name: "接收其他语言的问题" });
  await dm.click();
  const setting = await next("set_accept_dm");
  await expect(dm).toHaveAttribute("aria-checked", "false");
  await global.click();
  const other = await next("set_link_global");
  await expect(global).toHaveAttribute("aria-checked", "true");
  state.device.link_global = true;
  other.succeed({ value: true });
  setting.fail();
  await expect(dm).toHaveAttribute("aria-checked", "true");
  await expect(global).toHaveAttribute("aria-checked", "true");
  await page.locator(".notice-button").click();
  await button("标为已读").click();
  const read = await next("notif_read");
  await expect(button("标为已读")).toHaveCount(0);
  read.fail();
  await expect(button("标为已读")).toBeVisible();
  await page.locator(".credit-pill").click();
  const stale = holdRead();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const release = await stale;
  await button("解锁称号").click();
  await button("确认解锁").click();
  const purchase = await next("upgrade_model");
  await expect(page.locator(".token-page .sec-stats dd").first()).toHaveText("70");
  await release();
  await expect(page.locator(".token-page .sec-stats dd").first()).toHaveText("70");
  purchase.fail();
  await expect(page.locator(".token-page .sec-stats dd").first()).toHaveText("120");
  console.log("PASS mobile role switch, shift toggle, slider dragging, settings and read-state rollback");
}

async function worker() {
  const { page, button, next, state } = await setup(1280, true);
  const task = page.locator(".task-window");
  const editor = page.locator(".worker-answer-input");
  await editor.fill("我能留下草稿吗？");
  await button("发送回答").click();
  const send = await next("answer");
  await expect(task).toBeHidden();
  send.fail();
  await expect(task).toBeVisible();
  await expect(editor).toHaveValue("我能留下草稿吗？");
  await button("跳过").click();
  const skip = await next("skip_job");
  await expect(task).toBeHidden();
  skip.fail();
  await expect(task).toBeVisible();
  await expect(editor).toHaveValue("我能留下草稿吗？");
  await button("发送回答").click();
  const done = await next("answer");
  state.worker.current_question = null;
  done.succeed({ gained: 1 });
  await expect(task).toHaveCount(0);
  console.log("PASS submit and skip hide immediately and restore the same editor on failure");
}

async function projects() {
  const { page, button, next } = await setup();
  await button("我发起的项目").click();
  const project = page.locator(".sec-result-card");
  await expect(project).toHaveCount(1);
  await expect(project).toContainText("周末计划");
  await project.click();
  const editor = page.getByRole("textbox", {name:"项目请求"});
  await editor.fill("再去看海");
  await editor.press("Enter");
  const sending = await next("project_send");
  await expect(page.locator(".user-bubble").last()).toHaveText("再去看海");
  await expect(editor).toHaveValue("");
  sending.fail();
  await page.locator(".failed-draft").click();
  await expect(editor).toHaveValue("再去看海");
  await button("赞同").click();
  const vote = await next("project_rate");
  await expect(button("赞同")).toHaveAttribute("aria-pressed", "true");
  vote.fail();
  await expect(button("赞同")).toHaveAttribute("aria-pressed", "false");
  await button("我来答").click();
  await page.locator('.drawer-item').filter({hasText:"收到的委托"}).click();
  await expect(project).toHaveCount(1);
  await expect(project).toContainText("猫咪插画");
  await project.click();
  const reply = page.getByRole("textbox", {name:"项目回复"});
  await reply.fill("给它加顶帽子");
  await button("我来问").click();
  await button("我发起的项目").click();
  await project.click();
  await expect(editor).toHaveValue("再去看海");
  await button("我来答").click();
  await page.locator(".drawer-item").filter({hasText:"收到的委托"}).click();
  await project.click();
  await expect(reply).toHaveValue("给它加顶帽子");
  await button("发送回复").click();
  const answer = await next("project_answer");
  await expect(reply).toBeHidden();
  await expect(page.locator(".answer-text")).toHaveText("给它加顶帽子");
  answer.fail();
  await expect(reply).toHaveValue("给它加顶帽子");
  console.log("PASS separate owner and worker lists, optimistic project messages, ratings and replies");
}

try {
  const checks = await Promise.allSettled([chat(), desk(), worker(), projects()]);
  for (const check of checks) if (check.status === "rejected") errors.push(check.reason);
  if (errors.length) throw new AggregateError(errors, "Interaction checks failed");
} finally {
  for (const page of pages) await page.close();
  await browser.close();
}
