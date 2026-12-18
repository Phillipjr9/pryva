// Exact domains only. This policy applies to new accounts, never login or recovery.
const providers = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "rocketmail.com", "yahoo.co.uk",
  "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com",
  "proton.me", "protonmail.com", "pm.me", "zoho.com", "aol.com", "gmx.com", "mail.com",
]);

export const SIGNUP_EMAIL_HINT = "Use Gmail, Yahoo, Outlook, iCloud or another approved personal email provider. Temporary and custom domains are not accepted.";

export function approvedSignupEmail(email: string) {
  const parts = email.trim().toLowerCase().split("@");
  return parts.length === 2 && !!parts[0] && providers.has(parts[1]);
}
