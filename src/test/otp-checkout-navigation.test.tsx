// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PlanPurchase } from "@/components/purchase/PlanPurchase";
import { findPlan } from "@/lib/services/catalog";
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/purchase/CheckoutReview", () => ({ WalletSummary: () => null }));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
it.each(["active", "review"])("opens the exact %s order without refreshing the offer", async status => {
  const send = vi.fn(async (_url: string) => Response.json({ok:true,order:{id:"specific-order",reference:"PRY-1",productName:"SMS",status}}, {status:status === "review" ? 202 : 200}));
  vi.stubGlobal("fetch",send);
  render(<PlanPurchase textOnly signedIn userId="buyer" walletBalance={5000} nextPath="/dashboard/services" otpOfferId="offer" groups={[{label:"SMS",plans:[findPlan("vn-ng")!]}]} />);
  const pay = screen.getByText("Pay from wallet");
  fireEvent.click(pay); fireEvent.click(pay);
  const path = `/dashboard/orders/specific-order${status === "active" ? "#delivery" : ""}`;
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(path));
  expect(router.refresh).not.toHaveBeenCalled();
  expect(send.mock.calls.filter(([url]) => url === "/api/orders")).toHaveLength(1);
  expect(screen.getByRole("link", {name:status === "active" ? "Open number & code" : "View order status"}).getAttribute("href")).toBe(path);
  expect(localStorage.length).toBe(status === "active" ? 0 : 1);
});
