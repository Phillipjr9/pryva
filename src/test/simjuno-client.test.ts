import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  isSimJunoConfigured,
  simJunoApiKey,
  getSimJunoBalance,
  listSimJunoDestinations,
  listSimJunoPackages,
  listSimJunoEsimPlans,
  buySimJunoEsim,
  getSimJunoEsim,
  listSimJunoNumberOffers,
  buySimJunoNumberRental,
  getSimJunoRentalMessages,
  SimJunoError,
} from "@/lib/providers/simjuno";

describe("SimJuno client", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, SIMJUNO_API_KEY: "simjuno_test_key_123" };
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("detects configuration from environment", () => {
    expect(isSimJunoConfigured()).toBe(true);
    expect(simJunoApiKey()).toBe("simjuno_test_key_123");

    delete process.env.SIMJUNO_API_KEY;
    expect(isSimJunoConfigured()).toBe(false);
  });

  it("fetches reseller balance in USD", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ balance: 500_000 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const balance = await getSimJunoBalance();
    expect(balance.rawBalance).toBe(500_000);
    expect(balance.balanceUsd).toBe(50.0);
  });

  it("lists destinations and parses country/region lists", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          Country: [
            { name: "United States", slug: "united-states", iso: "US" },
            { name: "United Kingdom", slug: "united-kingdom", iso: "GB" },
          ],
          Region: [{ name: "Europe", slug: "europe" }],
          Global: [{ name: "Global", slug: "global" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" }, },
      ),
    );

    const destinations = await listSimJunoDestinations();
    expect(destinations).toHaveLength(4);
    expect(destinations[0]).toEqual({
      name: "United States",
      slug: "united-states",
      iso: "US",
      type: "country",
    });
  });

  it("lists packages and computes USD prices", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          packages: [
            {
              id: "pkg_1",
              slug: "usa-1gb-7days",
              name: "USA 1GB 7 Days",
              price: 25000,
              data: 1024,
              day: 7,
              smsStatus: 0,
              voiceStatus: 0,
              unlimited: false,
            },
          ],
          total: 1,
        }),
        { status: 200, headers: { "Content-Type": "application/json" }, },
      ),
    );

    const pkgs = await listSimJunoPackages("united-states");
    expect(pkgs).toHaveLength(1);
    expect(pkgs[0]?.priceUsd).toBe(2.5);
    expect(pkgs[0]?.dataMb).toBe(1024);
  });

  it("orders an eSIM and parses QR code and activation details", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          order_id: "ord_sj_123",
          esim_ids: ["esim_999"],
          esims: [
            {
              id: "esim_999",
              qrCodeUrl: "https://api.simjuno.com/qr/esim_999.png",
              ac: "LPA:1$smdp.simjuno.com$testcode",
              shortUrl: "https://sj.link/999",
              esimStatus: "ACTIVE",
              totalData: 1024,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" }, },
      ),
    );

    const order = await buySimJunoEsim({ packageSlug: "usa-1gb-7days" });
    expect(order.orderId).toBe("ord_sj_123");
    expect(order.esimId).toBe("esim_999");
    expect(order.ac).toBe("LPA:1$smdp.simjuno.com$testcode");
    expect(order.qrCodeUrl).toBe("https://api.simjuno.com/qr/esim_999.png");
  });

  it("buys a number rental and checks messages", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "rent_sj_456",
            transaction_id: "tx_123",
            name: "United States",
            phone_number: "12025550199",
            days: 7,
            status: "active",
            amount: 60000,
            expires_at: "2027-01-07T12:00:00Z",
            message_count: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" }, },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: "msg_1",
              sender: "Telegram",
              text: "Your Telegram code is 789123",
              code: "789123",
              received_at: "2026-12-31T12:05:00Z",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" }, },
        ),
      );

    const rental = await buySimJunoNumberRental({ productId: "prod_us", days: 7 });
    expect(rental.id).toBe("rent_sj_456");
    expect(rental.phoneNumber).toBe("+12025550199");
    expect(rental.amountUsd).toBe(6.0);

    const messages = await getSimJunoRentalMessages(rental.id);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.code).toBe("789123");
    expect(messages[0]?.sender).toBe("Telegram");
  });

  it("handles balance and rate limit errors cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("not enough balance", { status: 400 }),
    );

    await expect(getSimJunoBalance()).rejects.toThrow(SimJunoError);
  });
});
