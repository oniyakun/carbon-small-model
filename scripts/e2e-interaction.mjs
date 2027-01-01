// Run against the local app. All API and Realtime traffic is intercepted.
// Hold responses until the DOM proves that the click already took effect.
import assert from "node:assert/strict";
import sharp from "sharp";
import { chromium, expect } from "@playwright/test";

const base = process.env.E2E_BASE_URL || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: process.env.E2E_BROWSER || (process.platform === "win32"
    ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" : undefined),
  headless: true,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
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
    worker: { online: false, timeout_streak: 0, modes: ["normal"], current_question: null, context: [] },
    online: { workers: 2, askers: 0 }, queue: { waiting: 0, workers: 2, est_seconds: 0 },
    questions: [structuredClone(question)], room_id: "r1", projects: [owner, job], favorites: [], favoriteCount: 0,
    notifications: [{ id: "n1", title: "新回复", body: "打开看看", created_at: timestamp, kind: "answer" }],
    mutes: [], blocks: [], ledger: [], features: { reports: true },
  };
}

const errors = [];
const pages = [];
async function setup(width = 1280, task = false, realtime = null) {
  const page = await browser.newPage({
    viewport: { width, height: 800 }, serviceWorkers: "block", reducedMotion: width < 500 ? "reduce" : "no-preference",
  });
  pages.push(page);
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(6000);
  const state = fixture();
  if (task) {
    state.worker.online = true;
    state.worker.context = sampleHistory();
    state.worker.current_question = { ...question, text: "那如果赶上下雨呢？", reply_preference: "voice", answer: null, status: "assigned",
      assigned_at: timestamp, deadline: new Date(Date.now() + 90_000).toISOString() };
  }
  const requests = [];
  await page.addInitScript((sound) => {
    localStorage.setItem("csm_age13", "1");
    localStorage.setItem("csm_rules_ok", "1");
    localStorage.setItem("carbon-sound", sound ? "on" : "off");
  }, !!realtime);
  await page.routeWebSocket(/supabase/, socket => {
    if (!realtime) return;
    socket.onMessage(raw => {
      if (typeof raw !== "string") return;
      const data = JSON.parse(raw);
      const [join, ref, topic, event] = Array.isArray(data) ? data : [data.join_ref, data.ref, data.topic, data.event];
      const send = (event, payload, id = ref) => socket.send(JSON.stringify(Array.isArray(data)
        ? [join,id,topic,event,payload] : { join_ref: join, ref: id, topic, event, payload }));
      if (event === "phx_join") realtime.set(topic, () => send("broadcast", {
        type: "broadcast", event: "refresh", payload: { at: Date.now() },
      }, null));
      if (event === "phx_leave") realtime.delete(topic);
      send("phx_reply", { status: "ok", response: { postgres_changes: [] } });
    });
  });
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
    if (action === "my_answers") return route.fulfill({ json: { ok: true,
      data: { items: [{answer_id:"mine",question_id:"own",question_text:"周末",answer_text:"海边",mode:"normal",created_at:timestamp}], nextOffset:null } } });
    if (action === "my_answer_conversation") return route.fulfill({ json: { ok: true,
      data: [...sampleHistory(), {...question,id:"follow",text:"别忘了多拍几张呀。"}] } });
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

async function launchScreen() {
  const {page, state} = await setup();
  let resolveRead;
  let reads = 0;
  await page.route("**/api/state", async route => {
    reads++;
    const result = await new Promise(resolve => { resolveRead = resolve; });
    await route.fulfill(result);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const screen = page.locator(".loading-screen");
  await expect(screen.getByRole("heading", {name:"能工智人 · chathuman.lol"})).toBeVisible();
  await expect(screen.getByRole("status")).toHaveText("正在准备你的对话");
  await expect.poll(() => reads).toBe(1);
  const animatedParts = () => screen.locator("svg").evaluate(el => el.getAnimations({subtree:true}).length);
  assert(await animatedParts() > 0);
  for (const [width, height] of [[1440,900],[820,476],[390,844],[320,568],[568,244]]) {
    await page.setViewportSize({width,height});
    const box = await screen.locator("svg").boundingBox();
    assert(box && Math.abs(box.x+box.width/2-width/2) < 2 &&
      Math.abs(box.y+box.height/2-height*.49) < 2, "off-center title at " + width + "x" + height);
  }
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect.poll(animatedParts).toBe(0);
  resolveRead({status:503,json:{error:"offline"}});
  const retry=screen.getByRole("button",{name:"重新连接"});
  await expect(retry).toBeVisible();
  await expect(retry).toBeInViewport();
  await retry.press("Enter");
  await expect.poll(() => reads).toBe(2);
  await expect(screen.getByRole("status")).toHaveText("正在重新连接…");
  await expect(retry).toHaveCount(0);
  resolveRead({json:state});
  await expect(page.locator(".chat-view")).toBeVisible();
  await expect(screen).toHaveCount(0);
  assert.equal(reads,2);
  console.log("PASS line animation, 5 viewport sizes, reduced motion, connection error and keyboard retry");
}

// Release the first response at different times. The pen should draw one
// continuous stroke above the domain and settle into the welcome underline.
async function connectedUnderline() {
  const {page,holdRead,state}=await setup(1280,false,new Map());
  let reads=0;
  page.on("response",r=>{ if(r.url().endsWith("/api/state")) reads++; });
  // The worker's queue subscription and the device subscription both refresh
  // the shell on startup, without any action by the user.
  for (const [width,height,elapsed,working,type] of [
    [393,724,1400,true,false], [1260,812,880,false,true], [390,844,2730,false,false],
  ]) {
    await page.setViewportSize({width,height});
    state.worker.online=working;
    state.presenceKey="isolated-worker";
    const request=holdRead();
    await page.reload({waitUntil:"domcontentloaded"});
    const release=await request;
    reads=0;
    await page.evaluate(ms=>{
      const ink=document.querySelector("[data-ink]");
      for(const animation of ink.ownerSVGElement.getAnimations({subtree:true})) {
        animation.pause();
        animation.currentTime=ms;
      }
      const nib=document.querySelector("[data-nib]");
      const original=ink.getAttribute("d");
      window.linkMetrics={linked:false,blocked:false,otherStroke:false,error:Infinity,loops:0,
        restarted:false,progress:0,crossesDomain:false,startsAtTitle:false};
      // A busy browser can remove the overlay between two test animation frames.
      // Observe each draw, including the final update before unmount.
      const trackPen=new MutationObserver(()=>{
        const progress=-parseFloat(nib.style.strokeDashoffset);
        if(!Number.isFinite(progress))return;
        const metrics=window.linkMetrics;
        metrics.loops=Math.max(metrics.loops,ink.getAttribute("d").split("Q").length-1);
        metrics.restarted ||= progress<metrics.progress;
        metrics.progress=progress;
      });
      trackPen.observe(nib,{attributes:true,attributeFilter:["style"]});
      const monitor=()=>{
        const target=document.querySelector("[data-welcome-line]");
        const screen=ink.closest(".loading-screen");
        if(!ink.isConnected) { trackPen.disconnect(); return; }
        if(target && screen?.dataset.linking==="true"){
          const metrics=window.linkMetrics;
          metrics.linked=true;
          metrics.blocked ||= !screen.inert || getComputedStyle(screen).pointerEvents!=="none";
          metrics.otherStroke ||= getComputedStyle(target).visibility!=="hidden";
          const d=ink.getAttribute("d");
          metrics.loops=Math.max(metrics.loops,d.split("Q").length-1);
          const bounds=ink.getBBox();
          metrics.startsAtTitle ||= d.startsWith(original) && d.split("M").length===2;
          metrics.crossesDomain ||= bounds.y+bounds.height>=116;
          const end=path=>path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM());
          const a=end(ink),b=end(target);
          metrics.error=Math.hypot(a.x-b.x,a.y-b.y);
        }
        requestAnimationFrame(monitor);
      };
      requestAnimationFrame(monitor);
    },elapsed);
    await release();
    await expect(page.locator(".chat-view")).toBeVisible();
    const draft = page.getByLabel("输入问题",{exact:true});
    if(type) {
      await draft.fill("转场中");
      await draft.press("End");
      await draft.press("1");
    }
    await expect(page.locator(".loading-screen")).toHaveCount(0);
    await expect(draft).toHaveValue(type ? "转场中1" : "");
    await expect.poll(()=>reads).toBeGreaterThanOrEqual(2);
    const metrics=await page.evaluate(()=>window.linkMetrics);
    assert(metrics.linked && !metrics.blocked && !metrics.otherStroke && metrics.error<1 &&
      metrics.startsAtTitle && !metrics.crossesDomain && metrics.loops===1 && !metrics.restarted && metrics.progress>=99.9,
      "underline at "+width+"px "+JSON.stringify(metrics));
    await expect(page.locator("[data-welcome-line]")).toBeVisible();
  }
  console.log("PASS heart transition on desktop and mobile, uninterrupted pen, no domain overlap or duplicate line");
}

async function roleSwitchMotion() {
  const { page } = await setup();
  const desktop = page.locator(".desktop-sidebar .role-switch");
  const compact = page.locator(".app-header .role-switch");
  const checkSelection = async (track, label) => {
    await expect(track.locator('[aria-pressed="true"]')).toHaveText(label);
    await expect.poll(() => track.evaluate(root => {
      const selected = root.querySelector('[aria-pressed="true"]').getBoundingClientRect();
      const indicator = root.querySelector(".role-indicator").getBoundingClientRect();
      return Math.max(...["left","top","width","height"].map(key => Math.abs(selected[key] - indicator[key])));
    })).toBeLessThan(1);
  };
  await page.locator(".loading-screen").waitFor({state:"detached"});
  await checkSelection(desktop,"我来问");
  const travel = await desktop.evaluate(async root => {
    const buttons = root.querySelectorAll("button");
    const indicator = root.querySelector(".role-indicator");
    const from = indicator.getBoundingClientRect();
    const to = buttons[1].getBoundingClientRect();
    buttons[1].click();
    await new Promise(resolve => requestAnimationFrame(resolve));
    const slide = indicator.getAnimations().find(animation => animation.transitionProperty === "transform");
    if (!slide) return false;
    slide.pause();
    slide.currentTime = slide.effect.getTiming().duration / 2;
    const mid = indicator.getBoundingClientRect();
    const stable = buttons[1].getBoundingClientRect().x === to.x;
    slide.finish();
    return stable && mid.x > from.x && mid.x < to.x && mid.y === from.y && mid.width === from.width;
  });
  assert(travel, "only the role indicator should move horizontally");
  await checkSelection(desktop,"我来答");
  await desktop.getByRole("button",{name:"我来问"}).press("Enter");
  await checkSelection(desktop,"我来问");
  const left = await desktop.locator("button").first().boundingBox();
  const x = left.x + left.width/2, y = left.y + left.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x + left.width*.55, y, {steps:4});
  const dragged = await desktop.locator(".role-indicator").boundingBox();
  assert(Math.abs(dragged.x-left.x-left.width*.55)<1);
  await page.mouse.up();
  await checkSelection(desktop,"我来答");
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await checkSelection(compact,"我来答");
    await compact.getByRole("button",{name:"我来问"}).click();
    await checkSelection(compact,"我来问");
    await compact.getByRole("button",{name:"我来答"}).click();
    await checkSelection(compact,"我来答");
  }
  console.log("PASS horizontal role highlight, fixed labels, keyboard, drag and 3 compact header widths");
}

async function sidebarSelection() {
  const { page, state } = await setup();
  state.questions = Array.from({ length: 24 }, (_, i) => {
    const created = Date.now() - 60_000 * (i + 1);
    return {
      ...question, id: "question-" + i, room_id: "room-" + i,
      text: "对话 " + (i + 1), created_at: new Date(created).toISOString(),
      answer: { ...question.answer, id: "answer-" + i, created_at: new Date(created + 1000).toISOString() },
    };
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const drawer = page.locator(".desktop-sidebar .drawer");
  const current = drawer.locator('[aria-current="page"]');
  const room = name => drawer.getByRole("button", { name, exact: true });
  await expect(current).toHaveText("新对话");
  await page.locator(".loading-screen").waitFor({ state: "detached" });

  // Jump over several rows without moving the pointer. The target must own
  // the background throughout the transition, even on a quick second click.
  await page.mouse.move(600, 40);
  const samples = await drawer.evaluate(async root => {
    const rows = root.querySelectorAll(".sidebar-room");
    const sample = async row => {
      row.click();
      await new Promise(resolve => requestAnimationFrame(resolve));
      const box = row.getBoundingClientRect();
      const highlight = row.querySelector(".selection-surface") ?? row;
      return {
        current: row.getAttribute("aria-current"),
        travel: Math.abs(highlight.getBoundingClientRect().top - box.top),
        skipped: getComputedStyle(rows[3]).backgroundColor,
      };
    };
    return [await sample(rows[6]), await sample(rows[0]), await sample(rows[7])];
  });
  for (const sample of samples) {
    assert.equal(sample.current, "page");
    assert(sample.travel < 1);
    assert.equal(sample.skipped, "rgba(0, 0, 0, 0)");
  }
  await expect(current).toHaveText("对话 8");
  await expect.poll(() => current.evaluate(el => getComputedStyle(el).backgroundColor))
    .not.toBe("rgba(0, 0, 0, 0)");
  await room("对话 24").click();
  await expect(current).toHaveText("对话 24");
  await expect(room("对话 8")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await room("周末计划").click();
  await expect(current).toContainText("周末计划");
  await room("我来答").click();
  await expect(current).toContainText("我的工位");
  await drawer.locator(".sidebar-room").filter({ hasText: "猫咪插画" }).click();
  await expect(current).toContainText("猫咪插画");
  await page.getByRole("button", { name: "返回委托列表" }).click();
  await expect(current).toContainText("收到的委托");
  await room("我的回答").press("Enter");
  await expect(current).toHaveText("我的回答");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const mobile = page.locator("dialog.mobile-navigation .drawer");
  await page.locator(".menu-trigger").click();
  await expect(mobile.locator('[aria-current="page"]')).toHaveText("我的回答");
  await mobile.getByRole("button", { name: "我的工位" }).click();
  await expect(mobile).toHaveCount(0);
  await page.locator(".menu-trigger").click();
  await expect(mobile.locator('[aria-current="page"]')).toHaveText("我的工位");
  console.log("PASS stationary sidebar highlight, rapid jumps, scrolled rooms, commissions, keyboard and mobile drawer");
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
  await input.fill("追问");
  await expect(button("发送问题")).toBeDisabled();
  const q = { ...question, room_id: "r2", id: "q2", text: retry.payload.text,
    thinking_level: 5, status: "queued", answer: null, created_at: new Date().toISOString() };
  state.questions.unshift(q);
  state.device.credits--;
  retry.succeed({ roomId: q.room_id, questionId: q.id, credits: 119 });
  await expect(page.locator(".chat-wait-card")).toBeVisible();
  await expect(page.locator(".user-bubble")).toHaveAttribute("data-sent", "true");
  await expect(page.locator(".user-bubble")).toHaveCount(1);
  await expect(input).toHaveValue("追问");
  await expect(input).toBeEditable();
  await expect(button("发送问题")).toBeDisabled();
  await expect(page.locator(".composer-disclaimer")).toContainText("收到回答或取消后再发送");
  await input.press("Enter");
  await expect(input).toHaveValue("追问");
  await expect(page.locator(".user-bubble")).toHaveCount(1);
  await expect(page.locator(".credit-pill")).toContainText("119");
  await button("新对话").click();
  await input.fill("独立的话题");
  await button("发送问题").click();
  const separate = await next("ask");
  assert.equal(separate.payload.text, "独立的话题");
  assert.equal(separate.payload.roomId, null);
  separate.fail();
  await expect(input).toHaveValue("独立的话题");
  await page.locator(".sidebar-room").filter({hasText:"旧对话"}).click();
  await input.fill("另一段对话的追问");
  await input.press("Enter");
  const independent = await next("ask");
  assert.equal(independent.payload.roomId, "r1");
  independent.fail();
  await expect(input).toHaveValue("另一段对话的追问");
  await page.locator(".sidebar-room").filter({hasText:q.text}).click();
  await expect(input).toHaveValue("追问");
  await expect(button("发送问题")).toBeDisabled();
  Object.assign(q, {status:"assigned",assigned_at:timestamp,deadline:new Date(Date.now()+60000).toISOString()});
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".thought-label")).toContainText("正在认真回答");
  await input.press("Enter");
  await expect(button("发送问题")).toBeDisabled();
  await expect(input).toHaveValue("追问");
  Object.assign(q, {status:"answered",answer:{...question.answer,id:"a2",text:"第一题的回答"}});
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".answer-text")).toContainText("第一题的回答");
  await expect(button("发送问题")).toBeEnabled();
  await expect(input).toHaveValue("追问");
  await input.press("Enter");
  const follow = await next("ask");
  assert.equal(follow.payload.roomId, "r2");
  assert.deepEqual(follow.payload.context, ["q2"]);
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
  await button("添加为喜欢的小模型").click();
  await button("确认添加").click();
  const creation = await next("add_favorite_model");
  await expect(button("喜欢小模型 小树")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".credit-pill")).toContainText("109");
  creation.fail();
  await expect(page.locator(".credit-pill")).toContainText("119");
  await expect(page.locator(".sec-project-detail")).toHaveCount(0);
  await expect(button("喜欢小模型 小树")).toHaveAttribute("aria-pressed", "false");
  console.log("PASS queued/assigned draft lock, independent rooms, reply context, optimistic chat and rollback");
}

async function modelTitles() {
  const {page, state, next, button} = await setup();
  const names = ["Human", "Human Thinking", "Human Agent", "中国大学生", "群友猪猪"];
  const list = page.getByRole("group", {name:"称号", exact:true});
  const rows = list.locator(".title-row");
  const active = list.locator('[aria-pressed="true"]');
  const identity = page.locator(".desktop-sidebar .drawer-identity small");
  const sync = () => page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.locator(".credit-pill").click();
  await expect(rows.locator("strong")).toHaveText(names);
  await expect(active).toContainText("Human");
  await expect(rows.nth(2)).toBeDisabled();
  await rows.nth(1).click();
  await expect(page.getByRole("dialog")).toContainText("Human Thinking");
  await button("确认解锁").click();
  const buy = await next("upgrade_model");
  assert.equal(buy.payload.level,1);
  await expect(active).toContainText("Human Thinking");
  await expect(identity).toContainText("Human Thinking");
  await expect(page.locator(".credit-pill")).toContainText("70");
  Object.assign(state.device,{credits:70,model_level:1,model_color:1});
  buy.succeed({level:1});
  await expect(rows.first()).toBeEnabled();
  await expect(page.getByText("再攒 30 算力，就能解锁「Human Agent」。")).toBeVisible();
  await rows.first().click();
  const change=await next("set_model_color");
  assert.equal(change.payload.color,0);
  await expect(active.locator("strong")).toHaveText("Human");
  change.fail();
  await expect(active.locator("strong")).toHaveText("Human Thinking");
  for (const level of [5,6]) {
    Object.assign(state.device,{model_level:level,model_color:level,credits:1500+level});
    await sync();
    await expect(page.locator(".credit-pill")).toContainText(String(1500+level));
    await expect(active.locator("strong")).toHaveText("群友猪猪");
    await expect(identity).toContainText("群友猪猪");
    await expect(rows).toHaveCount(5);
    await expect(list.locator(".title-unlock")).toHaveCount(0);
    await expect(rows.filter({hasText:"切换"})).toHaveCount(4);
  }
  await rows.nth(3).click();
  const equip=await next("set_model_color");
  assert.equal(equip.payload.color,3);
  state.device.model_color=3;
  equip.succeed({color:3});
  await expect(identity).toContainText("中国大学生");
  await expect(page.locator(".credit-pill")).toContainText("1506");
  for(const width of [320,390,1280]) {
    await page.setViewportSize({width,height:850});
    // The desktop sidebar animates closed when crossing the mobile breakpoint.
    await expect.poll(() => list.evaluate(el => {
      const buttons = [...el.querySelectorAll("button")];
      const height = buttons[0].getBoundingClientRect().height;
      return buttons.every(row => {
        const box = row.getBoundingClientRect();
        const status = row.querySelector(".title-state").getBoundingClientRect();
        return row.scrollWidth <= row.clientWidth + 1 && Math.abs(box.height - height) < 1 &&
          Math.abs(box.y + box.height / 2 - status.y - status.height / 2) < 1;
      });
    })).toBe(true);
  }
  await button("我来答").click();
  await button("答题榜").click();
  const rank=await next("ranking");
  const entries=[0,1,2,3,4,5,6].map((mv,i)=>({id:String(i),rank:i+1,name:"小模型"+i,mv,answered:10,up:1,superCount:0,score:13}));
  rank.succeed({list:entries,mine:entries[0]});
  await expect(page.locator(".sec-rank-row small")).toHaveText([...names,"群友猪猪","群友猪猪"]);
  console.log("PASS five titles, purchase, switch rollback, old tiers, prices, responsive alignment and leaderboard");
}

async function desk() {
  const { page, state, next, button, holdRead } = await setup(390);
  // This page starts with reduced motion already enabled. No leftover
  // launch underline may cover the desk or the titles below.
  await expect(page.locator(".loading-screen")).toHaveCount(0);
  await button("我来答").click();
  await button("开始上班！").click();
  const start = await next("toggle_worker");
  await expect(button("下班休息")).toBeVisible();
  await expect(page.locator(".worker-status-pill")).toBeVisible();
  start.fail();
  await expect(button("开始上班！")).toBeVisible();
  await expect(page.locator(".worker-skill")).toHaveCount(0);
  await button("开始上班！").click();
  const again = await next("toggle_worker");
  assert.deepEqual(again.payload, { online: true });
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
  const dm = page.getByRole("switch", { name: "接受指定委托" });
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
  await page.getByRole("button", { name: /Human Thinking.*50 算力解锁/ }).click();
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
  await pasteImage(editor);
  await expect(task.locator(".attachment-preview img")).toBeVisible();
  await button("发送回答").click();
  const send = await next("answer");
  assert.match(send.payload.imageDataUrl,/^data:image\/jpeg/);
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

async function favoriteFlow() {
  const {page, state, next, button}=await setup();
  const model={id:"other",name:"小树",color:0,available:true};
  state.projects=[];
  state.device.revealed=false;
  state.device.credits=10;
  state.questions.push({...question,id:"same-model",room_id:"another",text:"另一次相遇",
    answer:{...question.answer,id:"second"}});
  await page.reload();
  await expect(button("我发起的项目")).toHaveCount(0);
  await page.locator(".sidebar-room").filter({hasText:"旧对话"}).click();
  await button("喜欢小模型 小树").click();
  await expect(page.getByRole("dialog")).toContainText("10 算力");
  await expect(page.getByRole("dialog")).toContainText("匿名");
  await button("确认添加").click();
  const saved=await next("add_favorite_model");
  assert.equal(saved.payload.answerId,"a1");
  await expect(page.locator(".credit-pill")).toHaveText(/0\s*算力/);
  await expect(button("喜欢小模型 小树")).toHaveAttribute("aria-pressed","true");
  state.favorites=[model];state.device.credits=0;
  saved.succeed({model,credits:0});
  await page.waitForTimeout(480);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".sidebar-room")).toHaveCount(2);
  await expect(page.locator(".answer-text")).toHaveText(question.answer.text);
  await page.locator(".sidebar-room").filter({hasText:"另一次相遇"}).click();
  await button("更多操作").click();
  await button("添加为喜欢的小模型").click();
  await expect(page.getByText("Ta 已经是你喜欢的小模型了",{exact:true})).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const field=page.getByLabel("输入问题",{exact:true});
  await field.fill("我还想问你一件事");
  await button("选择小模型，当前随机匹配").click();
  await page.getByRole("group",{name:"选择小模型"}).getByRole("button",{name:"小树"}).click();
  await expect(field).toHaveValue("我还想问你一件事");
  await expect(page.locator(".thinking-trigger")).toHaveCount(0);
  await expect(page.locator(".user-bubble")).toHaveText("另一次相遇");
  await field.press("Enter");
  const dispatch=await next("ask");
  assert.equal(dispatch.payload.recipient,model.id);
  assert.equal(dispatch.payload.roomId,"another");
  assert.deepEqual(dispatch.payload.context,["same-model"]);
  const direct={...question,id:"d1",room_id:"another",text:dispatch.payload.text,status:"queued",answer:null,
    requested_worker_id:model.id,created_at:new Date().toISOString()};
  state.questions.unshift(direct);
  dispatch.succeed({roomId:direct.room_id,questionId:direct.id,credits:0});
  await expect(button("撤回委托")).toBeVisible();
  await field.fill("这条先留着");
  await button("选择小模型，当前小树").click();
  await button("随机匹配").click();
  await expect(field).toHaveValue("这条先留着");
  await expect(button("发送问题")).toBeDisabled();
  await button("撤回委托").click();
  const withdrawal=await next("cancel_question");
  assert.equal(withdrawal.payload.questionId,"d1");
  Object.assign(direct,{status:"cancelled",cancelled_at:timestamp,cancel_refund:0});
  withdrawal.succeed({refund:0,cancelledAt:timestamp});
  await expect(button("发送问题")).toBeEnabled();
  await expect(page.locator(".chat-expired")).toContainText("委托已撤回");
  await expect(page.locator(".credit-pill")).toHaveText(/0\s*算力/);
  await button("新对话").click();
  await expect(button("选择小模型，当前随机匹配")).toBeVisible();
  await expect(field).toHaveValue("");
  console.log("PASS private favorite costs 10 once, duplicate handled at zero credits, no new room, chooser keeps drafts, direct withdrawal");
}

async function commissionFlow() {
  const {page,state,button,next}=await setup(390);
  const title="你被一个人添加为喜欢的小模型了！";
  await button("我来答").click();
  state.favoriteCount=1;
  state.notifications=[{id:"fav",kind:"model_favorite",title,body:"",data:{},created_at:timestamp}];
  await page.evaluate(()=>window.dispatchEvent(new Event("online")));
  await expect(page.locator(".worker-totals")).toContainText("被喜欢1人");
  await expect(page.getByText(title,{exact:true})).toBeVisible();
  state.projects=[{...job,id:"direct:private",title:"今天过得怎么样？",partner_name:"小海",direct:true}];
  state.notifications.unshift({id:"dm",kind:"commission",title:"收到一条新委托",body:"来看看",data:{roomId:"private",questionId:"dm1"},created_at:timestamp});
  await page.evaluate(()=>window.dispatchEvent(new Event("online")));
  await page.locator(".notice-button").click();
  await expect(page.locator(".sec-notification").filter({hasText:title})).not.toContainText("小海");
  await button("查看委托").click();
  const read=await next("notif_read");
  assert.equal(read.payload.id,"dm");
  state.notifications[0].read_at=timestamp;
  read.succeed();
  const load=await next("commission_get");
  assert.equal(load.payload.roomId,"private");
  const turn={...question,id:"dm1",room_id:"private",requested_worker_id:state.device.id,status:"queued",text:"今天过得怎么样？",answer:null};
  load.succeed([question,turn]);
  const reply=page.getByLabel("委托回复");
  await expect(page.locator(".user-bubble").last()).toHaveText(turn.text);
  await reply.fill("有点忙，不过很开心");
  await pasteImage(reply);
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("发送回复").click();
  const answer=await next("commission_answer");
  assert.equal(answer.payload.questionId,"dm1");
  assert.match(answer.payload.imageDataUrl,/^data:image\/jpeg/);
  await expect(reply).toHaveCount(0);
  await expect(page.locator(".answer-text").last()).toHaveText("有点忙，不过很开心");
  answer.fail();
  const refresh=await next("commission_get");
  refresh.succeed([question,turn]);
  await expect(reply).toHaveValue("有点忙，不过很开心");
  await reply.press("Enter");
  const again=await next("commission_answer");
  state.projects[0].pending_count=0;
  state.device.credits++;
  again.succeed({answer_id:"danswer",gained:1});
  const reread=await next("commission_get");
  reread.succeed([question,{...turn,status:"answered",answer:{...question.answer,id:"danswer",
    worker_device_id:state.device.id,text:again.payload.text}}]);
  await expect(page.locator('.my-conversation .answer-block[data-mine="true"]')).toContainText(again.payload.text);
  await expect(reply).toHaveCount(0);
  console.log("PASS anonymous alert, distinct favorites total, notification opens scoped commission, reply rollback and success");
}

async function projects() {
  const { page, button, next } = await setup();
  await expect(button("我发起的项目")).toHaveCount(0);
  const old = page.locator(".sidebar-room").filter({hasText:"周末计划"});
  const project = page.locator(".sec-result-card");
  await old.click();
  const editor = page.getByRole("textbox", {name:"委托",exact:true});
  await editor.fill("再去看海");
  await pasteImage(editor);
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await editor.press("Enter");
  const sending = await next("project_send");
  assert.match(sending.payload.imageDataUrl,/^data:image\/jpeg/);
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
  const reply = page.getByRole("textbox", {name:"委托回复",exact:true});
  await reply.fill("给它加顶帽子");
  await pasteImage(reply);
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("我来问").click();
  await old.click();
  await expect(editor).toHaveValue("再去看海");
  await button("我来答").click();
  await page.locator(".drawer-item").filter({hasText:"收到的委托"}).click();
  await project.click();
  await expect(reply).toHaveValue("给它加顶帽子");
  await button("发送回复").click();
  const answer = await next("project_answer");
  assert.match(answer.payload.imageDataUrl,/^data:image\/jpeg/);
  await expect(reply).toBeHidden();
  await expect(page.locator(".answer-text")).toHaveText("给它加顶帽子");
  answer.fail();
  await expect(reply).toHaveValue("给它加顶帽子");
  console.log("PASS separate owner and worker lists, optimistic project messages, ratings and replies");
}


function sampleHistory() {
  const prior = { ...question, id: "earlier", text: "休息的时候，你最喜欢做什么？" };
  const own = { ...question, id: "own", text: "那周末有什么小计划？",
    answer: { ...question.answer, id: "mine", text: "我想拎着相机，去海边等日落。", worker_device_id: "local-user", worker_name: "小宇" } };
  return [prior, own];
}

async function side(locator, container, right) {
  await expect(locator).toBeVisible();
  // Measure after the sidebar has finished adapting to a viewport change.
  await expect.poll(async () => {
    const [outer, inner] = await Promise.all([container.boundingBox(), locator.boundingBox()]);
    if (!outer || !inner) return Infinity;
    return Math.abs(right ? outer.x + outer.width - inner.x - inner.width : inner.x - outer.x);
  }).toBeLessThanOrEqual(4);
}

async function checkReplyBubble(other, mine, question) {
  const style = locator => locator.evaluate(el => {
    const s=getComputedStyle(el);
    return [s.backgroundColor,s.borderRadius,s.paddingLeft,s.paddingTop];
  });
  const incoming = await style(other);
  const outgoing = await style(mine);
  assert.deepEqual(incoming,await style(question));
  assert.notEqual(incoming[0],"rgba(0, 0, 0, 0)");
  assert.notEqual(incoming[0],outgoing[0]);
  assert.deepEqual(incoming.slice(1),outgoing.slice(1));
}

async function historyAndFeedback() {
  const { page, button, next } = await setup();
  await button("我来答").click();
  await page.locator(".drawer-item").filter({hasText:"我的回答"}).click();
  await page.locator(".my-answer-entry").click();
  const turns = page.locator(".my-conversation .chat-turn");
  await expect(turns).toHaveCount(3);
  await side(turns.nth(1).locator(".user-bubble"),turns.nth(1),false);
  await side(turns.nth(1).locator(".answer-text"),turns.nth(1),true);
  await side(turns.nth(2).locator(".user-bubble"),turns.nth(2),false);
  await expect(turns.first().locator(".answer-block")).toHaveAttribute("data-mine","false");
  const other=turns.last().locator(".answer-text");
  const mine=turns.nth(1).locator(".answer-text");
  for(const width of [1280,390,320]) {
    await page.setViewportSize({width,height:800});
    await side(other,turns.last(),false);
    await side(mine,turns.nth(1),true);
    await checkReplyBubble(other,mine,turns.last().locator(".user-bubble"));
  }
  await page.setViewportSize({width:1280,height:800});
  await button("设置").click();
  await button("写反馈").click();
  const submit=button("提交反馈");
  await expect(submit).toBeDisabled();
  await page.locator("#feedback-content").fill("测试一条反馈说明");
  await submit.click();
  const first = await next("complaint");
  assert.equal(first.payload.text, "测试一条反馈说明");
  first.fail();
  await expect(submit).toBeEnabled();
  await expect(page.locator("#feedback-content")).toHaveValue(first.payload.text);
  await submit.click();
  (await next("complaint")).succeed({complaintId:"mock"});
  await expect(page.locator("#feedback-content")).toHaveCount(0);
  console.log("PASS multi-worker history alignment and complaint failure recovery");
}

// Synthetic paste events keep automated checks independent of the OS clipboard.
async function pasteImage(editor, options = {}) {
  return editor.evaluate(async (input, options) => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", "clipboard fallback");
    if (!options.textOnly) {
      const canvas = document.createElement("canvas");
      canvas.width = 1920;
      canvas.height = 1080;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ab89ed";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const png = await new Promise(resolve => canvas.toBlob(resolve));
      for (let i = 0; i < (options.count ?? 1); i++) {
        clipboard.items.add(new File([options.fake ? "not an image" : png], options.name ?? "image.png",
          {type:options.type ?? "image/png"}));
      }
    }
    const event = new ClipboardEvent("paste", {clipboardData:clipboard, bubbles:true, cancelable:true});
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }, options);
}

async function pastedDraft() {
  const {page, state, button, next} = await setup();
  const editor = page.getByRole("textbox",{name:"输入问题"});
  const preview = page.locator(".attachment-preview img");
  const send = button("发送问题");
  const caption = "这是我刚截的图";
  await editor.fill(caption);
  assert.equal(await pasteImage(editor,{textOnly:true}),false);
  assert.equal(await pasteImage(editor,{name:"screenshot"}),true);
  await expect(preview).toBeVisible();
  await expect(editor).toHaveValue(caption);
  const src = await preview.getAttribute("src");
  assert.match(src,/^data:image\/jpeg;base64,/);
  const info=await sharp(Buffer.from(src.split(",")[1],"base64")).metadata();
  assert.deepEqual([info.width,info.height],[1280,720]);
  await pasteImage(editor);
  await expect(page.getByText("已有附件，请先移除再粘贴图片")).toBeVisible();
  assert.equal(await preview.getAttribute("src"),src);
  await editor.press("Enter");
  const request = await next("ask");
  assert.equal(request.payload.text,caption);
  assert.equal(request.payload.mode,"photo");
  assert.equal(request.payload.imageDataUrl,src);
  request.fail();
  await expect(preview).toBeVisible();
  await expect(editor).toHaveValue(caption);
  await button("移除附件").click();
  for (const [options, message] of [
    [{type:"application/pdf",name:"report.pdf"},"只能粘贴图片文件"],
    [{fake:true},"图片格式不符"],
    [{count:2},"每次只能粘贴一张图片"],
  ]) {
    await pasteImage(editor,options);
    await expect(page.locator(".toast-error").filter({hasText:message})).toBeVisible();
    await expect(preview).toHaveCount(0);
    await expect(editor).toHaveValue(caption);
  }
  // While decoding the user can type, but Enter must not send just the caption.
  await page.evaluate(()=>{
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap=(...args)=>new Promise(resolve=>{
      window.finishImage = () => resolve(decode(...args));
    });
  });
  await pasteImage(editor);
  await expect.poll(()=>page.evaluate(()=>typeof window.finishImage)).toBe("function");
  await expect(send).toBeDisabled();
  await editor.press("Enter");
  await expect(editor).toHaveValue(caption);
  await page.locator(".sidebar-room").filter({hasText:"旧对话"}).click();
  await page.evaluate(()=>window.finishImage());
  await expect(editor).toHaveValue("");
  await expect(preview).toHaveCount(0);
  await editor.fill("另一段聊天");
  await expect(send).toBeEnabled();
  // Confirmation has to succeed before pasted pixels are attached.
  state.device.adult=false;
  await page.reload();
  await editor.fill(caption);
  await pasteImage(editor);
  await button("取消").click();
  await expect(preview).toHaveCount(0);
  await expect(send).toBeEnabled();
  await pasteImage(editor);
  await button("我已满 18 周岁").click();
  const age=await next("set_adult");
  await expect(preview).toHaveCount(0);
  age.fail();
  await expect(page.getByRole("dialog")).toContainText("未能确认年龄");
  await button("我已满 18 周岁").click();
  const again=await next("set_adult");
  state.device.adult=true;
  again.succeed({adult:true});
  await expect(preview).toBeVisible();
  await expect(editor).toHaveValue(caption);
  await button("移除附件").click();
  state.device.restricted=true;
  await page.reload();
  await pasteImage(editor);
  await expect(page.getByText("当前账号仅可发送文字")).toBeVisible();
  await expect(preview).toHaveCount(0);
  console.log("PASS paste compression, plain text, invalid/duplicate files, age gate, restrictions, rollback and room switching");
}

async function imageFile(page, button, composer = page.locator(".chat-view")) {
  await composer.getByRole("button", {name:"添加图片或画一张", exact:true}).click();
  const picker = page.getByLabel("拍摄或选择图片",{exact:true});
  await picker.setInputFiles({name:"fake.png",mimeType:"image/png",buffer:Buffer.from("invalid media")});
  await expect(page.locator(".attachment-error")).toBeVisible();
  await expect(button("添加图片")).toBeDisabled();
  const bytes=await sharp({create:{width:1900,height:920,channels:3,background:"#7861bc"}}).png().toBuffer();
  await picker.setInputFiles({name:"real.png",mimeType:"image/png",buffer:bytes});
  await button("添加图片").click();
  await expect(page.locator(".attachment-preview img")).toBeVisible();
}

async function freeMessages() {
  const {page, button, next, state} = await setup(390);
  for (const width of [320,360,390,540,780,1280]) {
    await page.setViewportSize({width,height:800});
    const tools = page.locator(".composer-tools");
    await expect(tools).toBeVisible();
    const { overflow, wrap }=await tools.evaluate(el=>{
      const rows=[...el.querySelectorAll("button")].filter(btn=>btn.offsetWidth).map(btn=>Math.round(btn.getBoundingClientRect().top));
      return {overflow:el.scrollWidth-el.clientWidth,wrap:Math.max(...rows)-Math.min(...rows)};
    });
    assert(overflow<2&&wrap<10,"composer overflow at "+width+" width "+overflow+" wrap "+wrap);
  }
  await page.setViewportSize({width:390,height:800});
  await page.locator(".preference-trigger").click();
  await button("语音").click();
  await imageFile(page,button);
  await button("发送问题").click();
  const sent = await next("ask");
  assert.equal(sent.payload.preference,"voice");
  assert.equal(sent.payload.mode,"photo");
  assert.match(sent.payload.imageDataUrl,/^data:image\/jpeg/);
  const info=await sharp(Buffer.from(sent.payload.imageDataUrl.split(",")[1],"base64")).metadata();
  assert(info.width<=1280);
  await expect(page.locator(".prompt-picture")).toBeVisible();
  await expect(page.locator(".credit-pill")).toContainText("118");
  await expect(page.locator(".preference-trigger")).toContainText("回复偏好");
  sent.fail();
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("移除附件").click();
  const field=page.getByLabel("输入问题");
  await field.fill("有人吗？");
  await button("发送问题").click();
  const waiting=await next("ask");
  assert.equal(waiting.payload.mode,"normal");
  assert.equal(waiting.payload.preference,"voice");
  const q={...question,id:"queued",room_id:"waiting",answer:null,text:waiting.payload.text,
    status:"queued",reply_preference:"voice",created_at:"2025-01-01T12:00:00Z",expires_at:null};
  state.questions.unshift(q);
  state.device.credits=119;
  waiting.succeed({roomId:q.room_id,questionId:q.id,expiresAt:null});
  await expect(button("取消回答")).toBeVisible();
  await expect(page.getByText("排队中",{exact:false})).toHaveCount(0);
  await expect(page.locator(".chat-wait-card")).not.toContainText("剩余");
  await field.fill("这次想给你看张图");
  await imageFile(page,button);
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await expect(button("发送问题")).toBeDisabled();
  await field.press("Enter");
  await button("取消回答").click();
  const cancel=await next("cancel_question");
  assert.equal(cancel.payload.status,"queued");
  await expect(button("取消回答")).toHaveCount(0);
  await expect(button("发送问题")).toBeDisabled();
  await field.press("Enter");
  cancel.fail();
  await expect(button("取消回答")).toBeVisible();
  await expect(button("发送问题")).toBeDisabled();
  await expect(field).toHaveValue("这次想给你看张图");
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("取消回答").click();
  const again=await next("cancel_question");
  Object.assign(q,{status:"cancelled",cancelled_at:timestamp,cancel_refund:1});
  state.device.credits=120;
  again.succeed({refund:1,cancelledAt:timestamp});
  await expect(page.locator(".chat-expired")).toContainText("已退回 1 算力");
  await expect(page.locator(".credit-pill")).toContainText("120");
  await expect(page.locator(".chat-wait-card")).toHaveCount(0);
  await expect(button("发送问题")).toBeEnabled();
  await expect(field).toHaveValue("这次想给你看张图");
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("发送问题").click();
  const photo=await next("ask");
  assert.equal(photo.payload.roomId,q.room_id);
  assert.equal(photo.payload.mode,"photo");
  photo.fail();
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("重新编辑").click();
  await expect(field).toHaveValue(waiting.payload.text);
  await expect(page.locator(".preference-trigger")).toContainText("想要语音");
  console.log("PASS 6 composer widths, compressed ask, unlimited wait, cancellation rollback and refund");
}

async function cancelAssignedAndReadReply() {
  const {page,button,next,state} = await setup();
  const old = { ...question, status: "assigned", answer: null, assigned_at: timestamp,
    deadline: new Date(Date.now()+90000).toISOString() };
  state.questions=[old];
  await page.reload();
  await page.locator(".sidebar-room").filter({hasText:"旧对话"}).click();
  const draft = page.getByLabel("输入问题");
  await draft.fill("准备好的下一条");
  await expect(button("发送问题")).toBeDisabled();
  await button("取消回答").click();
  await expect(page.getByRole("dialog",{name:"要取消回答吗？"})).toContainText("算力不退回");
  await button("继续等待").click();
  await expect(page.locator(".chat-wait-card")).toBeVisible();
  await expect(button("发送问题")).toBeDisabled();
  await button("取消回答").click();
  await button("确认取消").click();
  const cancelled=await next("cancel_question");
  await expect(button("发送问题")).toBeDisabled();
  await draft.press("Enter");
  assert.equal(cancelled.payload.status,"assigned");
  assert.equal(cancelled.payload.assignedAt,timestamp);
  Object.assign(old,{status:"cancelled",cancelled_at:timestamp,cancel_refund:0});
  cancelled.succeed({refund:0,cancelledAt:timestamp});
  await expect(page.locator(".chat-expired")).toContainText("不退算力");
  await expect(page.locator(".credit-pill")).toContainText("120");
  await expect(button("发送问题")).toBeEnabled();
  await expect(draft).toHaveValue("准备好的下一条");

  // A notification may point to an answer outside the initial page of the feed.
  state.notifications=[{ id:"answer-notice",kind:"answer",title:"你的问题有回答了",body:"打开看看",read_at:null,
    data:{questionId:"earlier"},created_at:timestamp }];
  await page.reload();
  await page.locator(".notice-button").click();
  await button("查看回答").click();
  const room=await next("answer_room");
  assert.equal(room.payload.questionId,"earlier");
  room.succeed({questions:sampleHistory(),more:false});
  const read=await next("notif_read");
  assert.equal(read.payload.id,"answer-notice");
  await expect(page.locator(".chat-turn-group").filter({hasText:"休息的时候"})).toContainText("收到你的问题啦");
  state.notifications[0].read_at=timestamp;
  read.succeed();
  const latest={...question,id:"recent",room_id:"new-room",text:"很久以前的问题有了新的回答，标题很长也不能挤压旁边的小圆点",
    created_at:"2025-01-01T00:00:00Z",answered_at:new Date(Date.now()+5000).toISOString()};
  state.questions.unshift(latest);
  state.notifications.unshift({id:"latest",kind:"answer",title:"新回答",body:"打开看看",read_at:null,
    data:{questionId:latest.id,roomId:latest.room_id},created_at:timestamp});
  await page.reload();
  const newest=page.locator(".sidebar-room").filter({hasText:"很久以前的问题"});
  const dot=newest.getByRole("img",{name:"有新回复"});
  await expect(dot).toBeVisible();
  await expect(dot).toHaveCSS("background-color","rgb(255, 150, 62)");
  await expect(newest).not.toContainText("新回复");
  await newest.click();
  const seen=await next("notif_read");
  assert.equal(seen.payload.id,"latest");
  state.notifications[0].read_at=timestamp;
  seen.succeed();
  await expect(dot).toHaveCount(0);
  await expect(page.locator(".user-bubble")).toContainText("很久以前的问题");
  console.log("PASS assigned non-refundable confirmation, notification jump to an older offline response");
}

async function workerMedia() {
  const {page, button, next} = await setup(1280,true);
  const thread = page.locator(".task-thread");
  await expect(thread).toBeVisible();
  await side(thread.locator("blockquote"), thread,false);
  await side(thread.locator('.task-thread-answer[data-mine="true"] p'),thread,true);
  await checkReplyBubble(thread.locator('.task-thread-answer[data-mine="false"] p'),
    thread.locator('.task-thread-answer[data-mine="true"] p'),thread.locator('blockquote'));
  await expect(page.locator(".task-mode")).toContainText("对方想收到语音回复");
  await imageFile(page,button,page.locator(".task-window"));
  await button("发送回答").click();
  const sent=await next("answer");
  assert.match(sent.payload.imageDataUrl,/^data:image\/jpeg/);
  sent.fail();
  await expect(page.locator(".attachment-preview img")).toBeVisible();
  await button("移除附件").click();
  await page.locator(".task-window").getByRole("button",{name:"录制语音"}).click();
  await button("开始录音").click();
  await expect(button("停止录音")).toBeVisible();
  await page.waitForTimeout(1100);
  await button("停止录音").click();
  await button("添加语音").click();
  await pasteImage(page.locator(".worker-answer-input"));
  await expect(page.locator(".attachment-preview audio")).toBeVisible();
  await button("发送回答").click();
  const voice=await next("answer");
  assert.match(voice.payload.audioDataUrl,/^data:audio\/mpeg;base64,/);
  voice.succeed({gained:1});
  console.log("PASS worker dialogue sides, media choice, compressed image and fake microphone MP3");
}

async function shiftTimeouts() {
  const {page, state, button, next} = await setup(1280);
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event("online")));
  const desk = page.locator(".worker-presence");
  const task = page.locator(".task-window");
  const assigned = id => ({ ...question, id, text: "随机题 " + id, status: "assigned", answer: null,
    assigned_at: new Date().toISOString(), deadline: new Date(Date.now() + 2500).toISOString() });
  await button("我来答").click();
  state.worker.online=true;
  state.worker.current_question=assigned("A");
  await refresh();
  await expect(task).toContainText("随机题 A");
  await expect(task.locator(".task-timeout-note")).toHaveCount(0);
  state.worker.timeout_streak=1;
  state.worker.current_question=null;
  await expect(desk).toContainText("刚才错过一题", {timeout:9000});
  await expect(button("下班休息")).toBeVisible();
  await page.reload({waitUntil:"domcontentloaded",timeout:30000});
  await expect(desk).toContainText("刚才错过一题");
  state.worker.current_question=assigned("B");
  await refresh();
  await expect(task).toContainText("随机题 B");
  await expect(task.locator(".task-timeout-note")).toContainText("这题再超时就会自动下班");
  await button("收起回答窗口").click();
  await expect(desk.getByRole("button", {name:"继续回答"})).toBeVisible();
  Object.assign(state.worker,{online:false,timeout_streak:2,current_question:null});
  state.online.workers--;
  await expect(desk).toContainText("已自动下班", {timeout:9000});
  await expect(task).toHaveCount(0);
  await expect(page.locator(".worker-status-pill")).toHaveCount(0);
  await expect(page.locator(".live-count.workers dd")).toContainText("1");
  await expect(page.getByText("连续两题超时，已帮你自动下班。",{exact:true})).toHaveCount(1);
  await refresh();
  await expect(button("开始上班！")).toBeVisible();
  await button("开始上班！").click();
  const start=await next("toggle_worker");
  assert(start.payload.online);
  await expect(desk).not.toContainText("已自动下班");
  start.fail();
  await expect(desk).toContainText("已自动下班");
  await button("开始上班！").click();
  const restart=await next("toggle_worker");
  Object.assign(state.worker,{online:true,timeout_streak:0});
  state.online.workers++;
  restart.succeed({online:true});
  await expect(button("下班休息")).toBeVisible();
  await expect(desk).not.toContainText("错过一题");
  await expect(desk).not.toContainText("已自动下班");
  console.log("PASS first timeout warning across reload, second timeout while minimized, automatic shift end and manual restart");
}

async function backgroundAlerts() {
  const queue = new Map();
  const { page, button, next, state } = await setup(1280, false, queue);
  const original = await page.title();
  await page.evaluate(() => {
    window.testChimes = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function(...args) {
      window.testChimes++;
      return start.apply(this, args);
    };
  });
  const hide = hidden => page.evaluate(value => {
    if (value) Object.defineProperty(document, "hidden", { configurable: true, value: true });
    else delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await button("我来答").click();
  const guide = page.locator(".worker-guide");
  await expect(guide).toHaveAttribute("open", "");
  await guide.locator("summary").click();
  await expect(guide).not.toHaveAttribute("open", "");
  await button("开始上班！").click();
  const shift = await next("toggle_worker");
  state.worker.online = true;
  shift.succeed({ online: true });
  const queueTopic = "realtime:carbon-small-model:refresh:queue";
  const deviceTopic = "realtime:carbon-small-model:refresh:device:local-user";
  await expect.poll(() => queue.has(queueTopic)).toBe(true);
  await expect.poll(() => queue.has(deviceTopic)).toBe(true);
  await page.waitForTimeout(500);
  await hide(true);
  await page.waitForTimeout(120);
  function assign(id, lifetime) {
    state.worker.current_question = { ...question, id, answer: null, status: "assigned", assigned_at: new Date().toISOString(),
      deadline: new Date(Date.now()+lifetime).toISOString() };
  }
  assign("backgroundOne",45000);
  queue.get(queueTopic)();
  await expect(page).toHaveTitle(/来题啦/);
  await expect.poll(() => page.evaluate(() => window.testChimes)).toBe(1);
  queue.get(deviceTopic)();
  await expect(page).toHaveTitle(original);
  await expect(page).toHaveTitle(/来题啦/);
  await hide(false);
  await expect(page).toHaveTitle(original);
  await expect(page.locator(".task-window")).toBeVisible();
  assert.equal(await page.evaluate(() => window.testChimes),1,"do not ring twice");
  state.worker.current_question = null;
  queue.get(deviceTopic)();
  await expect(page.locator(".task-window")).toHaveCount(0);
  await expect.poll(() => queue.has(queueTopic)).toBe(true);
  await page.evaluate(() => localStorage.setItem("carbon-sound","off"));
  await hide(true);
  assign("backgroundTwo",2400);
  queue.get(queueTopic)();
  await expect(page).toHaveTitle(/来题啦/);
  assert.equal(await page.evaluate(() => window.testChimes),1,"sound disabled");
  state.worker.current_question = null;
  await expect(page.locator(".task-window")).toHaveCount(0);
  await expect(page).toHaveTitle(original);
  await hide(false);
  console.log("PASS open-by-default worker guide, background queue event, one chime, animated title, mute and expiry");
}

try {
  const checks = await Promise.allSettled([launchScreen(), connectedUnderline(), sidebarSelection(), roleSwitchMotion(), chat(), desk(), modelTitles(), worker(), pastedDraft(), projects(), favoriteFlow(), commissionFlow(), historyAndFeedback(), freeMessages(), workerMedia(), backgroundAlerts(), shiftTimeouts(), cancelAssignedAndReadReply()]);
  for (const check of checks) if (check.status === "rejected") errors.push(check.reason);
  if (errors.length) throw new AggregateError(errors, "Interaction checks failed");
} finally {
  for (const page of pages) await page.close();
  await browser.close();
}
