// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { catalogueItems, esimReportedCountries, ESIM_CATALOGUE_LIMIT, type EsimOffer } from "@/lib/services/esim/esim-catalog";
import { EsimCatalogue } from "@/app/dashboard/esim/EsimCatalogue";
import { classifyEsimUsage } from "@/lib/services/esim/capabilities";

/**
 * The catalogue, as a catalogue.
 *
 * The explorer answers "what can I buy for Nigeria" and never "what is there", so
 * a supplier list of hundreds of plans looked like the handful that named one
 * country. This page exists to show the whole thing, which makes two things worth
 * pinning: that it cannot leak the provider reference or our cost, and that its
 * counts are the real ones rather than a page of twenty-four dressed up as a
 * catalogue.
 */

function offer(overrides: Partial<EsimOffer> = {}): EsimOffer {
  return {
    id: "live-esim-0123456789abcdef0123",
    planId: "pln_secret_reference",
    name: "Nigeria 1GB",
    region: "Africa",
    countries: ["Nigeria"],
    dataLabel: "1GB of data",
    validityLabel: "7 days",
    coverage: "catalog-country",
    includesPhoneNumber: null,
    supportsVoice: null,
    supportsSms: null,
    costNgn: 4_500,
    priceNgn: 6_500,
    purchasable: true,
    ...overrides,
  };
}

afterEach(cleanup);

describe("eSIM usage classification", () => {
  it.each([
    [true, true, "calls-and-texts"],
    [false, false, "internet-only"],
    [true, false, "calls-only"],
    [false, true, "texts-only"],
    [null, null, "not-specified"],
    [true, null, "not-specified"],
  ] as const)("classifies voice=%s and SMS=%s as %s", (voice, sms, expected) => {
    expect(classifyEsimUsage(voice, sms)).toBe(expected);
  });
});

describe("reported eSIM countries", () => {
  it("uses explicit country coverage across the whole catalogue, including unpriced plans", () => {
    const countries = esimReportedCountries([
      offer({ countries: ["USA", "United Kingdom", "ng"] }),
      { ...offer({ countries: ["France"] }), priceNgn: null, purchasable: false },
      offer({ countries: [], coverage: "not-country-specific" }),
    ]);
    expect(countries).toEqual(expect.arrayContaining(["us", "gb", "ng", "fr"]));
    expect(countries).not.toContain("de");
  });
});

describe("catalogueItems", () => {
  it("never carries the provider reference or our cost into a page", () => {
    const [item] = catalogueItems([offer()]);
    const serialised = JSON.stringify(item);
    expect(serialised).not.toContain("pln_secret_reference");
    expect(serialised).not.toContain("4500");
    expect(item).not.toHaveProperty("planId");
    expect(item).not.toHaveProperty("costNgn");
  });

  it("keeps what a shopper needs: price, size, validity, coverage", () => {
    const [item] = catalogueItems([offer()]);
    expect(item).toMatchObject({
      name: "Nigeria 1GB",
      region: "Africa",
      dataLabel: "1GB of data",
      validityLabel: "7 days",
      priceNgn: 6_500,
      purchasable: true,
      destinations: 1,
      global: false,
    });
  });

  it("marks a plan with no named destination as global", () => {
    const [item] = catalogueItems([offer({ countries: [], coverage: "not-country-specific", region: "Worldwide" })]);
    expect(item.global).toBe(true);
    expect(item.destinations).toBe(0);
  });

  it("caps the list, and says so rather than pretending it is everything", () => {
    const many = Array.from({ length: ESIM_CATALOGUE_LIMIT + 5 }, (_, index) =>
      offer({ id: `live-esim-${String(index).padStart(20, "0")}`, name: `Plan ${index}` }),
    );
    expect(catalogueItems(many)).toHaveLength(ESIM_CATALOGUE_LIMIT);
    expect(catalogueItems(many, 3)).toHaveLength(3);
  });
});

describe("EsimCatalogue", () => {
  const items = catalogueItems([
    offer({ id: "live-esim-aaaaaaaaaaaaaaaaaaaa", name: "Nigeria 1GB", region: "Africa", priceNgn: 6_500 }),
    offer({ id: "live-esim-bbbbbbbbbbbbbbbbbbbb", name: "Ghana 2GB", region: "Africa", priceNgn: 9_000 }),
    offer({ id: "live-esim-cccccccccccccccccccc", name: "Germany 5GB", region: "Europe", priceNgn: 12_000 }),
    offer({
      id: "live-esim-dddddddddddddddddddd",
      name: "Global 10GB",
      region: "Worldwide",
      countries: [],
      coverage: "not-country-specific",
      priceNgn: 40_000,
      purchasable: false,
    }),
  ]);

  it("shows how many plans match, not how many fit on screen", () => {
    render(<EsimCatalogue items={items} truncated={false} />);
    expect(screen.getByText(/4 plans match/)).toBeTruthy();
    // Three of the four are sellable; the count above is the whole filtered set.
    expect(screen.getAllByRole("link", { name: "Buy eSIM" })).toHaveLength(3);
  });

  it("shows provider-listed number, voice and SMS capabilities on plan cards", () => {
    const [item] = catalogueItems([offer({
      includesPhoneNumber: false,
      supportsVoice: true,
      supportsSms: false,
    })]);
    render(<EsimCatalogue items={[item]} truncated={false} />);
    expect(screen.getByText("Number").parentElement?.textContent).toContain("Not included");
    expect(screen.getByText("Calls").parentElement?.textContent).toContain("Included");
    expect(screen.getByText("SMS").parentElement?.textContent).toContain("Not included");
  });

  it("filters by search across name, region and allowance", () => {
    render(<EsimCatalogue items={items} truncated={false} />);
    fireEvent.change(screen.getByPlaceholderText("Search a country, region or data allowance"), {
      target: { value: "germany" },
    });
    expect(screen.getByText(/1 plan match/)).toBeTruthy();
    expect(screen.getByText("Germany 5GB")).toBeTruthy();
    expect(screen.queryByText("Nigeria 1GB")).toBeNull();
  });

  it("finds regional plans by a named country even when the feed uses country codes", () => {
    const regional = catalogueItems([offer({ name: "West Africa pack", region: "Africa", countries: ["NG", "GH"] })]);
    render(<EsimCatalogue items={regional} truncated={false} />);
    fireEvent.change(screen.getByPlaceholderText("Search a country, region or data allowance"), { target: { value: "Nigeria" } });
    expect(screen.getByText("West Africa pack")).toBeTruthy();
  });

  it("labels and filters plans by explicit voice and SMS support", () => {
    const usageItems = catalogueItems([
      offer({ id: "live-esim-aaaaaaaaaaaaaaaaaaaa", name: "Calls and texts", supportsVoice: true, supportsSms: true }),
      offer({ id: "live-esim-bbbbbbbbbbbbbbbbbbbb", name: "Internet only", supportsVoice: false, supportsSms: false }),
      offer({ id: "live-esim-cccccccccccccccccccc", name: "Calls only", supportsVoice: true, supportsSms: false }),
      offer({ id: "live-esim-dddddddddddddddddddd", name: "Unspecified", supportsVoice: null, supportsSms: null }),
    ]);
    render(<EsimCatalogue items={usageItems} truncated={false} />);
    expect(screen.getByText("Plan type: Calls & texts")).toBeTruthy();
    expect(screen.getByText("Plan type: Internet only")).toBeTruthy();
    expect(screen.getByText("Plan type: Calls only")).toBeTruthy();
    expect(screen.getByText("Plan type: Not fully specified")).toBeTruthy();

    const filter = screen.getByLabelText("Filter by voice and SMS support") as HTMLSelectElement;
    fireEvent.change(filter, { target: { value: "internet-only" } });
    expect(screen.getByText(/1 plan match/)).toBeTruthy();
    expect(screen.getByText("Plan type: Internet only")).toBeTruthy();
    expect(screen.queryByText("Calls and texts")).toBeNull();
  });

  it("filters by region and counts each one", () => {
    render(<EsimCatalogue items={items} truncated={false} />);
    const select = screen.getByLabelText("Filter by region") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual(["all", "Africa", "Europe", "Worldwide"]);
    fireEvent.change(select, { target: { value: "Africa" } });
    expect(screen.getByText(/2 plans match/)).toBeTruthy();
  });

  it("lists a plan the margin guard refuses without a buy button, and says why", () => {
    render(<EsimCatalogue items={items} truncated={false} />);
    expect(screen.getAllByText("Not sellable at this price")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Buy eSIM" })).toHaveLength(3);
    expect(screen.getByText("Global 10GB")).toBeTruthy();
  });

  it("shows real unpriced plans without a buy link or a guessed price", () => {
    const unpriced = { ...items[0], id: "live-esim-eeeeeeeeeeeeeeeeeeee", name: "Price pending", priceNgn: null, purchasable: false };
    render(<EsimCatalogue items={[unpriced]} truncated={false} />);
    expect(screen.getByText("Price pending")).toBeTruthy();
    expect(screen.getByText("Price unavailable")).toBeTruthy();
    expect(screen.getByText("Not available to buy")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Buy eSIM" })).toBeNull();
  });

  it("does not call an unknown-coverage plan a zero-destination plan", () => {
    const unknown = { ...items[0], destinations: 0, global: false };
    render(<EsimCatalogue items={[unknown]} truncated={false} />);
    expect(screen.getByText(/Coverage not listed/)).toBeTruthy();
  });

  it("pages rather than rendering the whole supplier feed at once", () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      offer({ id: `live-esim-${String(index).padStart(20, "0")}`, name: `Plan ${index}` }),
    );
    render(<EsimCatalogue items={catalogueItems(many)} truncated={false} />);
    expect(screen.queryByText("Plan 29")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Show more/ }));
    expect(screen.getByText("Plan 29")).toBeTruthy();
  });

  it("keeps the empty state honest about what it means", () => {
    render(<EsimCatalogue items={items} truncated={false} />);
    fireEvent.change(screen.getByPlaceholderText("Search a country, region or data allowance"), {
      target: { value: "atlantis" },
    });
    expect(screen.getByText(/does not mean the destination is unsupported/)).toBeTruthy();
  });
});
