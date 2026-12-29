import { NextRequest, NextResponse } from "next/server";
import { getCurrentDevice, getOrCreateDevice } from "@/lib/auth";
import { ActionError, handleAction } from "@/lib/server/actions";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: unknown;
      payload?: unknown;
    };
    if (typeof body.action !== "string" || !body.action) {
      return NextResponse.json({ error: "缺少操作类型" }, { status: 400 });
    }
    const payload =
      body.payload && typeof body.payload === "object"
        ? (body.payload as Record<string, unknown>)
        : {};
    const expected = request.headers.get("x-csm-device");
    // An action from a signed-in tab must not create a fresh guest on a
    // missing cookie, or attach a purchase to a replacement identity.
    const device = expected ? await getCurrentDevice() : await getOrCreateDevice();
    if (!device || (expected && expected !== device.id)) {
      return NextResponse.json({ error: "当前身份已切换，请刷新后再操作。" }, { status: 409 });
    }
    const data = await handleAction(body.action, payload, device);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    if (error instanceof ActionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    console.error("Action failed", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "服务器开了个小差，请重试",
      },
      { status: 500 },
    );
  }
}
