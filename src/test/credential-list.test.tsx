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
    expect(fields[1].label).toBe("Account Password");
    expect(fields[1].value).toBe("SuperSecret123");
    expect(fields[1].isSecret).toBe(true);
  });

  it("intelligently parses 3-part username, password, and recovery email", () => {
    const fields = parseAccountFields("johndoe:MyPassword99:recovery@mail.com");
    expect(fields).toHaveLength(3);
    expect(fields[0].label).toBe("Username / Login");
    expect(fields[0].value).toBe("johndoe");
    expect(fields[1].label).toBe("Account Password");
    expect(fields[1].value).toBe("MyPassword99");
    expect(fields[2].label).toBe("Recovery / Linked Email");
    expect(fields[2].value).toBe("recovery@mail.com");
  });

  it("intelligently parses 4-part supplier lines with recovery mail and mail password", () => {
    const fields = parseAccountFields("sarah:Pass1234:recovery@mail.com:MailSecretPass");
    expect(fields).toHaveLength(4);
    expect(fields[0].label).toBe("Username / Login");
    expect(fields[1].label).toBe("Account Password");
    expect(fields[2].label).toBe("Recovery / Linked Email");
    expect(fields[3].label).toBe("Email Password");
  });

  it("intelligently parses 2FA secret keys in supplier lines", () => {
    const fields = parseAccountFields("bob:Pass999:JBSWY3DPEHPK3PXP");
    expect(fields).toHaveLength(3);
    expect(fields[0].label).toBe("Username / Login");
    expect(fields[1].label).toBe("Account Password");
    expect(fields[2].label).toBe("2FA Secret Key (Authenticator)");
    expect(fields[2].value).toBe("JBSWY3DPEHPK3PXP");
  });

  it("intelligently parses complex Facebook credentials with UID, Password, 2FA, Email, EmailPass, Cookies and Token", () => {
    const fbLine =
      "100083920192839:FbPass1234!:JBSWY3DPEHPK3PXP:john.fb@gmail.com:MailPass999!:c_user=100083920192839;xs=2%3Aabc%3A123;datr=xyz;:EAABwz1234567890abcdef";
    const fields = parseAccountFields(fbLine);
    expect(fields.length).toBeGreaterThanOrEqual(6);

    const uidField = fields.find((f) => f.label.includes("UID") || f.label.includes("Login"));
    expect(uidField?.value).toBe("100083920192839");

    const passField = fields.find((f) => f.label.includes("Account Password") || f.type === "password");
    expect(passField?.value).toBe("FbPass1234!");

    const twoFaField = fields.find((f) => f.type === "2fa");
    expect(twoFaField?.value).toBe("JBSWY3DPEHPK3PXP");

    const emailField = fields.find((f) => f.type === "email");
    expect(emailField?.value).toBe("john.fb@gmail.com");

    const emailPassField = fields.find((f) => f.type === "email-pass");
    expect(emailPassField?.value).toBe("MailPass999!");

    const cookieField = fields.find((f) => f.type === "cookie");
    expect(cookieField?.value).toContain("c_user=");

    const tokenField = fields.find((f) => f.type === "token");
    expect(tokenField?.value).toContain("EAABwz");
  });

  it("parses JSON formatted credentials from suppliers", () => {
    const jsonStr = JSON.stringify({
      uid: "100099999",
      password: "SecretPass",
      two_factor: "JBSWY3DPEHPK3PXP",
      cookies: "c_user=100099999;xs=2;",
    });
    const fields = parseAccountFields(jsonStr);
    expect(fields).toHaveLength(4);
    expect(fields.find((f) => f.type === "login")?.value).toBe("100099999");
    expect(fields.find((f) => f.type === "password")?.value).toBe("SecretPass");
    expect(fields.find((f) => f.type === "2fa")?.value).toBe("JBSWY3DPEHPK3PXP");
    expect(fields.find((f) => f.type === "cookie")?.value).toBe("c_user=100099999;xs=2;");
  });

  it("parses pipe-separated and key-value formats from suppliers", () => {
    const fields = parseAccountFields("login: alice | pass: MyPass888 | 2fa: JBSWY3DPEHPK3PXP | cookies: c_user=123;xs=456");
    expect(fields.length).toBeGreaterThanOrEqual(3);
    expect(fields[0].value).toBe("alice");
    expect(fields[1].value).toBe("MyPass888");
  });

  it("parses Google account format with primary email, password, recovery email, email password, and phone", () => {
    const googleLine =
      "ada.google@gmail.com:GooglePass123!:recovery.ada@outlook.com:OutlookPass999!:+12025550192";
    const fields = parseAccountFields(googleLine);
    expect(fields).toHaveLength(5);

    expect(fields[0].type).toBe("login");
    expect(fields[0].value).toBe("ada.google@gmail.com");

    expect(fields[1].type).toBe("password");
    expect(fields[1].value).toBe("GooglePass123!");

    expect(fields[2].type).toBe("email");
    expect(fields[2].value).toBe("recovery.ada@outlook.com");

    expect(fields[3].type).toBe("email-pass");
    expect(fields[3].value).toBe("OutlookPass999!");

    expect(fields[4].type).toBe("phone");
    expect(fields[4].value).toBe("+12025550192");
  });

  it("parses Twitter / X accounts with auth token and cookies", () => {
    const twitterLine =
      "x_creator_2026:TwPass#2026:x.creator@gmail.com:MailPass#123:auth_token=a1b2c3d4e5f678901234567890abcdef";
    const fields = parseAccountFields(twitterLine);
    expect(fields.length).toBeGreaterThanOrEqual(4);

    expect(fields.find((f) => f.type === "login")?.value).toBe("x_creator_2026");
    expect(fields.find((f) => f.type === "password")?.value).toBe("TwPass#2026");
    expect(fields.find((f) => f.type === "email")?.value).toBe("x.creator@gmail.com");
    expect(fields.find((f) => f.type === "email-pass")?.value).toBe("MailPass#123");
    expect(fields.find((f) => f.type === "cookie")?.value).toContain("auth_token=");
  });

  it("parses Instagram format with 2FA secret and user agent", () => {
    const instaLine =
      "insta_star:InstaSecret99!:JBSWY3DPEHPK3PXP:Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
    const fields = parseAccountFields(instaLine);
    expect(fields).toHaveLength(4);

    expect(fields[0].value).toBe("insta_star");
    expect(fields[1].value).toBe("InstaSecret99!");
    expect(fields[2].type).toBe("2fa");
    expect(fields[3].type).toBe("useragent");
  });

  it("parses Facebook account with UID, password, recovery mail token, 2FA, and intact profile URL without colon splitting", () => {
    const line =
      "61597929055881:MyFbPass#123:ethanyblane987@hotmail.com|vveoupkc3|M.C549_BAY.0.U:HDT5EUGAXD7AJXL4:https://www.facebook.com/profile.php?id=61597929055881";
    const fields = parseAccountFields(line);
    expect(fields.length).toBe(5);

    expect(fields[0].value).toBe("61597929055881");
    expect(fields[1].value).toBe("MyFbPass#123");
    expect(fields[2].value).toContain("ethanyblane987@hotmail.com");
    expect(fields[3].value).toBe("HDT5EUGAXD7AJXL4");
    expect(fields[4].type).toBe("profile-url");
    expect(fields[4].value).toBe("https://www.facebook.com/profile.php?id=61597929055881");
  });
});

describe("CredentialList component UI & Copy actions", () => {
  it("renders structured fields with quick copy sequence, individual copy buttons and password mask toggle", () => {
    render(<CredentialList accounts={["ada@example.com:SuperSecret123"]} />);

    expect(screen.getByText("Email / Login")).toBeDefined();
    expect(screen.getByText("ada@example.com")).toBeDefined();
    expect(screen.getByText("Account Password")).toBeDefined();

    // Password is masked by default
    expect(screen.getByText("••••••••••••••••")).toBeDefined();

    // Reveal password toggle
    const toggleButton = screen.getByRole("button", { name: /reveal account password/i });
    fireEvent.click(toggleButton);

    expect(screen.getByText("SuperSecret123")).toBeDefined();

    // Individual copy buttons
    expect(screen.getAllByRole("button", { name: /copy email \/ login/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /copy account password/i }).length).toBeGreaterThan(0);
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

  it("handles existing historical orders where multiple accounts were stored in a single multiline string", () => {
    render(
      <CredentialList
        accounts={[
          "fb_user_1:Secret1:JBSWY3DPEHPK3PXP\nfb_user_2:Secret2:HXDMVJECJJWSRZ3U\nfb_user_3:Secret3:GEZDGNBVGY3TQOJQ",
        ]}
      />
    );

    expect(screen.getByText("Account #1")).toBeDefined();
    expect(screen.getByText("Account #2")).toBeDefined();
    expect(screen.getByText("Account #3")).toBeDefined();
    expect(screen.getByText("fb_user_1")).toBeDefined();
    expect(screen.getByText("fb_user_2")).toBeDefined();
    expect(screen.getByText("fb_user_3")).toBeDefined();
    expect(screen.getByText(/Copy all 3 accounts/i)).toBeDefined();
  });

  it("renders 2FA code generator helper with direct links to 2fa.run and 2fa.live for Facebook accounts", () => {
    render(
      <CredentialList
        accounts={[
          "100083920192839:FbPass1234!:JBSWY3DPEHPK3PXP",
        ]}
      />
    );

    expect(screen.getAllByText(/2FA Code Generator/i).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /2fa\.run/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /2fa\.live/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /generate live 2fa code/i })).toBeDefined();
  });
});
