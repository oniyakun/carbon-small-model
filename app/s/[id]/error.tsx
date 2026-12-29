"use client";

import { PublicPage } from "../PublicPage";
import styles from "../public.module.css";

export default function ShareError({ retry }: { retry: () => void }) {
  return (
    <PublicPage>
      <section className={styles.status} role="alert">
        <h1>暂时无法读取分享内容</h1>
        <p>请稍后重试。</p>
        <button type="button" className="ghost-btn small" onClick={retry}>重新加载</button>
      </section>
    </PublicPage>
  );
}
