import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CountrySelector } from "@/components/dashboard/CountrySelector";
import { ServiceExplorer } from "@/components/dashboard/ServiceExplorer";
import { SUPPORTED_VIRTUAL_NUMBER_COUNTRIES } from "@/lib/content/number-countries";

describe("service country choices", () => {
  it("limits phone options and quick choices to supported destinations", () => {
    const html = renderToStaticMarkup(<CountrySelector id="country" value="ng" onChange={() => {}} countryCodes={SUPPORTED_VIRTUAL_NUMBER_COUNTRIES} />);
    for (const code of SUPPORTED_VIRTUAL_NUMBER_COUNTRIES) expect(html).toContain(`value="${code}"`);
    expect(html).not.toContain('value="fr"');
    expect(html).toContain('value="de"');
  });
  it("keeps a prior unsupported selection labelled while it is reset", () => {
    const html = renderToStaticMarkup(<CountrySelector id="country" value="fr" onChange={() => {}} countryCodes={SUPPORTED_VIRTUAL_NUMBER_COUNTRIES} />);
    expect(html).toContain("France (not offered for this service)");
    expect(html).toContain('disabled=""');
  });
  it("applies the phone filter and waits for reported eSIM destinations", () => {
    const phone = renderToStaticMarkup(<ServiceExplorer initialCountry="ng" initialCategory="verification" />);
    const esim = renderToStaticMarkup(<ServiceExplorer initialCountry="ng" initialCategory="esim" topCategories={[]} />);
    expect(phone).not.toContain('value="fr"');
    expect(esim).not.toContain('value="fr"');
    expect(esim).toContain("coverage unconfirmed");
  });
});
