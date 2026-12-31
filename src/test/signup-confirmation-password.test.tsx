// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { AuthForm } from "@/components/auth/AuthForm";
import * as signupRoute from "@/app/api/auth/signup/route";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("signup password confirmation UI", () => {
  it("renders both Password and Confirm password fields on signup", () => {
    render(<AuthForm mode="signup" next="/dashboard" />);

    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);

    expect(passwordInput).toBeTruthy();
    expect(confirmInput).toBeTruthy();
    expect(confirmInput.getAttribute("id")).toBe("confirm-password");
    expect(confirmInput.getAttribute("autoComplete")).toBe("new-password");
  });

  it("does not render Confirm password on login", () => {
    render(<AuthForm mode="login" next="/dashboard" />);

    expect(screen.getByLabelText(/^password$/i)).toBeTruthy();
    expect(screen.queryByLabelText(/confirm password/i)).toBeNull();
  });

  it("blocks submission and shows error if passwords do not match", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    render(<AuthForm mode="signup" next="/dashboard" />);

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Adaeze Obi" } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: "adaeze@gmail.com" } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "SecureP@ss123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "DifferentP@ss123" } });

    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText("The two passwords do not match.")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("signup API confirmPassword validation", () => {
  it("rejects mismatched confirmPassword with 400", async () => {
    const request = new Request("https://pryva.test/api/auth/signup", {
      method: "POST",
      headers: {
        host: "pryva.test",
        origin: "https://pryva.test",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Adaeze Obi",
        email: "adaeze@gmail.com",
        password: "ValidPassword123",
        confirmPassword: "MismatchPassword123",
      }),
    });

    const response = await signupRoute.POST(request);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error).toBe("The two passwords do not match.");
  });
});
