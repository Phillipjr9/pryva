// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import D3MotionPage from "@/app/(site)/d3motion/page";

afterEach(cleanup);

beforeEach(() => {
  // Mock canvas getContext
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn().mockReturnValue({ width: 50 }),
    resetTransform: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  } as unknown as CanvasRenderingContext2D);

  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,mock");
});

describe("D3motion Showcase Page", () => {
  it("renders the D3motion showcase header and canvas", () => {
    render(<D3MotionPage />);

    expect(screen.getByText(/D3motion Updated Engine/i)).toBeTruthy();
    expect(screen.getByText(/Interactive Interface & Motion Grid/i)).toBeTruthy();

    const canvas = document.querySelector("canvas#scene");
    expect(canvas).toBeTruthy();
  });

  it("exposes window.d3Motion with renderAt contract", () => {
    render(<D3MotionPage />);

    expect(window.d3Motion).toBeDefined();
    expect(window.d3Motion?.width).toBe(1440);
    expect(window.d3Motion?.height).toBe(1080);
    expect(window.d3Motion?.fps).toBe(60);
    expect(window.d3Motion?.duration).toBe(30);
    expect(typeof window.d3Motion?.renderAt).toBe("function");

    const result = window.d3Motion?.renderAt(5.0);
    expect(result).toBeTruthy();
  });

  it("allows switching view modes between Grid and Standalone widgets", () => {
    render(<D3MotionPage />);

    const esimBtn = screen.getByRole("button", { name: /2. eSIM Matrix/i });
    fireEvent.click(esimBtn);

    const gridBtn = screen.getByRole("button", { name: /3×2 Motion Grid/i });
    fireEvent.click(gridBtn);
  });

  it("allows toggling background modes (Checker, Light, Dark)", () => {
    render(<D3MotionPage />);

    const darkBtn = screen.getByRole("button", { name: /^Dark$/i });
    fireEvent.click(darkBtn);

    const lightBtn = screen.getByRole("button", { name: /^Light$/i });
    fireEvent.click(lightBtn);

    const checkerBtn = screen.getByRole("button", { name: /^Checker$/i });
    fireEvent.click(checkerBtn);
  });
});
