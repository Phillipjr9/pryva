import { describe, it, expect } from "vitest";
import {
  D3_CONFIG,
  drawScene,
  easeOutCubic,
  easeInOutCubic,
  smoothStep,
  spring,
} from "@/lib/d3motion/engine";

describe("D3motion Engine Math & Config", () => {
  it("provides standard 1440x1080 60fps 30s timeline configuration", () => {
    expect(D3_CONFIG.width).toBe(1440);
    expect(D3_CONFIG.height).toBe(1080);
    expect(D3_CONFIG.fps).toBe(60);
    expect(D3_CONFIG.duration).toBe(30);
  });

  it("calculates smooth cubic and spring easing curves correctly", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);

    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBe(0.5);

    expect(smoothStep(0)).toBe(0);
    expect(smoothStep(1)).toBe(1);

    expect(spring(0)).toBe(0);
    expect(spring(1)).toBeCloseTo(1, 1);
  });

  it("renders deterministic canvas scenes without throwing", () => {
    // Create mock canvas 2D context
    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      arcTo: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      fillRect: () => {},
      clearRect: () => {},
      rect: () => {},
      clip: () => {},
      fillText: () => {},
      measureText: (text: string) => ({ width: text.length * 8 }),
      resetTransform: () => {},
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
    } as unknown as CanvasRenderingContext2D;

    expect(() => drawScene(mockCtx, 0, "grid")).not.toThrow();
    expect(() => drawScene(mockCtx, 2.5, "grid")).not.toThrow();
    expect(() => drawScene(mockCtx, 7.5, "grid")).not.toThrow();
    expect(() => drawScene(mockCtx, 12.5, "grid")).not.toThrow();
    expect(() => drawScene(mockCtx, 17.5, "grid")).not.toThrow();
    expect(() => drawScene(mockCtx, 22.5, "grid")).not.toThrow();
    expect(() => drawScene(mockCtx, 27.5, "grid")).not.toThrow();

    // Standalone widgets 1 through 6
    for (let i = 1; i <= 6; i++) {
      expect(() => drawScene(mockCtx, 3.0, i as 1 | 2 | 3 | 4 | 5 | 6)).not.toThrow();
    }
  });
});
