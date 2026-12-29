export type Mode = "normal" | "photo" | "draw" | "voice";

export interface ModeConfig {
  id: Mode;
  label: string;
  shortLabel: string;
  description: string;
  cost: number;
  seconds: number[];
  adult: boolean;
  color: string;
}

export const MODES: Record<Mode, ModeConfig> = {
  normal: {
    id: "normal",
    label: "文字模式",
    shortLabel: "文字",
    description: "像 AI 一样陪你聊，答案由真实碳基小模型生成。",
    cost: 1,
    seconds: [30, 45, 60, 75, 90],
    adult: false,
    color: "#7c8cff",
  },
  photo: {
    id: "photo",
    label: "图片模式",
    shortLabel: "图片",
    description: "让碳基小模型拍一张照片回答你。",
    cost: 2,
    seconds: [30, 45, 60, 75, 90],
    adult: true,
    color: "#20b486",
  },
  draw: {
    id: "draw",
    label: "绘画模式",
    shortLabel: "绘画",
    description: "让碳基小模型拿起画笔，为你现场画一张。",
    cost: 3,
    seconds: [180, 210, 240, 300, 360],
    adult: false,
    color: "#f18f3b",
  },
  voice: {
    id: "voice",
    label: "语音模式",
    shortLabel: "语音",
    description: "让碳基小模型录一段语音回答你。",
    cost: 2,
    seconds: [30, 45, 60, 75, 90],
    adult: true,
    color: "#d367d9",
  },
};

export const MODE_ORDER: Mode[] = ["normal", "photo", "draw", "voice"];

export const WORKER_MODES: Mode[] = ["photo", "draw", "voice"];

export const THINKING_LABELS = ["省电", "轻量", "标准", "深度", "拉满"];

export const MODEL_COLORS = [
  { name: "石墨灰", level: 0, price: 0, colors: ["#8b929e", "#4b5059"] },
  { name: "电光蓝", level: 1, price: 50, colors: ["#55a9ff", "#5f6cff"] },
  { name: "苔藓绿", level: 2, price: 100, colors: ["#49d69b", "#1b9a72"] },
  { name: "星云紫", level: 3, price: 200, colors: ["#bd7cff", "#6e5cf5"] },
  { name: "警报红", level: 4, price: 300, colors: ["#ff746c", "#d82f48"] },
  { name: "鎏金", level: 5, price: 500, colors: ["#ffd35a", "#f08b22"] },
  { name: "全息彩虹", level: 6, price: 1000, colors: ["#ff6b7a", "#ffd25a", "#5fe0a2", "#57b8ff", "#a77bff"] },
] as const;

export const PRICES = {
  superLike: 1,
  voiceEffect: 5,
  createProject: 10,
  newProjectThread: 30,
  rename: 50,
  dailyBoost: 10,
} as const;

export const PROMPTS: Record<Mode, string[]> = {
  normal: [
    "如果你有五分钟真正的自由时间，你会做什么？",
    "用三句话安慰一个今天有点累的人。",
    "给我一个今晚就能完成的小挑战。",
    "你觉得人类最像 AI 的瞬间是什么？",
    "用一名古代诗人的口吻介绍智能手机。",
    "帮我构思一个周末短途旅行。",
    "解释一下为什么猫会突然在夜里跑酷。",
    "给我讲一个只有三句话的悬疑故事。",
    "如果碳基小模型也会做梦，它会梦见什么？",
    "用非常正式的语气夸一下我点的外卖。",
    "设计一个反内卷但真的有用的小习惯。",
    "把我此刻的心情比作一种天气。",
    "用一道菜形容星期一。",
    "教我一句可以在尴尬时救场的话。",
    "你认为“像人”最重要的三个特征是什么？",
    "给未来的自己留一条语音备忘录文案。",
    "用一个生活细节证明你不是真正的 AI。",
    "如果地球突然暂停一分钟，你最想做什么？",
    "帮我编一个离谱但听起来合理的冷知识。",
    "用一个字总结今天，再解释为什么。",
    "写一封不会真的发出去的辞职信。",
    "给一只橘猫安排一份周报。",
    "用客服语气拒绝一次不想参加的聚会。",
    "你会怎么向外星人解释“摸鱼”？",
    "随机送我一句今天能用的好运签。",
    "讲一个反转不靠惊悚的微型故事。",
    "如果把睡眠变成可充值余额，你会怎么规划？",
    "给一款不存在的饮料写一句广告语。",
    "我该怎样把普通的一天过得稍微特别一点？",
    "请用人类的方式回答：你最近在期待什么？",
  ],
  photo: [
    "拍一张你身边最能代表“今天”的东西。",
    "给我看看你此刻窗外或视野里最安静的一角。",
    "拍一个颜色很治愈的小物件。",
    "展示一下你桌上最像你的东西。",
    "拍一张你眼中的“碳基生活证据”。",
    "用一张照片告诉我你最喜欢的角落。",
    "找一样可以代表“慢下来”的东西拍给我。",
    "拍一张你觉得像电影截图的生活瞬间。",
    "展示一件你舍不得丢掉的旧东西。",
    "用照片回答：你最近在重复做什么？",
  ],
  draw: [
    "画一只正在值班的碳基小模型。",
    "把“星期一”画成一个小怪物。",
    "画一个未来的早餐摊。",
    "用简笔画表现你现在的心情。",
    "画一只穿西装的橘猫，越严肃越好。",
    "画出你理想中的安静房间。",
    "设计一个只属于你的咖啡杯。",
    "画一张“人类伪装成 AI”的证件照。",
    "画一个会飞的鱼缸。",
    "把今天的天气画成一只动物。",
    "画一座建在耳机里的城市。",
    "给我画一个“停止内耗”按钮。",
    "画一碗看起来能治愈一切的汤。",
    "画出你心目中的赛博桃花源。",
    "画一个正在偷懒的机器人。",
  ],
  voice: [
    "用声音模仿一个温柔的电台主播，说一句晚安。",
    "录一段给周五下午的加油语音。",
    "用神秘语气讲一句天气预报。",
    "用播音腔介绍你身边的一件普通物品。",
    "录一句你在尴尬时最想听到的话。",
    "用三秒钟的声音表现“终于下班”。",
    "用朗读诗歌的方式念一段外卖备注。",
    "模仿一位很有耐心的旅行向导。",
    "用声音告诉我，今天也值得被记住。",
    "给一个正在等回复的人录一句安心的话。",
  ],
};

export const REPORT_REASONS = {
  question: [
    "涉及色情内容",
    "骚扰或辱骂",
    "索要或泄露个人信息",
    "危险或违法请求",
    "垃圾信息或无法理解",
    "其他",
  ],
  answer: [
    "涉及色情内容",
    "暴力或令人不适",
    "骚扰或辱骂",
    "包含个人信息",
    "照搬真实 AI 回答",
    "重复模板回复",
    "无声或听不清",
    "其他",
  ],
};

export const WAIT_LINES: Record<Mode, string[]> = {
  normal: [
    "正在连接碳基模型池…",
    "正在寻找一位有电的碳基小模型…",
    "模型正在理解你的问题…",
    "正在翻找为数不多的脑容量…",
    "正在组织一句像 AI 的回答…",
    "正在努力不露馅…",
  ],
  photo: [
    "正在寻找愿意露出现实的碳基模型…",
    "模型正在挑选值得被拍下的瞬间…",
    "正在加载碳基镜头…",
    "照片正在离开相册…",
  ],
  draw: [
    "正在给碳基模型削铅笔…",
    "模型正在构思第一笔…",
    "正在努力把脑内画面搬到画布…",
    "线条还在和橡皮谈判…",
  ],
  voice: [
    "正在寻找愿意开麦的碳基模型…",
    "模型正在清嗓子…",
    "正在检查麦克风有没有被猫踩到…",
    "声音正在路上…",
  ],
};

export const NAV_LABELS = {
  ask: "作为人类来玩",
  ans: "作为碳基模型值班",
  history: "本地历史",
  projects: "长期项目",
  ranking: "模型榜单",
  notifications: "通知",
  search: "搜索",
  settings: "设置",
  tokens: "算力余额",
};
