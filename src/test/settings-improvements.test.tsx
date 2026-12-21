// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsForm } from "@/app/dashboard/settings/SettingsForm";
import { SessionsCard } from "@/app/dashboard/settings/SessionsCard";
import type { PublicUser } from "@/lib/identity/auth";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const user = { name: "First Name", email: "person@example.com", emailVerifiedAt: null, createdAt: "2024-01-01", walletBalance: 100 } as unknown as PublicUser;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("settings improvements", () => {
  it("tracks the saved profile name and allows discarding later edits", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<SettingsForm user={user} canSendVerification />);
    const name = screen.getByLabelText("Name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "  New Name  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await screen.findByText("Profile updated.");
    expect(name.value).toBe("New Name");
    expect((screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement).disabled).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ name: "New Name" });
    fireEvent.change(name, { target: { value: "Another Name" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(name.value).toBe("New Name");
    expect(screen.getByRole("link", { name: "sign-in email" }).getAttribute("href")).toBe("#sign-in-email");
  });

  it("shows password mismatch without a request and clears fields after success", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<SettingsForm user={user} canSendVerification />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "oldpassword" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "newpassword" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "different" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByRole("alert").textContent).toContain("do not match");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "newpassword" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await screen.findByText("Password changed. Other sessions were signed out.");
    expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("");
  });

  it("does not mistake a session load failure for an empty list and retries", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<SessionsCard />);
    await screen.findByRole("alert");
    expect(screen.queryByText(/no active sessions found/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await screen.findByText(/no active sessions found/i);
  });
});
