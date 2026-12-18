import { expect, it } from "vitest";
import { newRentalLink } from "@/lib/services/reorder";
it.each([["rent-uk-30", "gb"], ["rent-ng-90", "ng"], ["rent-us-30", "us"]])("opens only rental listings for %s", (slug, country) => {
  expect(newRentalLink(slug)).toBe(`/dashboard/services?category=numbers&rentals=1&country=${country}`);
});
it("does not pass unknown identifiers to the marketplace", () => {
  expect(newRentalLink("private-id")).toBe("/dashboard/services?category=numbers&rentals=1");
});
