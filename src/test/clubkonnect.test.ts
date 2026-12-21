import { expect, it, vi } from "vitest";
import { clubkonnectOutcome, queryClubkonnectRequest } from "@/lib/providers/clubkonnect";

it("only allows status checks for legacy mobile references", async () => {
  const fetcher = vi.fn(async () => { throw new Error("private-url"); });
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("CLUBKONNECT_USER_ID", "fixture");
  vi.stubEnv("CLUBKONNECT_API_KEY", "fixture");
  try {
    await expect(queryClubkonnectRequest("other")).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    await expect(queryClubkonnectRequest(`MOB-${"a".repeat(28)}`)).rejects.toThrow("temporarily unavailable");
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pathname: "/APIQueryV1.asp" }), expect.objectContaining({ redirect: "error" }));
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

it("requires both success code and status, including documented casing variants", () => {
  expect(clubkonnectOutcome({ statusCode: 200, status: "ORDER_COMPLETED" })).toBe("delivered");
  expect(clubkonnectOutcome({ statuscode: "200", orderstatus: "ORDER_PROCESSING" })).toBe("pending");
  expect(clubkonnectOutcome({ statuscode: "509", orderstatus: "ORDER_CANCELLED" })).toBe("cancelled");
});
