"use client";

import { useState } from "react";
import { fieldsFor, type Format } from "@/lib/services/instructions";
import { Copy, Check, Eye, EyeOff, User, Lock, Mail, Code, Sparkle } from "@/components/icons";

export type ParsedField = {
  label: string;
  value: string;
  isSecret: boolean;
  type: "login" | "password" | "email" | "email-pass" | "2fa" | "token" | "other";
};

/** Determine field type and label based on position, content, and surrounding context. */
function labelForPart(part: string, index: number, total: number, prevLabel?: string): { label: string; isSecret: boolean; type: ParsedField["type"] } {
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(part) || (part.includes("@") && !part.includes(" ") && part.includes("."));
  const is2FA = /^[A-Z2-7]{16,32}$/i.test(part) || /^otpauth:/i.test(part);
  const isToken = /^([a-zA-Z0-9_-]{32,}|ey[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)/.test(part);
  const isPhone = /^\+?[0-9]{8,15}$/.test(part);

  if (index === 0) {
    if (isEmail) return { label: "Email / Login", isSecret: false, type: "login" };
    return { label: "Username / Login", isSecret: false, type: "login" };
  }

  if (index === 1) {
    return { label: "Password", isSecret: true, type: "password" };
  }

  if (prevLabel?.toLowerCase().includes("recovery email") && !isEmail && !is2FA) {
    return { label: "Recovery Email Password", isSecret: true, type: "email-pass" };
  }

  if (isEmail) {
    return { label: "Recovery Email", isSecret: false, type: "email" };
  }

  if (is2FA) {
    return { label: "2FA Secret Key", isSecret: false, type: "2fa" };
  }

  if (isToken) {
    return { label: "Session / Auth Token", isSecret: true, type: "token" };
  }

  if (isPhone) {
    return { label: "Recovery Phone", isSecret: false, type: "other" };
  }

  if (index === 2 && total === 3) {
    return { label: "Recovery / 2FA Key", isSecret: false, type: "other" };
  }

  if (index === 2 && total >= 4) {
    return { label: "Recovery Info", isSecret: false, type: "email" };
  }

  return { label: `Field #${index + 1}`, isSecret: false, type: "other" };
}

/**
 * Smart field extraction for account credentials from suppliers.
 * Parses explicit schema, JSON, Key-Value pairs, or common multi-part delimiters (: | ; \t).
 */
export function parseAccountFields(line: string, format?: Format): ParsedField[] {
  const trimmed = line.trim();

  // 1. Explicit schema configured by admin/supplier
  const explicit = fieldsFor(trimmed, format);
  if (explicit && explicit.length > 0) {
    return explicit.map(({ label, value }) => {
      const isSecret = /password|secret|pin|passcode/i.test(label);
      const isLogin = /user|login|account|email/i.test(label) && !/recovery|backup/i.test(label);
      const type: ParsedField["type"] = isSecret ? "password" : isLogin ? "login" : "other";
      return { label, value, isSecret, type };
    });
  }

  // 2. JSON credentials (e.g. {"username": "...", "password": "...", "auth_token": "..."})
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const json = JSON.parse(trimmed) as Record<string, unknown>;
      const entries = Object.entries(json).filter(([_, v]) => typeof v === "string" || typeof v === "number");
      if (entries.length > 0) {
        return entries.map(([key, val]) => {
          const keyLower = key.toLowerCase();
          const isSecret = /pass|secret|token|cookie/i.test(keyLower);
          let type: ParsedField["type"] = "other";
          if (/user|login|email/i.test(keyLower)) type = "login";
          else if (/pass/i.test(keyLower)) type = "password";
          else if (/2fa|totp/i.test(keyLower)) type = "2fa";
          else if (/token|cookie/i.test(keyLower)) type = "token";

          const formattedLabel = key
            .replace(/([A-Z])/g, " $1")
            .replace(/[_-]/g, " ")
            .trim()
            .replace(/^./, (c) => c.toUpperCase());

          return { label: formattedLabel, value: String(val), isSecret, type };
        });
      }
    } catch {
      // Fall through to delimiter parser
    }
  }

  // 3. Key-Value strings (e.g. "Login: myuser | Pass: mypass | 2FA: JBSW...")
  const kvPattern = /(?:^|[|;\t,])\s*([a-zA-Z0-9_\s]{2,18})\s*[:=]\s*([^|;\t,]+)/g;
  const kvMatches = [...trimmed.matchAll(kvPattern)];
  if (kvMatches.length >= 2) {
    return kvMatches.map((m) => {
      const key = m[1].trim();
      const val = m[2].trim();
      const isSecret = /pass|secret|pin/i.test(key);
      let type: ParsedField["type"] = "other";
      if (/user|login|email/i.test(key)) type = "login";
      else if (/pass/i.test(key)) type = "password";
      else if (/2fa|totp/i.test(key)) type = "2fa";
      return { label: key, value: val, isSecret, type };
    });
  }

  // 4. Standard Delimiters (: | ; \t ---)
  const sep = [":", "|", ";", "\t", "---"].find((s) => trimmed.includes(s));
  if (sep) {
    const parts = trimmed.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      let prevLabel: string | undefined;
      return parts.map((part, idx) => {
        const info = labelForPart(part, idx, parts.length, prevLabel);
        prevLabel = info.label;
        return {
          label: info.label,
          value: part,
          isSecret: info.isSecret,
          type: info.type,
        };
      });
    }
  }

  return [{ label: "Credentials", value: trimmed, isSecret: false, type: "other" }];
}

function fieldIcon(type: ParsedField["type"]) {
  switch (type) {
    case "login":
      return <User width={14} height={14} className="text-lav-700" aria-hidden="true" />;
    case "password":
    case "email-pass":
      return <Lock width={14} height={14} className="text-amber-700" aria-hidden="true" />;
    case "email":
      return <Mail width={14} height={14} className="text-lav-700" aria-hidden="true" />;
    case "2fa":
      return <Lock width={14} height={14} className="text-emerald-700" aria-hidden="true" />;
    case "token":
      return <Code width={14} height={14} className="text-lav-700" aria-hidden="true" />;
    default:
      return <User width={14} height={14} className="text-ink-3" aria-hidden="true" />;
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

  if (accounts.length === 0) {
    return (
      <p className="text-[0.875rem] text-ink-2">
        No credentials were returned for this order. Contact support with your reference and we&apos;ll
        fix it.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {accounts.map((account, accountIndex) => {
        const fields = parseAccountFields(account, format);
        const isMultiField = fields.length > 1;

        return (
          <div
            key={accountIndex}
            className="rounded-2xl border border-line bg-[#fffdfa] p-4 sm:p-5 shadow-xs"
          >
            {/* Account Card Header */}
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex size-6 items-center justify-center rounded-lg bg-lav-100 text-[11px] font-bold text-lav-800">
                  {accountIndex + 1}
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-ink">
                  {accounts.length > 1 ? `Account #${accountIndex + 1}` : "Account Credentials"}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void copyText(account, `line-${accountIndex}`)}
                className="tap inline-flex items-center gap-1 text-micro font-bold text-lav-700 hover:text-lav-800 hover:underline"
              >
                {copiedKey === `line-${accountIndex}` ? (
                  <Check width={12} height={12} className="text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy width={12} height={12} aria-hidden="true" />
                )}
                <span>
                  {copiedKey === `line-${accountIndex}` ? "Copied full string" : "Copy full string"}
                </span>
              </button>
            </div>

            {/* Quick Sequential Copy Buttons */}
            {isMultiField && (
              <div className="mb-3.5 rounded-xl border border-lav-200/70 bg-gradient-to-r from-lav-50/60 to-cream/40 p-2.5">
                <p className="mb-2 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-lav-800">
                  <Sparkle width={12} height={12} aria-hidden="true" />
                  <span>Quick Copy Sequence</span>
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
                        className={`tap inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-all shadow-xs ${
                          isCopied
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-lav-200 bg-white text-lav-800 hover:bg-lav-50"
                        }`}
                      >
                        {isCopied ? (
                          <Check width={12} height={12} className="text-emerald-600" aria-hidden="true" />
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

            {/* Structured Individual Fields Breakdown */}
            {isMultiField ? (
              <div className="grid gap-2.5">
                {fields.map((field, fieldIndex) => {
                  const fieldKey = `${accountIndex}-${fieldIndex}`;
                  const isRevealed = revealedSecrets[fieldKey];
                  const displayValue = field.isSecret && !isRevealed ? "••••••••••••" : field.value;
                  const isCopied = copiedKey === fieldKey;

                  return (
                    <div
                      key={fieldIndex}
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-white p-3 sm:flex-nowrap shadow-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-micro font-bold uppercase tracking-wider text-ink-3">
                          {fieldIcon(field.type)}
                          <span>{field.label}</span>
                        </div>
                        <p className="mt-1 select-all font-mono text-[0.875rem] font-bold text-ink break-all">
                          {displayValue}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {field.isSecret && (
                          <button
                            type="button"
                            onClick={() => toggleSecret(fieldKey)}
                            aria-label={isRevealed ? `Hide ${field.label}` : `Reveal ${field.label}`}
                            className="tap inline-flex min-h-9 items-center justify-center rounded-lg border border-line bg-cream/40 px-2.5 text-xs font-bold text-ink-2 hover:bg-cream"
                          >
                            {isRevealed ? <EyeOff width={14} height={14} aria-hidden="true" /> : <Eye width={14} height={14} aria-hidden="true" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void copyText(field.value, fieldKey)}
                          className={`tap inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold shadow-xs transition-all ${
                            isCopied
                              ? "bg-emerald-600 text-white"
                              : "bg-lav-700 text-white hover:bg-lav-800"
                          }`}
                        >
                          {isCopied ? <Check width={12} height={12} aria-hidden="true" /> : <Copy width={12} height={12} aria-hidden="true" />}
                          <span>{isCopied ? `Copied ${field.label}!` : `Copy ${field.label}`}</span>
                        </button>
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
                  {copiedKey === `raw-${accountIndex}` ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
                  <span>{copiedKey === `raw-${accountIndex}` ? "Copied" : "Copy"}</span>
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Bulk Copy for Orders with Multiple Accounts */}
      {accounts.length > 1 && (
        <button
          type="button"
          onClick={() => void copyText(accounts.join("\n"), "all")}
          className="tap inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-xs font-bold text-ink-2 shadow-xs transition-all hover:border-lav-300 hover:text-ink"
        >
          {copiedKey === "all" ? <Check width={14} height={14} className="text-emerald-600" aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
          <span>{copiedKey === "all" ? "All accounts copied to clipboard" : `Copy all ${accounts.length} accounts`}</span>
        </button>
      )}
    </div>
  );
}
