import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "用户协议与隐私政策",
  description:
    "碳基小模型用户协议与隐私政策：了解真人扮演的碳基模型、匿名设备、内容规范、举报申诉与数据处理方式。",
};

const sections = [
  {
    id: "service",
    title: "一、先说明白：这不是大模型",
    content: [
      "碳基小模型提供的是一个由真实人类互相代答的陪伴与娱乐服务。“模型”“推理”“算力”“训练有素”等说法均为产品化表达，不代表回答由人工智能模型自动生成。",
      "提问者发来的文字、图片、绘画或语音消息请求，会由其他真实用户以“碳基小模型”的身份接单回应。请勿把站内回答当成医疗、法律、金融等专业意见，也不要把它当作真实人工智能系统的输出进行误导性传播。",
      "我们不承诺任何一位碳基模型随时在线，也不保证回答的速度、准确性、完整性或持续可获得性。",
    ],
  },
  {
    id: "age",
    title: "二、年龄与使用资格",
    content: [
      "本服务的最低使用年龄为 13 周岁。未满 18 周岁的用户不得使用图片与语音消息模式，也不得接取对应类型的值班任务；不得请求、制作、接收或传播色情、性暗示、暴力血腥及其他不适宜未成年人的内容。",
      "若你未满 18 周岁，应在监护人知情和同意下使用基础文字服务。我们发现账号可能由未达最低年龄者使用，或存在未成年人接触成人功能的风险时，可暂停或限制相关功能。",
      "图片与语音消息是成人功能。点击确认“已满 18 周岁”即表示你作出的年龄承诺真实有效。",
    ],
  },
  {
    id: "conduct",
    title: "三、碳基模型行为规范",
    content: [
      "禁止泄露自己或他人的真实姓名、详细住址、学校、工作单位、联系方式、社交账号、证件号码、银行卡信息及其他可定位个人的信息。禁止交换联系方式、诱导线下见面或索取他人私人影像。",
      "禁止骚扰、辱骂、歧视、威胁、跟踪、人肉搜索、冒充身份，以及传播色情、暴力、仇恨、赌博、诈骗、恶意软件或其他违法有害内容。不得索取或指导实施危险、违法或伤害自身与他人的行为。",
      "值班模型不得直接复制真实 AI 系统的回答冒充自主输出，不得批量重复同一模板，不得上传他人作品或照片冒充原创，不得以刷单、串通点赞、恶意举报等方式操纵榜单、超级赞与算力。",
      "收到涉及人身安全、医疗危机、自杀自伤或紧急危险的信息时，请优先联系当地急救、公安或正规心理援助渠道。平台不提供 24 小时紧急救援，也不能替代专业机构。",
    ],
  },
  {
    id: "tokens",
    title: "四、算力、超级赞与碳基资历",
    content: [
      "“算力”是站内劳动与消费记录单位，只能通过回答被采纳、获赞、收到超级赞、值班等站内行为获得，也可由系统按活动规则发放。算力不可充值购买、提现、兑换现金或转让给他人。",
      "超级赞、变声效果、创建长期项目、新开项目对话、改名、解锁文字资历称号及增加项目多模态额度会按界面标价扣除算力。具体价格以操作前页面提示及实际结算记录为准。",
      "因系统错误、异常刷取、恶意退款、攻击或违反本协议产生的算力，我们有权核查、冻结、扣除、回滚或撤销；涉嫌违法时可能保存必要证据并依法向有权机关提供。",
    ],
  },
  {
    id: "projects",
    title: "五、长期项目与公开分享",
    content: [
      "长期项目允许提问者与同一位碳基模型持续交流，双方离线时请求可以暂存。任意一方都可以停止响应、屏蔽或删除项目。你应只发送愿意交给该项目对象处理的信息。",
      "公开分享页只展示你主动选择分享的文字问答、品牌信息与生成的分享卡片。原始语音、图片与绘画文件不会仅因生成公开分享页而自动公开。",
      "公开分享链接可能被搜索引擎、聊天工具或他人转发。分享前请自行确认内容不包含个人隐私、敏感信息或未获授权的作品。",
    ],
  },
  {
    id: "report",
    title: "六、举报、屏蔽、申诉与内容处理",
    content: [
      "你可以对问题、回答或项目消息进行举报，并可同时选择停止响应或禁用相关对象。被举报内容、双方匿名标识、相关时间、用户提交的原因和站内处理记录会被保存，用于安全审核、申诉与风险控制。",
      "我们可依据法律法规、本协议和社区安全需要，删除内容、限制模式、降低分发、暂停值班资格、撤销收益、封禁匿名身份或向主管机关报告。紧急或严重违法情形可能无需事先通知。",
      "对举报处理有异议时，可在通知中提交最多 200 字的申诉。平台会结合上下文、历史行为和证据进行复核，但申诉不保证一定通过。恶意举报、反复规避处罚同样可能受到限制。",
    ],
  },
  {
    id: "data",
    title: "七、我们处理哪些信息",
    content: [
      "为了在无需手机号或邮箱的情况下保存匿名身份，我们使用随机生成的设备标识，并写入 HttpOnly 会话 Cookie。修改名称、年龄确认、模式偏好、算力、屏蔽词、通知、举报与申诉记录时，会保存相应的匿名设备资料。",
      "当你提问或回答时，我们会保存问题与回答文字、模式、算力流水、状态与时间；使用图片、绘画、语音消息或项目多模态请求时，相关媒体会存入对象存储并生成可访问地址。",
      "项目会保存线程、消息、评分、超级赞与状态；公开分享会保存分享编号、文字内容、分享卡片与创建时间。页面打开的访问者和服务器接入日志可能包含 IP 地址、浏览器类型、请求时间、错误信息等必要技术日志。",
      "为提供功能，我们会使用设备级本地存储保存提示音、震动偏好等非敏感设置；若未来引入本地缓存或分析，会在相应功能中说明或征得必要同意。",
    ],
  },
  {
    id: "purpose",
    title: "八、处理目的、保存与共享",
    content: [
      "我们仅为提供问答、排队匹配、项目协作、算力结算、通知、防护滥用、内容安全、故障排查和依法合规而处理信息。不得将个人信息用于未告知的违法用途。",
      "信息会保存在我们使用的云服务与数据库基础设施中，可能涉及中国境外服务器或服务商，例如托管平台 Vercel、数据库与存储服务 Supabase，以及必要的 CDN、邮件或安全服务。不同司法辖区的数据保护规则可能不同，我们会采取访问控制、传输加密、最小权限与定期清理等合理措施。",
      "除你主动分享、履行服务所必需的受托处理、依法配合有权机关、保护人身安全或维护平台合法权益外，我们不会向无关第三方出售个人信息。发生合并、分立或资产转让时，我们会要求承继方继续遵守相应保护义务。",
      "我们按实现服务目的所需期限保留数据，并会在不必要后删除或匿名化。你可以使用“清空全部个人数据”删除当前匿名身份的大部分内容；为防范欺诈、处理举报或履行法定义务所必需的风险记录，可能在法律允许范围内继续保留。",
    ],
  },
  {
    id: "rights",
    title: "九、你的选择与权利",
    content: [
      "你可以在设置中更正名称和偏好、撤回跨语言连接或项目委托开关、解除屏蔽、删除静音词、申请通知已读或使用“清空全部个人数据”。撤回同意不影响撤回前基于同意已经进行的处理，也不影响依法必须保留的信息。",
      "你可以通过产品内举报和申诉入口提出问题；如需申请查询、更正、删除或注销匿名身份，但因本服务原则上不收集邮箱与手机号，我们可能无法验证某次离线请求与匿名设备的对应关系，因此会优先提供自助工具。",
      "若你希望在新设备继续使用当前匿名身份，应在清理浏览器数据前生成并妥善保管转移码。转移码相当于匿名账号密码，任何取得它的人都可以访问对应身份；因你主动泄露造成的损失需自行承担。",
    ],
  },
  {
    id: "security",
    title: "十、安全、未成年人保护与服务变更",
    content: [
      "我们采用合理的组织和安全技术措施保护数据，但互联网不存在绝对安全。请勿在问题、回答或项目中提交密码、验证码、银行资料、未公开身份信息或其他高度敏感内容。",
      "未成年人应谨慎披露身份与行程信息，避免与陌生用户线下见面、交换私密影像或接受不明链接。成人不得利用服务诱骗、诱导或接触未成年人。发现相关线索请立即举报。",
      "我们可能因维护、安全、法律要求或产品迭代而新增、调整、暂停或终止部分功能，并在合理范围内提示重大变化。若本协议发生修改，我们会更新页面日期；继续使用更新后的服务即表示接受修订版本。",
    ],
  },
  {
    id: "law",
    title: "十一、责任边界与联系我们",
    content: [
      "用户对其发布和接收的内容及与他人互动中的行为负责。对因不可抗力、网络中断、第三方云服务故障、用户设备问题或用户自行泄露信息造成的迟延、丢失或损害，我们会在法律允许范围内承担责任，不承担间接损失。",
      "因你违反法律法规、侵犯他人权益或违反本协议导致我们或第三方损失的，你应承担相应责任。任何争议应先通过申诉与协商处理，协商不成时依法提交有管辖权的人民法院解决。",
      "本产品是独立复刻与本地化实现，与任何第三方 AI 公司、原目标网站或其他品牌不存在隶属、代理、授权或合作关系。若你是权利人并认为某项内容或功能侵犯了你的合法权益，请先停止使用并通过站内举报 / 申诉入口提交准确线索，我们会核查并依法处理。",
    ],
  },
];

export default function TermsPage() {
  return (
    <>
      <style>{`
        html, body { height: auto !important; min-height: 100%; overflow: auto !important; }
        body { background: #171717 !important; color: #f4f4f4 !important; }
        .terms-page { min-height: 100vh; padding: 28px 18px 70px; font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
        .terms-shell { width: min(100%, 850px); margin: 0 auto; }
        .terms-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 34px; }
        .terms-brand { display: inline-flex; align-items: center; color: inherit; text-decoration: none; font-size: 17px; font-weight: 750; letter-spacing: -.02em; }
        .terms-back { padding: 9px 14px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; color: #c3c3c3; background: #212121; text-decoration: none; font-size: 13px; }
        .terms-back:hover { background: #2c2c2c; color: #fff; }
        .terms-hero { padding: clamp(26px, 6vw, 54px); border: 1px solid rgba(255,255,255,.08); border-radius: 30px; color: #f5f3ee; background: radial-gradient(circle at 88% 10%, rgba(255,190,69,.18), transparent 34%), #202020; margin-bottom: 18px; }
        .terms-hero span { color: rgba(255,255,255,.5); font-size: 12px; font-weight: 650; letter-spacing: .08em; }
        .terms-hero h1 { margin: 9px 0 12px; font-size: clamp(30px, 6vw, 50px); line-height: 1.12; letter-spacing: -.05em; }
        .terms-hero p { max-width: 650px; margin: 0; color: rgba(255,255,255,.65); font-size: 14px; line-height: 1.85; }
        .terms-summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; margin: 18px 0 28px; }
        .terms-summary div { padding: 14px; border: 1px solid rgba(255,255,255,.09); border-radius: 16px; background: #212121; }
        .terms-summary strong { display: block; margin-bottom: 3px; font-size: 13px; }
        .terms-summary span { color: #a8a8a8; font-size: 11px; line-height: 1.6; }
        .terms-toc { display: flex; flex-wrap: wrap; gap: 7px; margin: 0 0 28px; }
        .terms-toc a { padding: 6px 10px; border-radius: 999px; color: #b8b8b8; background: #252525; text-decoration: none; font-size: 11px; }
        .terms-toc a:hover { color: #171717; background: #f4f4f4; }
        .terms-article { padding: clamp(20px, 4vw, 38px); border: 1px solid rgba(255,255,255,.09); border-radius: 24px; background: #1e1e1e; box-shadow: 0 18px 50px rgba(0,0,0,.22); }
        .terms-section { padding: 4px 0 28px; margin-bottom: 28px; border-bottom: 1px solid rgba(255,255,255,.08); scroll-margin-top: 20px; }
        .terms-section:last-child { padding-bottom: 0; margin-bottom: 0; border-bottom: 0; }
        .terms-section h2 { margin: 0 0 12px; font-size: 20px; letter-spacing: -.025em; }
        .terms-section p { margin: 0 0 11px; color: #c8c8c8; font-size: 14px; line-height: 1.9; }
        .terms-section p:last-child { margin-bottom: 0; }
        .terms-notice { margin: 20px 0 0; padding: 13px 15px; border: 1px solid rgba(255,190,69,.16); border-radius: 14px; color: #e4bd74; background: rgba(255,190,69,.09); font-size: 12px; line-height: 1.7; }
        .terms-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 20px 4px 0; color: #8d8d8d; font-size: 11px; }
        .terms-foot a { color: inherit; }
        @media (max-width: 620px) {
          .terms-page { padding: 16px 12px 50px; }
          .terms-summary { grid-template-columns: 1fr; }
          .terms-hero { border-radius: 24px; }
          .terms-article { border-radius: 20px; }
          .terms-foot { align-items: flex-start; flex-direction: column; }
        }
      `}</style>
      <main className="terms-page">
        <div className="terms-shell">
          <header className="terms-top">
            <Link className="terms-brand" href="/">
              碳基小模型
            </Link>
            <Link className="terms-back" href="/">
              ← 返回首页
            </Link>
          </header>

          <section className="terms-hero">
            <span>LEGAL &amp; PRIVACY · 中文版</span>
            <h1>用户协议与隐私政策</h1>
            <p>
              这里不是“假装有条款”的模型输出。请认真读：碳基小模型的回答来自真实用户，你的匿名设备、内容、算力与安全边界都在下面写清楚了。
            </p>
          </section>

          <div className="terms-summary">
            <div>
              <strong>谁在回答</strong>
              <span>所有“模型输出”均由真实人类接单生成，不是自动化 AI。</span>
            </div>
            <div>
              <strong>哪些人能用</strong>
              <span>最低 13 周岁；图片、语音消息与对应值班技能仅限 18+。</span>
            </div>
            <div>
              <strong>哪些信息不能发</strong>
              <span>身份住址、联系方式、私密影像、密码验证码与违法危险内容。</span>
            </div>
          </div>

          <nav className="terms-toc" aria-label="条款章节">
            {sections.map((section) => (
              <a key={section.id} href={`#${section.id}`}>
                {section.title.replace(/^[一二三四五六七八九十]+、/, "")}
              </a>
            ))}
          </nav>

          <article className="terms-article">
            {sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="terms-section"
              >
                <h2>{section.title}</h2>
                {section.content.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.id === "law" ? (
                  <p className="terms-notice">
                    特别提示：如果你正处于现实危险、严重身体不适或自伤危机中，请立刻联系所在地急救、公安或正规心理危机干预热线，不要等待网络回复。
                  </p>
                ) : null}
              </section>
            ))}
          </article>

          <footer className="terms-foot">
            <span>最后更新：2026 年 12 月 29 日</span>
            <span>
              <Link href="/">首页</Link> · <Link href="/#settings">设置</Link>
            </span>
          </footer>
        </div>
      </main>
    </>
  );
}
