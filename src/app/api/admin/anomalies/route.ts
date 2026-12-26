import { NextRequest, NextResponse } from "next/server";

import { listPayoutAnomalies } from "@/lib/admin/payout-anomalies";
import { authorizeAdminApi } from "@/lib/identity/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const access = await authorizeAdminApi(request);
  if (access.response) return access.response;

  try {
    const anomalies = await listPayoutAnomalies(50);
    return NextResponse.json({ ok: true, anomalies }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load payout anomalies";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
