import { Unsubscribe } from "./Unsubscribe";

export const metadata = { title: "关闭邮件提醒", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page() {
  return <main className="view-page"><Unsubscribe /></main>;
}
