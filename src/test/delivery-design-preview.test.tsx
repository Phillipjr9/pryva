// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { DeliveryDesignPreview } from "@/app/delivery-design-preview/preview";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

describe("service delivery design", () => {
  it("shows sample-only data and switches between service-specific delivery details", () => {
    render(<DeliveryDesignPreview />);
    expect(screen.getByText(/examples, not real orders or credentials/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy number" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));
    expect(screen.getByText("Your account details")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /reveal password/i }));
    expect(screen.getByText(/sample-password/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /copy full string/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "eSIM" }));
    expect(screen.getByText("eSIM activation details")).toBeTruthy();
    expect(screen.getByText("LPA:1$example.test$SAMPLE-CODE")).toBeTruthy();
    expect(screen.queryByText(/delivery details are not available/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Proxies" }));
    expect(screen.getByRole("link", { name: "Open proxy slots" }).getAttribute("href")).toBe("/dashboard/proxies");
    fireEvent.click(screen.getByRole("button", { name: "Promotions" }));
    expect(screen.getByText(/Delivery is under way/)).toBeTruthy();
  });

  it("places service-specific content in the same delivery card, before order information on both layouts", () => {
    const page = readFileSync("src/app/dashboard/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('className="min-w-0 scroll-mt-24 space-y-4 lg:col-span-2"');
    expect(page.indexOf('id="delivery"')).toBeLessThan(page.indexOf('Order Information'));
    const delivery = page.slice(page.indexOf("<OrderActions"), page.indexOf("</OrderActions>"));
    expect(delivery).toContain("<EsimProfile");
    expect(delivery).toContain("<CredentialList");
    expect(delivery).toContain("progress={progress}");
    expect(page).toContain("await connection()");
    expect(page).toContain("eq(orders.userId, user.id)");
  });

  it("limits the sample route to local development", () => {
    const page = readFileSync("src/app/delivery-design-preview/page.tsx", "utf8");
    expect(page).toContain('process.env.NODE_ENV !== "development"');
    expect(page).toContain("process.env.VERCEL_ENV");
    expect(page).toContain("notFound()");
  });
});
