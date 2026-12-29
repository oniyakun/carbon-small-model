import { redirect } from "next/navigation";
import { currentAdmin } from "@/lib/admin/auth";
import { Login } from "../Account";

export default async function LoginPage() {
  if (await currentAdmin()) redirect("/admin");
  return <Login />;
}
