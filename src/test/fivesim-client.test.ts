import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  buyFiveSimActivation,
  cancelFiveSimOrder,
  checkFiveSimOrder,
  getFiveSimProfile,
  isFiveSimConfigured,
  listFiveSimProducts,
  toFiveSimCountry,
} from "@/lib/providers/fivesim";

beforeEach(() => {
  vi.stubEnv("FIVESIM_API_KEY", "test-fivesim-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("5SIM provider configuration", () => {
  it("detects when FIVESIM_API_KEY is configured", () => {
    expect(isFiveSimConfigured()).toBe(true);

    vi.stubEnv("FIVESIM_API_KEY", "");
    expect(isFiveSimConfigured()).toBe(false);
  });

  it("normalizes ISO country codes to 5SIM country slugs", () => {
    expect(toFiveSimCountry("ng")).toBe("nigeria");
    expect(toFiveSimCountry("us")).toBe("usa");
    expect(toFiveSimCountry("gb")).toBe("england");
    expect(toFiveSimCountry("de")).toBe("germany");
    expect(toFiveSimCountry("ca")).toBe("canada");
    expect(toFiveSimCountry("gh")).toBe("ghana");
  });
});

describe("5SIM products and catalog", () => {
  it("fetches product list and computes NGN prices", async () => {
    const mockProducts = {
      whatsapp: { Category: "social", Qty: 420, Price: 35.0 },
      telegram: { Category: "social", Qty: 850, Price: 22.5 },
      google: { Category: "email", Qty: 1500, Price: 18.0 },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockProducts), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const items = await listFiveSimProducts("ng");
    expect(items.length).toBe(3);

    const whatsapp = items.find((item) => item.name === "whatsapp");
    expect(whatsapp).toBeTruthy();
    expect(whatsapp?.category).toBe("social");
    expect(whatsapp?.quantity).toBe(420);
    expect(whatsapp?.priceRub).toBe(35.0);
    expect(typeof whatsapp?.costNgn).toBe("number");
    expect(whatsapp?.costNgn).toBeGreaterThan(0);
  });
});

describe("5SIM orders and activations", () => {
  it("buys an activation number and parses order fields", async () => {
    const mockOrder = {
      id: 98765432,
      phone: "+2348012345678",
      operator: "mtn",
      product: "whatsapp",
      price: 35.0,
      status: "PENDING",
      expires: "2026-12-31T18:00:00.000000Z",
      sms: [],
      created_at: "2026-12-31T17:45:00.000000Z",
      country: "nigeria",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockOrder), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const onAccepted = vi.fn();
    const order = await buyFiveSimActivation("ng", "whatsapp", "any", { onAccepted });

    expect(order.id).toBe(98765432);
    expect(order.phone).toBe("+2348012345678");
    expect(order.status).toBe("PENDING");
    expect(onAccepted).toHaveBeenCalledWith("98765432");
  });

  it("checks an active order and extracts received SMS code", async () => {
    const mockOrder = {
      id: 98765432,
      phone: "+2348012345678",
      operator: "mtn",
      product: "whatsapp",
      price: 35.0,
      status: "RECEIVED",
      expires: "2026-12-31T18:00:00.000000Z",
      sms: [
        {
          id: 11223344,
          created_at: "2026-12-31T17:46:12.000000Z",
          sender: "WhatsApp",
          text: "Your WhatsApp code is 849-201",
          code: "849201",
        },
      ],
      created_at: "2026-12-31T17:45:00.000000Z",
      country: "nigeria",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockOrder), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const check = await checkFiveSimOrder(98765432);
    expect(check.status).toBe("RECEIVED");
    expect(check.sms.length).toBe(1);
    expect(check.sms[0].code).toBe("849201");
  });

  it("cancels an order and returns success", async () => {
    const mockCancel = {
      id: 98765432,
      status: "CANCELED",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockCancel), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const result = await cancelFiveSimOrder(98765432);
    expect(result).toBe(true);
  });

  it("fetches profile and balance", async () => {
    const mockProfile = {
      id: 12345,
      email: "buyer@example.com",
      balance: 1450.75,
      rating: 98,
      default_country: "nigeria",
      default_operator: "any",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockProfile), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const profile = await getFiveSimProfile();
    expect(profile.email).toBe("buyer@example.com");
    expect(profile.balance).toBe(1450.75);
  });
});
