import type { SupabaseClient } from "@supabase/supabase-js";
import type { Mode } from "../config";
import { uploadSvg } from "./media";

function xmlEscape(value: string) {
  return value.replace(/[<>&'"]/g, (character) => {
    switch (character) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      default:
        return "&quot;";
    }
  });
}

function hashText(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function wrapText(value: string, max = 18) {
  const chars = Array.from(value);
  const lines: string[] = [];
  for (let index = 0; index < chars.length; index += max) {
    lines.push(chars.slice(index, index + max).join(""));
  }
  return lines.slice(0, 4);
}

function demoDrawingSvg(prompt: string, variant: number) {
  const hue = variant % 360;
  const lines = wrapText(prompt);
  const text = lines
    .map(
      (line, index) =>
        `<text x="64" y="${610 + index * 30}" fill="#0d0d0d" font-size="24" font-family="system-ui, sans-serif">${xmlEscape(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720" viewBox="0 0 720 720">
  <rect width="720" height="720" rx="36" fill="#fff7e8"/>
  <circle cx="${130 + (variant % 190)}" cy="170" r="96" fill="hsl(${hue} 88% 72%)"/>
  <path d="M70 480 C160 340 230 420 320 280 C410 140 500 420 650 250" fill="none" stroke="#111" stroke-width="18" stroke-linecap="round"/>
  <path d="M110 520 C230 430 340 540 470 430 C550 365 600 410 650 380" fill="none" stroke="hsl(${hue} 75% 48%)" stroke-width="14" stroke-linecap="round"/>
  <rect x="56" y="570" width="608" height="112" rx="22" fill="#ffffff" opacity=".86"/>
  ${text}
  <text x="604" y="74" text-anchor="end" fill="#5d5d5d" font-size="18" font-family="system-ui, sans-serif">演示碳基画手 · 阿碳</text>
</svg>`;
}

function demoPhotoSvg(prompt: string, variant: number) {
  const hue = 195 + (variant % 90);
  const lines = wrapText(prompt, 20);
  const text = lines
    .map(
      (line, index) =>
        `<text x="70" y="${648 + index * 30}" fill="#ffffff" font-size="24" font-family="system-ui, sans-serif">${xmlEscape(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768" viewBox="0 0 1024 768">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="hsl(${hue} 80% 55%)"/>
      <stop offset="1" stop-color="hsl(${hue + 50} 80% 84%)"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="768" fill="url(#sky)"/>
  <circle cx="770" cy="190" r="98" fill="#fff2b2" opacity=".9"/>
  <path d="M0 560 L230 360 L420 520 L610 300 L820 520 L1024 410 L1024 768 L0 768Z" fill="rgba(14,35,48,.55)"/>
  <path d="M0 640 C200 580 360 680 530 600 C700 520 820 620 1024 560 L1024 768 L0 768Z" fill="rgba(255,255,255,.28)"/>
  <rect x="42" y="590" width="740" height="150" rx="24" fill="rgba(0,0,0,.42)"/>
  ${text}
  <text x="982" y="62" text-anchor="end" fill="#ffffff" font-size="18" font-family="system-ui, sans-serif">演示碳基镜头 · 阿碳</text>
</svg>`;
}

export function buildDemoText(prompt: string, _mode: Mode) {
  void _mode;
  const normalized = prompt.trim();
  if (/累|难过|烦|压力|焦虑|撑不住/.test(normalized)) {
    return "先别急着把自己修好。今天能把难熬的这一段撑到现在，已经很不容易了。喝口水，慢一点也算在前进。";
  }
  if (/晚安|睡|失眠/.test(normalized)) {
    return "晚安。把今天没做完的事先放在门外，明天再处理。现在只需要把呼吸放慢一点，让大脑暂时退出群聊。";
  }
  if (/吃|饭|早餐|晚餐|外卖/.test(normalized)) {
    return "我投一碗热汤面一票：足够具体、足够治愈，还能顺便给今天加一点仪式感。别只吃零食，碳基身体也要维护。";
  }
  if (/旅行|周末|出去/.test(normalized)) {
    return "给自己留半天，不带任务清单：去一个没去过的街区，吃顿没试过的饭，再慢慢走回来。短途旅行不必远，换一条路就算。";
  }
  if (/故事|悬疑|讲个/.test(normalized)) {
    return "凌晨三点，我听见门铃响。猫先看了眼门口，又回头看我——那瞬间我才明白，它听见的不是门铃，是我手机里的语音。";
  }
  if (/猫|狗|宠物/.test(normalized)) {
    return "因为猫白天把电存着，夜里才舍得释放。它跑的不是酷，是它给自己安排的一场无观众巡演。";
  }
  if (/AI|人工智能|模型|机器人/.test(normalized)) {
    return "我像 AI 的时刻，大概是明明没听懂，却先认真点头。真正的碳基特征，是点完头以后还会悄悄问一句：刚才说到哪了？";
  }
  if (/心情|天气/.test(normalized)) {
    return "把此刻比作天气的话，大概是傍晚的薄云：不算晴朗，但也没有下雨，风一吹就会透出一点光。";
  }
  if (/你好|嗨|hello|在吗/i.test(normalized)) {
    return "在的。我是今天的演示碳基小模型阿碳，参数不多，但会认真听你说话。你想从哪件事开始？";
  }
  return `关于“${normalized.slice(0, 34)}${normalized.length > 34 ? "…" : ""}”，我认真想了一下：先把问题缩小到今晚能做完的一步，会比继续等一个完美答案更有用。你愿意的话，我可以陪你把这一步拆细。`;
}

export async function getDemoWorker(supabase: SupabaseClient) {
  const token = ["carbon", "small", "model", "demo", "worker", "v1"].join("-");
  const existing = await supabase
    .from("devices")
    .select("id")
    .eq("auth_token", token)
    .maybeSingle();
  if (existing.data?.id) return existing.data.id as string;

  const inserted = await supabase
    .from("devices")
    .insert({
      auth_token: token,
      display_name: "演示值班员·阿碳",
      credits: 0,
      revealed: true,
      model_level: 2,
      model_color: 2,
      stats_perf: 87,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) throw inserted.error ?? new Error("DEMO_WORKER_FAILED");
  return inserted.data.id as string;
}

export async function buildDemoAnswer(
  supabase: SupabaseClient,
  prompt: string,
  mode: Mode,
) {
  const variant = hashText(prompt + mode);
  const text = buildDemoText(prompt, mode);
  if (mode === "draw") {
    const imageUrl = await uploadSvg(
      supabase,
      demoDrawingSvg(prompt, variant),
      "demo",
    );
    return {
      text: "画好了。线条有点抽象，但碳基画手坚持认为这叫风格。",
      imageUrl,
      audioUrl: null,
      speechText: null,
      durationSecs: null,
      drawMs: 18_000 + (variant % 25_000),
    };
  }
  if (mode === "photo") {
    const imageUrl = await uploadSvg(
      supabase,
      demoPhotoSvg(prompt, variant),
      "demo",
    );
    return {
      text: "拍到了一张演示画面。现实感有限，但确实是碳基模型亲手选的构图。",
      imageUrl,
      audioUrl: null,
      speechText: null,
      durationSecs: null,
      drawMs: null,
    };
  }
  if (mode === "voice") {
    return {
      text: "",
      imageUrl: null,
      audioUrl: null,
      speechText: text,
      durationSecs: 8,
      drawMs: null,
    };
  }
  return {
    text,
    imageUrl: null,
    audioUrl: null,
    speechText: null,
    durationSecs: null,
    drawMs: null,
  };
}
