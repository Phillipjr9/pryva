import { afterEach, expect, it, vi } from "vitest";
import { digitalRetail } from "@/lib/services/foxreload/retail";

afterEach(() => vi.unstubAllEnvs());
it("limits overrides to the selected product and refuses unsafe prices", () => {
  vi.stubEnv("MIN_MARGIN_RATIO", "0.1");
  vi.stubEnv("DIGITAL_MARKUP_PERCENT_BY_ID", '{"one":20,"two":5}');
  const price = (id: string) => digitalRetail(id, BigInt(10000), BigInt(16000000));
  expect(price("one")?.amount).toBe(1920);
  expect(price("two")).toBeNull();
  expect(price("other")?.amount).toBe(2240);
});
