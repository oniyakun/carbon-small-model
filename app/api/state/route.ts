import { NextResponse } from "next/server";
import { getOrCreateDevice } from "@/lib/auth";
import { buildAppState } from "@/lib/server/state";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const device = await getOrCreateDevice();
    const state = await buildAppState(device);
    return NextResponse.json(state, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "读取状态失败，请稍后再试",
      },
      { status: 500 },
    );
  }
}
