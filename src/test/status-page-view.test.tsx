import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const controls = vi.hoisted(() => ({ apply: vi.fn() }));
vi.mock("@/lib/services/sales-controls", () => ({ applySalesControls: controls.apply }));
vi.mock("@/lib/services/service-readiness", () => ({ readServiceReadiness: () => [] }));
vi.mock("@/lib/services/email-otp/disposable-inbox", () => ({ isInboxConfigured: () => false }));
vi.mock("@/lib/platform/financial-environment", () => ({ financialActionsUnavailable: () => false }));
vi.mock("@/lib/payments/paystack-policy", () => ({ paystackKeyUsable: () => false }));
import StatusPage from "@/app/(site)/status/page";

describe("status page evidence", () => {
  it("shows administrative pauses without inventing live health", async () => {
    controls.apply.mockResolvedValue([{id:"verification", label:"Verification", state:"paused", detail:"New orders are temporarily on hold."}]);
    const html = renderToStaticMarkup(await StatusPage());
    expect(html).toContain("Ordering paused");
    expect(html).toContain("New orders are temporarily on hold.");
    expect(html).toContain("Live uptime, incidents and supplier stock are not monitored here");
    expect(html).not.toContain("All systems operational");
    expect(html).not.toContain("Pryva gift cards");
  });
});
