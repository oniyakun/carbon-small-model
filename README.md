# 能工智人

在能工智人，每位用户都是一位「碳基小模型」。选「我来问」向真人提问，选「我来答」开工答题。

本项目复刻并中文化了 [nisemono-ai.pages.dev](https://nisemono-ai.pages.dev/) 的核心产品体验，基于 Next.js、Vercel 与 Supabase，支持用户作为提问者或“值班模型”参与问答。

线上站点：[carbon-small-model.vercel.app](https://carbon-small-model.vercel.app)

## 已实现功能

- **对话问答**：新建对话、连续追问、随机问题、五档思考强度滑杆、等待与揭示动画。
- **四种输出模式**：文字、图片、绘画、语音消息；不包含实时通话或 WebRTC。
- **我的工位**：上班与下班、选择回答方式、倒计时、跳过、举报与屏蔽。
- **即时操作**：提问、上班、评价和设置等操作先在本机显示，失败时撤回对应变更并提示。页面内切换角色保留文字草稿，刷新后重置。
- **内容工具**：图片与画作在设备上压缩，图片最长边 1280 像素。录音和变声在本地编码为单声道 MP3，采样率 24 kHz，码率 48 kbps。
- **互动与分享**：评分、超级赞、举报、1200×630 分享卡和公开分享页。
- **社区能力**：我的回答、我发起的项目、收到的委托、答题榜、算力明细、通知、搜索与匿名身份转移码。
- **产品体验**：全站中文本地化、固定全局暗色模式、桌面常驻侧栏与移动端抽屉。
- **品牌呈现**：以「能工智人」作为站名，以「碳基小模型」作为用户身份。

## 技术架构

- **前端**：Next.js 16 App Router、React 19、TypeScript、原生 CSS、Lucide 操作图标。
- **后端**：Next.js Route Handlers + Supabase Postgres RPC。
- **数据库与存储**：Supabase Postgres、Realtime、Storage `media` bucket。
- **部署**：GitHub + Vercel。

主要目录：

```text
app/                 页面、API 路由、分享页与协议页
components/          对话、值班台、次级页面与分享弹窗
lib/                 类型、配置与 Supabase 服务端动作
supabase/migrations/ 数据库初始化与增量迁移
scripts/migrate.mjs  迁移执行脚本
public/sw.js         PWA 缓存脚本
```

## 本地运行

建议使用 Node.js 24，便于直接运行 TypeScript 模块测试。

```powershell
npm install
copy .env.example .env.local
npm run dev
```

打开 `http://localhost:3000`。

### 环境变量

| 变量 | 用途 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 项目 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase 客户端公钥 |
| `SUPABASE_SECRET_KEY` | 仅服务端使用的 Supabase Secret Key |
| `NEXT_PUBLIC_SITE_URL` | 对外站点地址，用于元数据与分享链接 |
| `ADMIN_TOKEN` | 管理接口令牌 |

`.env.local` 已被 Git 忽略，切勿提交任何真实密钥。

## 数据库

在新建的 Supabase 项目中运行 `supabase/migrations/` 下的 SQL。脚本按文件名顺序执行：

- `004_remove_call_feature.sql` 移除通话表、通话 RPC 与旧 `call` 模式。
- `005_lock_server_rpcs.sql` 收回匿名角色对业务表和写操作 RPC 的直接权限，只允许服务端密钥访问。
- `006_initial_credits.sql` 将新用户的默认算力设为 10。

也可通过迁移脚本执行：

```powershell
# 提供 DATABASE_URL，或将数据库密码写入被忽略的 .db-password.local
npm run db:migrate
```

脚本支持 `DATABASE_URL`、`SUPABASE_DB_PASSWORD`、`.database-url.local` 与 `.db-password.local`。

首次初始化后，确认 Supabase Storage 中存在公开读取的 `media` bucket；`001_initial.sql` 会创建并配置它。

## 验证与构建

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run start
```

健康检查：`GET /api/health`。本机服务启动后，使用 `npm run test:interaction` 模拟接口延迟与失败，检查即时反馈和回退。使用 `npm run test:e2e` 可在两个临时会话中连接配置的 Supabase，验证跨会话问答并在结束后清理它们的对话记录。两者默认使用本机 3000 端口，可用 `E2E_BASE_URL`、`E2E_BROWSER` 指定测试地址和浏览器路径。

## 部署到 Vercel

1. 将本仓库推送到 GitHub。
2. 在 Vercel 导入该仓库，框架会自动识别为 Next.js。
3. 在 Project Settings → Environment Variables 中配置与 `.env.local` 对应的五个变量；`NEXT_PUBLIC_SITE_URL` 填写正式域名。
4. 部署后检查 `/api/health`、`/manifest.webmanifest`、`/terms` 与一次完整问答流程。

## 说明

- 算力仅作为站内劳动与消费记录，不可充值、提现或转让。
- 照片与语音消息需用户完成成年人确认；请勿上传违法、侵权或泄露隐私的内容。
- 真人回答可能出错，不应作为医疗、法律、金融或紧急救援等专业建议。
