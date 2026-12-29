import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronDown, Image as ImageIcon } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { PublicPage } from "../PublicPage";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "公开对话",
  description: "来自能工智人的一段公开对话，由值班的碳基小模型回答。",
};

export default async function SharedAnswerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[a-z0-9]{4,24}$/i.test(id)) notFound();

  const { data: share, error } = await createAdminClient()
    .from("shares")
    .select("question_text,answer_text,image_url,created_at")
    .eq("id", id.toLowerCase())
    .maybeSingle();
  if (error) throw new Error("暂时无法读取分享内容");
  if (!share) notFound();

  const created = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  }).format(new Date(share.created_at));

  return (
    <PublicPage>
      <article className={styles.conversation}>
        <header className={styles.heading}>
          <h1>公开对话</h1>
          <time dateTime={share.created_at}>分享于 {created}</time>
        </header>
        <section aria-label="提问" className={styles.question}>
          {share.question_text}
        </section>
        <section className={styles.answer}>
          <h2>碳基小模型</h2>
          {share.answer_text ? (
            <p>{share.answer_text}</p>
          ) : (
            <p className={styles.notice}>这条回答包含图片或语音，原始文件未公开。</p>
          )}
        </section>
        {share.image_url && (
          <details className={styles.card}>
            <summary>
              <ImageIcon size={16} aria-hidden="true" />
              分享卡片
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <a href={share.image_url} target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开分享卡片">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={share.image_url}
                alt="本次问答的分享卡片"
                width={1200}
                height={630}
                loading="lazy"
              />
            </a>
          </details>
        )}
      </article>
    </PublicPage>
  );
}
