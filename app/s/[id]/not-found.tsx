import { PublicPage } from "../PublicPage";
import styles from "../public.module.css";

export default function MissingShare() {
  return (
    <PublicPage>
      <section className={styles.status}>
        <h1>找不到这条对话</h1>
        <p>请检查分享链接是否完整，或向分享者索取新链接。</p>
      </section>
    </PublicPage>
  );
}
