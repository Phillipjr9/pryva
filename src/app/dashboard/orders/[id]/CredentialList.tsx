"use client";

import { useState } from "react";
import { fieldsFor, type Format } from "@/lib/services/instructions";
import { Copy, Check, Eye, EyeOff, User, Lock, Mail, Code, Sparkle, Shield, Globe, Phone } from "@/components/icons";

export type ParsedField = {
  label: string;
  value: string;
  isSecret: boolean;
  type:
    | "login"
    | "password"
    | "email"
    | "email-pass"
    | "2fa"
    | "cookie"
    | "token"
    | "useragent"
    | "phone"
    | "proxy"
    | "backup-codes"
    | "profile-url"
    | "other";
  hint?: string;
};

/**
 * Check if a string looks like browser cookies (JSON array of cookies or Netscape / Key-Value cookie string).
 */
function isCookieString(str: string): boolean {
  const trimmed = str.trim();
  if (
    (trimmed.startsWith("[{") && trimmed.includes('"name"') && trimmed.includes('"value"')) ||
    (trimmed.startsWith("[{") && trimmed.includes('"domain"'))
  ) {
    return true;
  }
  if (
    (trimmed.includes("c_user=") && trimmed.includes("xs=")) ||
    (trimmed.includes("datr=") && trimmed.includes("sb=")) ||
    (trimmed.includes("auth_token=") && trimmed.includes("ct0=")) ||
    (trimmed.includes("sessionid=") && trimmed.includes("csrftoken=")) ||
    trimmed.startsWith("c_user=") ||
    trimmed.startsWith("datr=") ||
    trimmed.startsWith("auth_token=") ||
    trimmed.startsWith("sessionid=")
  ) {
    return true;
  }
  return false;
}

/** Check if a string is a User-Agent string */
function isUserAgentString(str: string): boolean {
  const trimmed = str.trim();
  return (
    trimmed.startsWith("Mozilla/") ||
    (trimmed.includes("AppleWebKit/") && trimmed.includes("Safari/")) ||
    (trimmed.includes("Chrome/") && trimmed.includes("Mobile/"))
  );
}

/** Check if a string is a 2FA Base32 Secret Key */
function is2FASecret(str: string): boolean {
  const clean = str.trim().replace(/\s+/g, "");
  if (/^otpauth:\/\/totp\//i.test(clean)) return true;
  return /^[A-Z2-7]{16,64}$/i.test(clean);
}

/** Check if a string is an Access Token (Facebook Graph API, JWT, Discord token, Bearer) */
function isAccessToken(str: string): boolean {
  const trimmed = str.trim();
  if (/^EAA[A-Za-z0-9_-]{10,}/i.test(trimmed)) return true; // Facebook Token (EAAB, EAAI, EAAG, etc.)
  if (/^Bearer\s+[a-zA-Z0-9._-]+/i.test(trimmed)) return true; // Bearer token
  if (/^ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(trimmed)) return true; // JWT
  if (/^[a-zA-Z0-9_-]{40,256}$/.test(trimmed) && !is2FASecret(trimmed)) return true; // Long auth token
  return false;
}

/** Check if a string is a proxy */
function isProxyString(str: string): boolean {
  const trimmed = str.trim();
  if (/^socks5:\/\//i.test(trimmed)) return true;
  if (/^https?:\/\/[^@\s]+:[^@\s]+@\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+/i.test(trimmed)) return true;
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d{2,5}(?::[^:]+:[^:]+)?$/.test(trimmed);
}

/** Determine field type, label, hint, and secrecy based on position, content, and context. */
function classifyPart(
  part: string,
  index: number,
  total: number,
  prevType?: ParsedField["type"],
): ParsedField {
  const trimmed = part.trim();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed);
  const isPhone = /^\+?[0-9]{8,15}$/.test(trimmed);
  const isUid = /^[0-9]{8,24}$/.test(trimmed);

  // 1. Content-based detection (high precision)
  if (isCookieString(trimmed)) {
    return {
      label: "Browser Cookies",
      value: trimmed,
      isSecret: true,
      type: "cookie",
      hint: "Import into EditThisCookie, Dolphin{anty}, or AdsPower for instant login without a password.",
    };
  }

  if (isUserAgentString(trimmed)) {
    return {
      label: "Browser User-Agent",
      value: trimmed,
      isSecret: false,
      type: "useragent",
      hint: "Configure this User-Agent in your browser profile for anti-ban consistency.",
    };
  }

  if (isAccessToken(trimmed)) {
    return {
      label: "Access / Session Token",
      value: trimmed,
      isSecret: true,
      type: "token",
      hint: "Authorization token for API tools and automated sessions.",
    };
  }

  if (is2FASecret(trimmed)) {
    return {
      label: "2FA Secret Key (Authenticator)",
      value: trimmed,
      isSecret: false,
      type: "2fa",
      hint: "Paste this code into 2fa.live or Google Authenticator to generate 6-digit login codes.",
    };
  }

  if (isProxyString(trimmed)) {
    return {
      label: "Assigned Proxy",
      value: trimmed,
      isSecret: false,
      type: "proxy",
      hint: "Proxy IP:Port:User:Pass to connect with this account.",
    };
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return {
      label: "Profile / Target URL",
      value: trimmed,
      isSecret: false,
      type: "profile-url",
    };
  }

  // 2. Position & Context-based detection
  if (index === 0) {
    if (isEmail) {
      return {
        label: "Email / Login",
        value: trimmed,
        isSecret: false,
        type: "login",
        hint: "Primary email address used to sign in.",
      };
    }
    if (isUid) {
      return {
        label: "Account UID / Profile ID",
        value: trimmed,
        isSecret: false,
        type: "login",
        hint: "Numeric account User ID (can also be used as login username on Facebook/platforms).",
      };
    }
    return {
      label: "Username / Login",
      value: trimmed,
      isSecret: false,
      type: "login",
      hint: "Account username or login identifier.",
    };
  }

  if (index === 1) {
    return {
      label: "Account Password",
      value: trimmed,
      isSecret: true,
      type: "password",
      hint: "Primary password for this account.",
    };
  }

  if (prevType === "email" && !isEmail && !isPhone) {
    return {
      label: "Email Password",
      value: trimmed,
      isSecret: true,
      type: "email-pass",
      hint: "Password to access the linked recovery email inbox.",
    };
  }

  if (isEmail) {
    return {
      label: "Recovery / Linked Email",
      value: trimmed,
      isSecret: false,
      type: "email",
      hint: "Linked email address for verification and password resets.",
    };
  }

  if (isPhone) {
    return {
      label: "Recovery Phone",
      value: trimmed,
      isSecret: false,
      type: "phone",
      hint: "Phone number linked to this account.",
    };
  }

  // Backup codes or extra tokens
  if (/^[0-9a-f]{8}(?:,[0-9a-f]{8})+$/i.test(trimmed) || /^\d{8}(?:,\d{8})+$/.test(trimmed)) {
    return {
      label: "Backup Recovery Codes",
      value: trimmed,
      isSecret: true,
      type: "backup-codes",
      hint: "Single-use 8-digit backup codes if 2FA is requested.",
    };
  }

  if (index === 2 && total === 3) {
    return {
      label: "Recovery Info / Security Key",
      value: trimmed,
      isSecret: false,
      type: "other",
    };
  }

  return {
    label: `Detail #${index + 1}`,
    value: trimmed,
    isSecret: false,
    type: "other",
  };
}

/**
 * Smart field extraction for account credentials from suppliers (Facebook, Google, Twitter, Telegram, etc.).
 * Parses explicit schema, JSON objects, Cookie JSON, Key-Value pairs, or standard multi-part delimiters (: | ; \t).
 */
export function parseAccountFields(line: string, format?: Format): ParsedField[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  // 1. Explicit schema configured by admin/supplier
  const explicit = fieldsFor(trimmed, format);
  if (explicit && explicit.length > 0) {
    return explicit.map(({ label, value }) => {
      const isSecret = /password|secret|pin|passcode|token|cookie/i.test(label);
      const isLogin = /user|login|account|email|uid/i.test(label) && !/recovery|backup/i.test(label);
      const is2fa = /2fa|totp|authenticator/i.test(label);
      const isCookie = /cookie/i.test(label);
      const type: ParsedField["type"] = isCookie
        ? "cookie"
        : is2fa
          ? "2fa"
          : isSecret
            ? "password"
            : isLogin
              ? "login"
              : "other";
      return { label, value, isSecret, type };
    });
  }

  // 2. Standalone Cookie JSON array (e.g. [{"name":"c_user","value":"..."}, ...])
  if (trimmed.startsWith("[{") && trimmed.endsWith("}]")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return [
          {
            label: "Browser Cookies (JSON)",
            value: trimmed,
            isSecret: true,
            type: "cookie",
            hint: "Full JSON cookie array. Import with EditThisCookie or anti-detect browser (Dolphin, AdsPower).",
          },
        ];
      }
    } catch {
      // Fall through
    }
  }

  // 3. JSON Object credentials (e.g. {"username": "...", "password": "...", "cookies": "..."})
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const json = JSON.parse(trimmed) as Record<string, unknown>;
      const entries = Object.entries(json).filter(
        ([_, v]) => typeof v === "string" || typeof v === "number" || (Array.isArray(v) && v.length > 0),
      );
      if (entries.length > 0) {
        return entries.map(([key, val]) => {
          const keyLower = key.toLowerCase();
          const strVal = typeof val === "object" ? JSON.stringify(val) : String(val);
          const isSecret = /pass|secret|token|cookie|auth/i.test(keyLower);
          let type: ParsedField["type"] = "other";
          let label = key
            .replace(/([A-Z])/g, " $1")
            .replace(/[_-]/g, " ")
            .trim()
            .replace(/^./, (c) => c.toUpperCase());
          let hint: string | undefined;

          if (/^(?:uid|id|user_id|profile_id)$/i.test(keyLower)) {
            type = "login";
            label = "Account UID / Profile ID";
          } else if (/^(?:user|username|login|handle)$/i.test(keyLower)) {
            type = "login";
            label = "Username / Login";
          } else if (/^(?:pass|password|account_password|pwd)$/i.test(keyLower)) {
            type = "password";
            label = "Account Password";
          } else if (/^(?:2fa|totp|two_factor|twofactor|secret_key|secret)$/i.test(keyLower)) {
            type = "2fa";
            label = "2FA Secret Key (Authenticator)";
            hint = "Use on 2fa.live or Google Authenticator to generate 6-digit login codes.";
          } else if (/^(?:email|mail|login_email)$/i.test(keyLower)) {
            type = "email";
            label = "Email Address";
          } else if (/^(?:email_pass|mail_pass|email_password|mail_password|emailpassword)$/i.test(keyLower)) {
            type = "email-pass";
            label = "Email Password";
            hint = "Password to access the linked recovery email inbox.";
          } else if (/^(?:cookie|cookies|json_cookie|session_cookie)$/i.test(keyLower)) {
            type = "cookie";
            label = "Browser Cookies";
            hint = "Import into browser extension or anti-detect profile.";
          } else if (/^(?:token|access_token|auth_token|session_token|eaab)$/i.test(keyLower)) {
            type = "token";
            label = "Access / Session Token";
          } else if (/^(?:user_agent|useragent|ua)$/i.test(keyLower)) {
            type = "useragent";
            label = "Browser User-Agent";
          } else if (/^(?:proxy|ip_port|proxy_url)$/i.test(keyLower)) {
            type = "proxy";
            label = "Assigned Proxy";
          }

          return { label, value: strVal, isSecret, type, hint };
        });
      }
    } catch {
      // Fall through to delimiter parser
    }
  }

  // 4. Explicit Key-Value strings (e.g. "UID: 1000... | Pass: Secret | 2FA: JBSW... | Cookies: c_user=...")
  // Requires clean key names and separation so raw colon-delimited lines (user:pass:2fa) aren't misparsed
  const KNOWN_KV_KEYS = /^(?:uid|id|user|username|login|handle|pass|password|pwd|2fa|totp|two_factor|twofactor|secret|email|mail|email_pass|mail_pass|emailpass|mailpass|cookie|cookies|token|auth_token|access_token|user_agent|useragent|ua|proxy|phone|backup_codes)$/i;
  const kvPattern = /(?:^|[|;\t\n])\s*([a-zA-Z0-9_\s]{2,20})\s*[:=]\s*([^|;\t\n]+)/g;
  const kvMatches = [...trimmed.matchAll(kvPattern)];
  const isRealKv =
    kvMatches.length >= 2 &&
    kvMatches.every((m) => /^[a-zA-Z0-9_][a-zA-Z0-9_\s]{0,20}$/.test(m[1].trim()) && !/^\d+$/.test(m[1].trim())) &&
    (kvMatches.some((m) => KNOWN_KV_KEYS.test(m[1].trim())) || (trimmed.includes("|") && kvMatches.length >= 2));

  if (isRealKv) {
    return kvMatches.map((m) => {
      const key = m[1].trim();
      const val = m[2].trim();
      const keyLower = key.toLowerCase();
      const isSecret = /pass|secret|pin|token|cookie/i.test(keyLower);
      let type: ParsedField["type"] = "other";
      let hint: string | undefined;

      if (/user|login|uid/i.test(keyLower)) type = "login";
      else if (/pass|pwd/i.test(keyLower)) type = "password";
      else if (/2fa|totp/i.test(keyLower)) {
        type = "2fa";
        hint = "Use on 2fa.live or Google Authenticator to generate 6-digit login codes.";
      } else if (/cookie/i.test(keyLower)) {
        type = "cookie";
        hint = "Import into browser or anti-detect profile.";
      } else if (/token/i.test(keyLower)) type = "token";
      else if (/mail|email/i.test(keyLower)) type = "email";

      return { label: key, value: val, isSecret, type, hint };
    });
  }

  // 5. Delimiter-separated string (: | \t --- \n)
  // Smart protection: If string has embedded JSON, cookies, or User-Agents with inner delimiters, protect them
  let lineToSplit = trimmed;
  const protectedItems: string[] = [];

  // Protect JSON arrays e.g. [{"name":"c_user",...}]
  lineToSplit = lineToSplit.replace(/\[\s*\{[\s\S]*?\}\s*\]/g, (match) => {
    const placeholder = `__PROTECTED_ITEM_${protectedItems.length}__`;
    protectedItems.push(match);
    return placeholder;
  });

  // Protect URLs e.g. https://www.facebook.com/...
  lineToSplit = lineToSplit.replace(/https?:\/\/[^\s|:\t\n]+/gi, (match) => {
    const placeholder = `__PROTECTED_ITEM_${protectedItems.length}__`;
    protectedItems.push(match);
    return placeholder;
  });

  // Protect cookies e.g. c_user=...
  lineToSplit = lineToSplit.replace(/(?:c_user|auth_token|sessionid|datr)=[^\n|:\t]+/g, (match) => {
    const placeholder = `__PROTECTED_ITEM_${protectedItems.length}__`;
    protectedItems.push(match);
    return placeholder;
  });

  // Protect User-Agents
  lineToSplit = lineToSplit.replace(/Mozilla\/5\.0[^\n|:\t]+/g, (match) => {
    const placeholder = `__PROTECTED_ITEM_${protectedItems.length}__`;
    protectedItems.push(match);
    return placeholder;
  });

  // Choose the primary delimiter by frequency (prioritizing the most frequent delimiter)
  const candidateSeparators = ["---", "\t", ":", "|", ";", "\n"];
  let chosenSep: string | undefined;
  let maxCount = 0;

  for (const sep of candidateSeparators) {
    if (!lineToSplit.includes(sep)) continue;
    const count = lineToSplit.split(sep).length - 1;
    if (count > maxCount) {
      maxCount = count;
      chosenSep = sep;
    }
  }

  if (chosenSep) {
    const rawParts = lineToSplit
      .split(chosenSep)
      .map((p) => p.trim())
      .filter(Boolean);

    if (rawParts.length >= 2) {
      // Restore protected placeholders
      const restoredParts = rawParts.map((part) => {
        let restored = part;
        protectedItems.forEach((original, idx) => {
          restored = restored.replace(`__PROTECTED_ITEM_${idx}__`, original);
        });
        return restored;
      });

      let prevType: ParsedField["type"] | undefined;
      return restoredParts.map((part, idx) => {
        const classified = classifyPart(part, idx, restoredParts.length, prevType);
        prevType = classified.type;
        return classified;
      });
    }
  }

  // Single monolithic string fallback
  return [{ label: "Credentials", value: trimmed, isSecret: false, type: "other" }];
}

function fieldIcon(type: ParsedField["type"]) {
  switch (type) {
    case "login":
      return <User width={15} height={15} className="text-lav-700 shrink-0" aria-hidden="true" />;
    case "password":
    case "email-pass":
      return <Lock width={15} height={15} className="text-amber-700 shrink-0" aria-hidden="true" />;
    case "email":
      return <Mail width={15} height={15} className="text-lav-700 shrink-0" aria-hidden="true" />;
    case "2fa":
      return <Shield width={15} height={15} className="text-emerald-700 shrink-0" aria-hidden="true" />;
    case "cookie":
      return <Code width={15} height={15} className="text-purple-700 shrink-0" aria-hidden="true" />;
    case "token":
      return <Code width={15} height={15} className="text-sky-700 shrink-0" aria-hidden="true" />;
    case "useragent":
    case "proxy":
      return <Globe width={15} height={15} className="text-teal-700 shrink-0" aria-hidden="true" />;
    case "phone":
      return <Phone width={15} height={15} className="text-lav-700 shrink-0" aria-hidden="true" />;
    default:
      return <User width={15} height={15} className="text-ink-3 shrink-0" aria-hidden="true" />;
  }
}

function typeBadgeColor(type: ParsedField["type"]) {
  switch (type) {
    case "login":
      return "bg-lav-100 text-lav-800 border-lav-200";
    case "password":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "email-pass":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "email":
      return "bg-sky-100 text-sky-800 border-sky-200";
    case "2fa":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "cookie":
      return "bg-purple-100 text-purple-800 border-purple-200";
    case "token":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "useragent":
    case "proxy":
      return "bg-teal-100 text-teal-800 border-teal-200";
    case "phone":
      return "bg-indigo-100 text-indigo-800 border-indigo-200";
    default:
      return "bg-cream text-ink-2 border-line";
  }
}

export function CredentialList({ accounts, format }: { accounts: string[]; format?: Format }) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});

  async function copyText(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Insecure context fallback — text remains selectable
    }
  }

  function toggleSecret(key: string) {
    setRevealedSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  // Normalize accounts to ensure multiline batch account deliveries (e.g. 5 lines of user:pass in 1 blob) become separate cards
  const normalizedAccounts = accounts.flatMap((acc) => {
    const trimmed = acc.trim();
    if (!trimmed) return [];
    if (
      trimmed.startsWith("{") ||
      trimmed.startsWith("[{") ||
      /^(?:uid|login|user|email|username)\s*[:=]/im.test(trimmed)
    ) {
      return [trimmed];
    }
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (
      lines.length > 1 &&
      lines.every((l) => l.includes(":") || l.includes("|") || l.includes("---") || l.includes("\t"))
    ) {
      return lines;
    }
    return [trimmed];
  });

  if (normalizedAccounts.length === 0) {
    return (
      <p className="text-[0.875rem] text-ink-2">
        No credentials were returned for this order. Contact support with your reference and we&apos;ll fix it.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {normalizedAccounts.map((account, accountIndex) => {
        const fields = parseAccountFields(account, format);
        const isMultiField = fields.length > 1;
        const has2fa = fields.some((f) => f.type === "2fa");
        const hasCookies = fields.some((f) => f.type === "cookie");

        return (
          <div
            key={accountIndex}
            className="rounded-2xl border border-line bg-[#fffdfa] p-3 sm:p-5 shadow-xs"
          >
            {/* Account Card Header */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-6 items-center justify-center rounded-lg bg-lav-700 text-[11px] font-bold text-white shadow-xs">
                  {accountIndex + 1}
                </span>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                    {normalizedAccounts.length > 1 ? `Account #${accountIndex + 1}` : "Delivered Credentials"}
                  </h3>
                  <p className="text-micro text-ink-3">Separated and labeled for easy copy and login</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void copyText(account, `line-${accountIndex}`)}
                className="tap inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-micro font-bold text-ink-2 transition-all hover:border-lav-300 hover:text-ink shadow-xs"
              >
                {copiedKey === `line-${accountIndex}` ? (
                  <Check width={13} height={13} className="text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy width={13} height={13} aria-hidden="true" />
                )}
                <span>
                  {copiedKey === `line-${accountIndex}` ? "Copied full raw line" : "Copy full raw line"}
                </span>
              </button>
            </div>

            {/* Quick Sequential Copy Ribbon */}
            {isMultiField && (
              <div className="mb-4 rounded-xl border border-lav-200/80 bg-gradient-to-r from-lav-50/70 to-cream/50 p-3">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-lav-900">
                  <Sparkle width={13} height={13} className="text-lav-700" aria-hidden="true" />
                  <span>One-Click Copy Sequence</span>
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {fields.map((field, fieldIndex) => {
                    const fieldKey = `quick-${accountIndex}-${fieldIndex}`;
                    const isCopied = copiedKey === fieldKey;

                    return (
                      <button
                        key={fieldIndex}
                        type="button"
                        onClick={() => void copyText(field.value, fieldKey)}
                        className={`tap inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-all shadow-xs ${
                          isCopied
                            ? "border-emerald-400 bg-emerald-600 text-white"
                            : "border-lav-200 bg-white text-lav-900 hover:border-lav-300 hover:bg-lav-50"
                        }`}
                      >
                        {isCopied ? (
                          <Check width={12} height={12} aria-hidden="true" />
                        ) : (
                          <Copy width={12} height={12} aria-hidden="true" />
                        )}
                        <span>
                          {isCopied ? `Copied ${field.label}!` : `Copy ${field.label}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Helpful 2FA or Cookie Usage Tips */}
            {(has2fa || hasCookies) && (
              <div className="mb-4 grid gap-2 text-meta">
                {has2fa && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5 text-emerald-950">
                    <Shield width={15} height={15} className="mt-0.5 text-emerald-700 shrink-0" aria-hidden="true" />
                    <p className="text-xs leading-relaxed">
                      <strong>2FA Code Generator:</strong> Copy your 2FA Secret Key below and paste it into{" "}
                      <a
                        href="https://2fa.live"
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold underline text-emerald-800 hover:text-emerald-950"
                      >
                        2fa.live
                      </a>{" "}
                      or Google Authenticator to generate your live 6-digit login codes.
                    </p>
                  </div>
                )}
                {hasCookies && (
                  <div className="flex items-start gap-2 rounded-xl border border-purple-200 bg-purple-50/60 p-2.5 text-purple-950">
                    <Code width={15} height={15} className="mt-0.5 text-purple-700 shrink-0" aria-hidden="true" />
                    <p className="text-xs leading-relaxed">
                      <strong>Browser Cookies Included:</strong> Use a cookie importer extension (like EditThisCookie) or an anti-detect browser (Dolphin, AdsPower) to log in instantly without password triggers.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Structured Individual Fields Breakdown */}
            {isMultiField ? (
              <div className="grid gap-2.5 sm:gap-3">
                {fields.map((field, fieldIndex) => {
                  const fieldKey = `${accountIndex}-${fieldIndex}`;
                  const isRevealed = revealedSecrets[fieldKey];
                  const displayValue = field.isSecret && !isRevealed ? "••••••••••••••••" : field.value;
                  const isCopied = copiedKey === fieldKey;

                  return (
                    <div
                      key={fieldIndex}
                      className="rounded-xl border border-line bg-white p-3 sm:p-3.5 transition-all shadow-xs hover:border-lav-300"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-line/50 pb-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${typeBadgeColor(
                            field.type,
                          )}`}
                        >
                          {fieldIcon(field.type)}
                          <span className="truncate">{field.label}</span>
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {field.isSecret && (
                            <button
                              type="button"
                              onClick={() => toggleSecret(fieldKey)}
                              aria-label={isRevealed ? `Hide ${field.label}` : `Reveal ${field.label}`}
                              className="tap inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-line bg-cream/40 px-2 sm:px-2.5 text-xs font-bold text-ink-2 hover:bg-cream"
                            >
                              {isRevealed ? (
                                <>
                                  <EyeOff width={13} height={13} aria-hidden="true" />
                                  <span className="hidden sm:inline">Hide</span>
                                </>
                              ) : (
                                <>
                                  <Eye width={13} height={13} aria-hidden="true" />
                                  <span className="hidden sm:inline">Reveal</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void copyText(field.value, fieldKey)}
                            aria-label={`Copy ${field.label}`}
                            className={`tap inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-bold shadow-xs transition-all ${
                              isCopied
                                ? "bg-emerald-600 text-white"
                                : "bg-lav-700 text-white hover:bg-lav-800"
                            }`}
                          >
                            {isCopied ? (
                              <Check width={13} height={13} aria-hidden="true" />
                            ) : (
                              <Copy width={13} height={13} aria-hidden="true" />
                            )}
                            <span>{isCopied ? "Copied!" : "Copy"}</span>
                          </button>
                        </div>
                      </div>

                      {/* Full-width Value Box */}
                      <div className="mt-2 w-full min-w-0 rounded-xl border border-line/60 bg-slate-50/80 dark:bg-slate-900/40 p-2.5 sm:p-3">
                        <p className="w-full min-w-0 select-all font-mono text-xs sm:text-[0.875rem] font-bold text-ink break-all leading-relaxed whitespace-pre-wrap">
                          {displayValue}
                        </p>
                        {field.hint && (
                          <p className="mt-1.5 text-[11px] text-ink-3">
                            💡 {field.hint}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-white px-3.5 py-2.5 font-mono text-meta font-semibold text-ink select-all">
                  {account}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(account, `raw-${accountIndex}`)}
                  className="tap inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-lav-700 px-4 text-xs font-bold text-white shadow-xs transition-all hover:bg-lav-800"
                >
                  {copiedKey === `raw-${accountIndex}` ? (
                    <Check width={14} height={14} aria-hidden="true" />
                  ) : (
                    <Copy width={14} height={14} aria-hidden="true" />
                  )}
                  <span>{copiedKey === `raw-${accountIndex}` ? "Copied" : "Copy"}</span>
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Bulk Copy for Orders with Multiple Accounts */}
      {normalizedAccounts.length > 1 && (
        <button
          type="button"
          onClick={() => void copyText(normalizedAccounts.join("\n"), "all")}
          className="tap inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-xs font-bold text-ink-2 shadow-xs transition-all hover:border-lav-300 hover:text-ink"
        >
          {copiedKey === "all" ? (
            <Check width={14} height={14} className="text-emerald-600" aria-hidden="true" />
          ) : (
            <Copy width={14} height={14} aria-hidden="true" />
          )}
          <span>
            {copiedKey === "all"
              ? "All accounts copied to clipboard"
              : `Copy all ${normalizedAccounts.length} accounts (raw bulk)`}
          </span>
        </button>
      )}
    </div>
  );
}
