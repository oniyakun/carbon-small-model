import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { HelpGuide } from "@/components/HelpGuide";
import { PRODUCT_NAME } from "@/lib/config";

export const metadata = { title: "使用帮助", description: "提问、上班答题、账号同步、邮件提醒和隐私指南。" };

export default function HelpPage() {
  return <main className="view-page">
    <Link href="/" className="ghost-btn small" style={{ marginBottom: 18 }}><ArrowLeft size={15} />返回{PRODUCT_NAME}</Link>
    <HelpGuide />
  </main>;
}
