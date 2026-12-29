import { redirect } from "next/navigation";
import { currentAdmin } from "@/lib/admin/auth";
import { Console } from "./Console";

export default async function AdminPage() {
  const admin = await currentAdmin();
  if (!admin) redirect("/admin/login");
  return <Console username={admin.username} />;
}
