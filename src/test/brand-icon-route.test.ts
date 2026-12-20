import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/brand-icons/[slug]/route";

const get = (slug: string) => GET(new Request("https://pryva.test/api/brand-icons/" + encodeURIComponent(slug)), { params: Promise.resolve({ slug }) });

describe("locally served brand marks", () => {
  it("serves the exact pinned icon with safe response headers", async () => {
    const result = await get("activision");
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toContain("image/svg+xml");
    expect(result.headers.get("content-security-policy")).toContain("sandbox");
    expect(await result.text()).toContain("<svg");
  });
  it.each(["../../secret", "__proto__", "not-an-icon", "https://example.com"])("rejects unrecognised or unsafe slug %s", async (slug) => {
    expect((await get(slug)).status).toBe(404);
  });
});
