import { NextResponse } from "next/server";
import { isFleexaConfigured, listFleexaEmailProducts } from "@/lib/providers/fleexa";
import { priceFromCost } from "@/lib/services/pricing";
import { checkMargin } from "@/lib/services/margin-guard";

export const dynamic = "force-dynamic";

function retail(costNgn: number | null): number | null {
  if (typeof costNgn !== "number" || !Number.isFinite(costNgn) || costNgn < 1) return null;
  const cost = Math.ceil(costNgn);
  const calculated = priceFromCost(cost, { service: "numbers" }).priceNgn;
  const target = Math.max(calculated, cost + 100);
  return checkMargin(target, cost).ok ? target : null;
}

export async function GET() {
  if (!isFleexaConfigured()) {
    return NextResponse.json({ ok: true, configured: false, products: [] });
  }

  try {
    const rawProducts = await listFleexaEmailProducts();
    const products = rawProducts.flatMap((p) => {
      if (!p.id) return [];
      const priceNgn = retail(p.priceNgn);
      return [
        {
          id: p.id,
          name: p.name ?? p.domain ?? "Email OTP Inbox",
          domain: p.domain,
          costNgn: p.priceNgn,
          priceNgn,
          stock: p.stock,
        },
      ];
    });

    return NextResponse.json({ ok: true, configured: true, products });
  } catch {
    return NextResponse.json({ ok: true, configured: true, products: [] });
  }
}
