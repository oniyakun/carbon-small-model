"use client";

import styles from "./admin.module.css";

export default function AdminErrorPage({ reset }: { reset: () => void }) {
  return <main className={styles.gate}>
    <div>
      <h1>暂时无法打开管理后台</h1>
      <p>请检查网络连接，稍后重试。</p>
      <button className={styles.primary} onClick={reset}>重新连接</button>
    </div>
  </main>;
}
