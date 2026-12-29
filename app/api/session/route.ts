import { NextResponse } from "next/server";
import { getCurrentDevice, getOrCreateDevice } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const existing = await getCurrentDevice();
    const device = existing ?? (await getOrCreateDevice());
    return NextResponse.json({ device });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "会话创建失败" },
      { status: 500 },
    );
  }
}

export async function POST() {
  return GET();
}
