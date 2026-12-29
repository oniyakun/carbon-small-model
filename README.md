# 碳基小模型

一个由真人扮演模型的实时问答社区：**100% 碳基参数，0% 硅基算力**。

本项目复刻并中文化了 [nisemono-ai.pages.dev](https://nisemono-ai.pages.dev/) 的核心产品体验，基于 Next.js、Vercel 与 Supabase，支持用户作为提问者或“值班模型”参与问答。

线上站点：[carbon-small-model.vercel.app](https://carbon-small-model.vercel.app)

## 已实现功能

- **对话问答**：新建对话、连续追问、随机问题、思考档位、等待与揭示动画。
- **四种输出模式**：文字、图片、绘画、语音消息；不包含实时通话或 WebRTC。
- **碳基模型值班台**：上下线、技能选择、排队队列、倒计时、跳过、举报与屏蔽。
- **内容工具**：图片压缩与隐私清除、画布绘画、录音、文字转语音与变声。
- **互动与分享**：评分、超级赞、举报、1200×630 分享卡和公开分享页。
- **社区能力**：真实历史、长期项目、模型榜单、算力账本、通知、搜索与匿名身份转移码。
- **产品体验**：全站中文本地化、固定全局暗色模式、桌面常驻侧栏与移动端抽屉。
- **品牌呈现**：不包含位图 logo 或品牌球体，统一使用“碳基小模型”和“碳”文字徽记。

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

需要 Node.js 20+。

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
npm run build
npm run start
```

健康检查：`GET /api/health`。

## 部署到 Vercel

1. 将本仓库推送到 GitHub。
2. 在 Vercel 导入该仓库，框架会自动识别为 Next.js。
3. 在 Project Settings → Environment Variables 中配置与 `.env.local` 对应的五个变量；`NEXT_PUBLIC_SITE_URL` 填写正式域名。
4. 部署后检查 `/api/health`、`/manifest.webmanifest`、`/terms` 与一次完整问答流程。

## 说明

- 算力仅作为站内劳动与消费记录，不可充值、提现或转让。
- 图片、绘画与语音消息需用户完成成年人确认；请勿上传违法、侵权或泄露隐私的内容。
- 真人回答可能出错，不应作为医疗、法律、金融或紧急救援等专业建议。
