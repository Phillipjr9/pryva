// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
  ThemeProvider,
  useTheme,
  QuickThemeToggle,
  ThemeSegmentedPicker,
  THEME_STORAGE_KEY,
  themeScript,
} from "@/components/theme/ThemeProvider";

afterEach(cleanup);

function TestConsumer() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => setTheme("dark")}>Set Dark</button>
      <button type="button" onClick={() => setTheme("light")}>Set Light</button>
      <button type="button" onClick={() => setTheme("system")}>Set System</button>
    </div>
  );
}

describe("ThemeProvider", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.className = "";
  });

  it("provides default system theme and sets attributes", () => {
    render(
      <ThemeProvider>
        <TestConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme").textContent).toBe("system");
    expect(document.documentElement.getAttribute("data-theme")).toMatch(/light|dark/);
  });

  it("updates theme to dark and persists to localStorage and documentElement", () => {
    render(
      <ThemeProvider>
        <TestConsumer />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByText("Set Dark"));

    expect(screen.getByTestId("theme").textContent).toBe("dark");
    expect(screen.getByTestId("resolved").textContent).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("QuickThemeToggle switches theme between light and dark", () => {
    render(
      <ThemeProvider>
        <QuickThemeToggle />
      </ThemeProvider>,
    );

    const toggleBtn = screen.getByRole("button", { name: /switch to/i });
    fireEvent.click(toggleBtn);

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    fireEvent.click(toggleBtn);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("ThemeSegmentedPicker renders options and updates selection", () => {
    render(
      <ThemeProvider>
        <ThemeSegmentedPicker />
      </ThemeProvider>,
    );

    const darkRadio = screen.getByRole("radio", { name: /Dark/i });
    fireEvent.click(darkRadio);

    expect(darkRadio.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    const lightRadio = screen.getByRole("radio", { name: /Light/i });
    fireEvent.click(lightRadio);
    expect(lightRadio.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("themeScript is a valid self-invoking function without syntax errors", () => {
    expect(themeScript).toContain(THEME_STORAGE_KEY);
    expect(() => new Function(themeScript)()).not.toThrow();
  });
});
