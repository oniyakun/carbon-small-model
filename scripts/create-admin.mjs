import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { hashPassword } from "../lib/admin/password.ts";

const username = (process.argv[2] || "admin").toLowerCase();
if (!/^[a-z0-9_.-]{3,40}$/.test(username)) throw new Error("账号应为 3–40 位英文字母、数字或 _.-");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const folder = join(homedir(), ".chathuman");
const filename = join(folder, "admin-initial.txt");
const password = randomBytes(24).toString("base64url");
const digest = await hashPassword(password);
await mkdir(folder, { recursive: true, mode: 0o700 });
await writeFile(filename, [
  "能工智人管理后台    /admin",
  "账号  " + username,
  "初始密码  " + password,
  "",
  "登录后可在「管理员账号」中修改密码。改密后请删除本文件。",
  "",
].join("\n"), { mode: 0o600, flag: "wx" });

const { error } = await db.rpc("admin_provision", { p_username: username, p_digest: digest });
if (error) {
  if (error.message === "ADMIN_EXISTS") {
    await unlink(filename);
    throw new Error("管理员已存在，未覆盖任何账号。");
  }
  // If the network response was lost, provisioning may have succeeded.
  throw new Error("无法确认创建结果，请保留本地凭据并核对数据库。" + (error.code ?? ""));
}
console.log("管理员已创建。首次登录凭据保存在", filename);
