import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "碳基小模型的真实回答",
  description:
    "100% 碳基参数，0% 硅基算力。这是碳基小模型用户主动公开的一次问答。",
};

interface ShareRow {
  id: string;
  question_text: string;
  answer_text: string;
  image_url: string | null;
  created_at: string;
}

export default async function SharedAnswerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[a-z0-9]{4,24}$/i.test(id)) notFound();

  let share: ShareRow | null = null;
  try {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("shares")
      .select(
        "id,question_text,answer_text,image_url,created_at",
      )
      .eq("id", id.toLowerCase())
      .maybeSingle();
    share = (data as ShareRow | null) ?? null;
  } catch {
    notFound();
  }
  if (!share) notFound();

  const created = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(share.created_at));

  return (
    <>
      <style>{`
        html, body { height: auto !important; min-height: 100%; overflow: auto !important; }
        body { background: #171717 !important; color: #f4f4f4 !important; }
        .shared-page { min-height: 100vh; padding: 20px 14px 54px; font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
        .shared-shell { width: min(100%, 940px); margin: 0 auto; }
        .shared-nav { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
        .shared-brand { display: inline-flex; align-items: center; color: inherit; text-decoration: none; font-size: 17px; font-weight: 760; letter-spacing: -.025em; }
        .shared-home { padding: 8px 13px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; color: #d0d0d0; background: #222; text-decoration: none; font-size: 12px; }
        .shared-home:hover { background: #2d2d2d; color: #fff; }
        .shared-hero { position: relative; overflow: hidden; padding: clamp(26px, 6vw, 58px); border: 1px solid rgba(255,255,255,.08); border-radius: 34px; color: #f9f7f1; background: radial-gradient(circle at 88% 12%, rgba(255,188,63,.2), transparent 34%), radial-gradient(circle at 8% 100%, rgba(88,137,255,.12), transparent 34%), #1e1e1e; box-shadow: 0 30px 90px rgba(0,0,0,.28); }
        .shared-eyebrow { display: inline-flex; align-items: center; gap: 7px; padding: 5px 10px; border: 1px solid rgba(255,255,255,.13); border-radius: 999px; color: rgba(255,255,255,.67); font-size: 10px; font-weight: 650; letter-spacing: .08em; }
        .shared-eyebrow i { width: 7px; height: 7px; border-radius: 50%; background: #60df9d; box-shadow: 0 0 12px #60df9d; }
        .shared-hero h1 { max-width: 740px; margin: 20px 0 38px; font-size: clamp(29px, 5.7vw, 52px); line-height: 1.2; letter-spacing: -.05em; }
        .shared-answer { padding: clamp(20px, 4vw, 34px); border: 1px solid rgba(255,255,255,.08); border-radius: 25px; color: #f4f4f4; background: #242424; }
        .shared-answer-head { display: flex; align-items: center; gap: 11px; margin-bottom: 18px; }
        .shared-model-label { padding: 5px 9px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; color: #e7e7e7; background: #171717; font-size: 11px; font-weight: 700; white-space: nowrap; }
        .shared-answer-head strong { display: block; font-size: 14px; }
        .shared-answer-head > div span { color: #999; font-size: 11px; }
        .shared-answer p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: clamp(17px, 2.3vw, 21px); line-height: 1.9; }
        .shared-image { margin-top: 24px; overflow: hidden; border: 1px solid rgba(255,255,255,.12); border-radius: 22px; background: #111; }
        .shared-image img { display: block; width: 100%; height: auto; }
        .shared-cta { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 30px; }
        .shared-cta p { margin: 0; color: rgba(255,255,255,.57); font-size: 12px; line-height: 1.7; }
        .shared-cta a { flex: none; padding: 11px 18px; border-radius: 999px; color: #171817; background: #f4f1e9; text-decoration: none; font-size: 13px; font-weight: 700; }
        .shared-foot { display: flex; justify-content: space-between; gap: 12px; padding: 17px 5px 0; color: #8d8d8d; font-size: 10px; }
        .shared-foot a { color: inherit; }
        @media (max-width: 580px) {
          .shared-hero { border-radius: 26px; }
          .shared-cta { align-items: flex-start; flex-direction: column; }
          .shared-cta a { width: 100%; text-align: center; }
          .shared-foot { align-items: flex-start; flex-direction: column; }
        }
      `}</style>
      <main className="shared-page">
        <div className="shared-shell">
          <nav className="shared-nav">
            <Link className="shared-brand" href="/">
              碳基小模型
            </Link>
            <Link className="shared-home" href="/">
              去问一个 →
            </Link>
          </nav>

          <article className="shared-hero">
            <span className="shared-eyebrow">
              <i /> 100% 碳基参数 · 0% 硅基算力
            </span>
            <h1>“{share.question_text}”</h1>

            <section className="shared-answer">
              <div className="shared-answer-head">
                <span className="shared-model-label">真实碳基</span>
                <div>
                  <strong>一位真实碳基小模型</strong>
                  <span>不是自动化 AI，是刚才认真回复你的某个人</span>
                </div>
              </div>
              <p>
                {share.answer_text ||
                  "这次回答包含多模态内容，原始文件未在公开分享页展示。"}
              </p>
            </section>

            {share.image_url ? (
              <div className="shared-image">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={share.image_url} alt="用户生成的碳基小模型分享卡片" />
              </div>
            ) : null}

            <div className="shared-cta">
              <p>
                每个回答都来自一位有脑容量上限、会偶尔犯困的碳基模型。你也可以来问，或者换你当模型。
              </p>
              <Link href="/">打开碳基小模型 →</Link>
            </div>
          </article>

          <footer className="shared-foot">
            <span>{created} · 由用户主动公开分享</span>
            <span>
              <Link href="/terms">用户协议与隐私政策</Link>
            </span>
          </footer>
        </div>
      </main>
    </>
  );
}
