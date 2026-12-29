import type { ReactNode } from "react";
import Link from "next/link";
import { PRODUCT_NAME, PRODUCT_TAGLINE } from "@/lib/config";
import { ArrowLeft, SquarePen } from "lucide-react";
import styles from "./public.module.css";

export function PublicPage({
  children,
  terms = false,
}: {
  children: ReactNode;
  terms?: boolean;
}) {
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <div className={styles.line}>
          <Link className={styles.brand} href="/">{PRODUCT_NAME}</Link>
          {terms ? (
            <Link className={styles.back} href="/">
              <ArrowLeft size={16} aria-hidden="true" /> 返回首页
            </Link>
          ) : (
            <Link className="pill-btn small" href="/">
              <SquarePen size={16} aria-hidden="true" /> 新对话
            </Link>
          )}
        </div>
      </header>
      <main className={styles.main} id="top">{children}</main>
      <footer className={styles.footer}>
        <div className={styles.line}>
          {terms ? (
            <>
              <Link href="/#settings">设置</Link>
              <a href="#top">回到顶部</a>
            </>
          ) : (
            <>
              <span>{PRODUCT_TAGLINE}</span>
              <Link href="/terms">用户协议与隐私政策</Link>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
