// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Reveal } from "@/components/ui/Reveal";
import { HomeMotion } from "@/components/ui/HomeMotion";

/**
 * Measuring and then changing each scroll-reveal block in turn, plus an unused
 * custom property written to <html>, added hundreds of milliseconds of style
 * recalculation to the homepage on a slow phone.
 */
type Entry = { target: Element; isIntersecting: boolean; boundingClientRect: { top: number; bottom: number } };
const created: Array<(entries: Entry[]) => void> = [];
const observed = new Set<Element>();
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.stubGlobal("IntersectionObserver", class {
  constructor(callback: (entries: Entry[]) => void) { created.push(callback); }
  observe(node: Element) { observed.add(node); }
  unobserve(node: Element) { observed.delete(node); }
  disconnect() { observed.clear(); }
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe("homepage motion start-up cost", () => {
  it("reveals blocks through one observer without measuring any of them", () => {
    const measure = vi.spyOn(window.Element.prototype, "getBoundingClientRect");
    act(() => root.render(<>{["a", "b", "c"].map((id) => <Reveal key={id}>{id}</Reveal>)}</>));
    const [a, b, c] = [...host.querySelectorAll(".reveal")];
    expect(measure).not.toHaveBeenCalled();
    expect(created).toHaveLength(1);
    expect(observed.size).toBe(3);

    created[0]([
      { target: a, isIntersecting: true, boundingClientRect: { top: 10, bottom: 200 } },
      { target: b, isIntersecting: false, boundingClientRect: { top: 5000, bottom: 5200 } },
      { target: c, isIntersecting: false, boundingClientRect: { top: 6000, bottom: 6200 } },
    ]);
    expect(a.className).toContain("is-visible");
    expect(b.className).toContain("reveal-pending");

    created[0]([{ target: b, isIntersecting: true, boundingClientRect: { top: 700, bottom: 900 } }]);
    expect(b.className).toContain("is-visible");
    expect(b.className).not.toContain("reveal-pending");
    expect(c.className).toContain("reveal-pending");
    expect([...observed]).toEqual([c]);
  });

  it("never writes styles to the document root", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => { run(); return 1; });
    act(() => root.render(<HomeMotion />));
    window.dispatchEvent(new Event("scroll"));
    expect(document.documentElement.getAttribute("style")).toBeNull();
  });
});
