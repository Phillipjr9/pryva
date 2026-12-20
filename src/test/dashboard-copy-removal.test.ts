import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(path, "utf8");

describe("requested customer-facing copy removal", () => {
  it("removes the wallet explanations without removing test-mode protection", () => {
    const wallet = source("src/app/dashboard/wallet/page.tsx");
    const withdrawals = source("src/app/dashboard/wallet/WithdrawalDashboard.tsx");
    const topup = source("src/components/dashboard/TopUpForm.tsx");
    expect(wallet).not.toContain("How money moves");
    expect(withdrawals).not.toContain("Withdrawals are checked against the profile name");
    expect(withdrawals).not.toContain("No approval step:");
    expect(withdrawals).not.toContain("Payouts are sent to your bank immediately");
    expect(withdrawals).toContain("Test requests do not make real payouts");
    expect(topup).not.toContain("Payment credentials stay in");
    expect(topup).toContain("Your wallet is credited only after payment is confirmed");
  });
});
