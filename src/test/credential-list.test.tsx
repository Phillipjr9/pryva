// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { CredentialList, parseAccountFields } from "@/app/dashboard/orders/[id]/CredentialList";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("parseAccountFields supplier breakdown", () => {
  it("intelligently parses 2-part email and password credentials", () => {
    const fields = parseAccountFields("ada@example.com:SuperSecret123");
    expect(fields).toHaveLength(2);
    expect(fields[0].label).toBe("Email / Login");
    expect(fields[0].value).toBe("ada@example.com");
    expect(fields[0].isSecret).toBe(false);
    expect(fields[1].label).toBe("Password");
    expect(fields[1].value).toBe("SuperSecret123");
    expect(fields[1].isSecret).toBe(true);
  });

  it("intelligently parses 3-part username, password, and recovery email", () => {
    const fields = parseAccountFields("johndoe:MyPassword99:recovery@mail.com");
    expect(fields).toHaveLength(3);
    expect(fields[0].label).toBe("Username / Login");
    expect(fields[0].value).toBe("johndoe");
    expect(fields[1].label).toBe("Password");
    expect(fields[1].value).toBe("MyPassword99");
    expect(fields[2].label).toBe("Recovery Email");
    expect(fields[2].value).toBe("recovery@mail.com");
  });

  it("intelligently parses 4-part supplier lines with recovery mail and mail password", () => {
    const fields = parseAccountFields("sarah:Pass1234:recovery@mail.com:MailSecretPass");
    expect(fields).toHaveLength(4);
    expect(fields[0].label).toBe("Username / Login");
    expect(fields[1].label).toBe("Password");
    expect(fields[2].label).toBe("Recovery Email");
    expect(fields[3].label).toBe("Recovery Email Password");
  });

  it("intelligently parses 2FA secret keys in supplier lines", () => {
    const fields = parseAccountFields("bob:Pass999:JBSWY3DPEHPK3PXP");
    expect(fields).toHaveLength(3);
    expect(fields[0].label).toBe("Username / Login");
    expect(fields[1].label).toBe("Password");
    expect(fields[2].label).toBe("2FA Secret Key");
    expect(fields[2].value).toBe("JBSWY3DPEHPK3PXP");
  });

  it("parses JSON formatted credentials from suppliers", () => {
    const jsonStr = JSON.stringify({ username: "clara", password: "SecretPass", token: "tok_12345" });
    const fields = parseAccountFields(jsonStr);
    expect(fields).toHaveLength(3);
    expect(fields.find((f) => f.label.toLowerCase().includes("user"))?.value).toBe("clara");
    expect(fields.find((f) => f.label.toLowerCase().includes("pass"))?.value).toBe("SecretPass");
    expect(fields.find((f) => f.label.toLowerCase().includes("token"))?.value).toBe("tok_12345");
  });

  it("parses pipe-separated and key-value formats from suppliers", () => {
    const fields = parseAccountFields("login: alice | pass: MyPass888 | 2fa: JBSWY3DPEHPK3PXP");
    expect(fields.length).toBeGreaterThanOrEqual(2);
    expect(fields[0].value).toBe("alice");
    expect(fields[1].value).toBe("MyPass888");
  });
});

describe("CredentialList component UI & Copy actions", () => {
  it("renders structured fields with quick copy sequence, individual copy buttons and password mask toggle", () => {
    render(<CredentialList accounts={["ada@example.com:SuperSecret123"]} />);

    expect(screen.getByText("Email / Login")).toBeDefined();
    expect(screen.getByText("ada@example.com")).toBeDefined();
    expect(screen.getByText("Password")).toBeDefined();

    // Password is masked by default
    expect(screen.getByText("••••••••••••")).toBeDefined();

    // Reveal password toggle
    const toggleButton = screen.getByRole("button", { name: /reveal password/i });
    fireEvent.click(toggleButton);

    expect(screen.getByText("SuperSecret123")).toBeDefined();

    // Individual copy buttons
    expect(screen.getAllByRole("button", { name: /copy email \/ login/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /copy password/i }).length).toBeGreaterThan(0);
  });

  it("handles multiple accounts with bulk copy button", () => {
    render(
      <CredentialList
        accounts={[
          "user1@example.com:PassOne",
          "user2@example.com:PassTwo",
        ]}
      />
    );

    expect(screen.getByText("Account #1")).toBeDefined();
    expect(screen.getByText("Account #2")).toBeDefined();
    expect(screen.getByText(/Copy all 2 accounts/i)).toBeDefined();
  });
});
