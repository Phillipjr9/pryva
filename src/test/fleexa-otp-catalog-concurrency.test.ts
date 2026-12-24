import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/lib/platform/database-config", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/platform/database-config")>(), persistentDatabaseConfigured: () => false }));
vi.mock("@/lib/platform/rate-limit", () => ({ createRateLimiter: () => async () => ({ allowed: true }) }));
import { clearOtpCatalogueCache, readOtpOffersForSupplier } from "@/lib/services/numbers/otp-suppliers";

afterEach(() => { clearOtpCatalogueCache(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("does not let checkout share an in-flight browsing directory or app quote", async () => {
  vi.stubEnv("FLEEXA_API_KEY", "test-key");
  let release!: (value: Response) => void;
  const slowDirectory = new Promise<Response>(resolve => { release = resolve; });
  let directories = 0;
  const fetcher = vi.fn((url: string) => {
    if (url.endsWith("/sms6/countries")) return ++directories === 1 ? slowDirectory : Promise.resolve(Response.json({ data: { "1": { id: "1", code: "ng" } } }));
    return Promise.resolve(Response.json({ data: [{ id: "wa", name: "WhatsApp", available: 3, price_ngn: 300 }] }));
  });
  vi.stubGlobal("fetch", fetcher);
  const browse = readOtpOffersForSupplier("fleexa", "ng", "Nigeria");
  await vi.waitFor(() => expect(directories).toBe(1));
  const checkout = await readOtpOffersForSupplier("fleexa", "ng", "Nigeria", undefined, "checkout");
  expect(directories).toBe(2);
  expect(checkout).toMatchObject({ errorCode: null, offers: [{ costNgn: 300, ref: "sms6:1:wa" }] });
  release(Response.json({ data: { "1": { id: "1", code: "ng" } } }));
  expect((await browse).errorCode).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/sms6/apps")).length).toBe(2);
});
