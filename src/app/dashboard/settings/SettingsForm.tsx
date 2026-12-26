"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { PublicUser } from "@/lib/identity/auth";
import { EmailChangeCard } from "@/components/dashboard/EmailChangeCard";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ThemeSegmentedPicker } from "@/components/theme/ThemeProvider";

interface SettingsFormProps {
  user: PublicUser;
  canSendVerification: boolean;
}

function Notice({ kind, children }: { kind: "error" | "success"; children: string }) {
  return <p role={kind === "error" ? "alert" : "status"} className={`rounded-xl border px-3.5 py-2.5 text-meta font-medium ${kind === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{children}</p>;
}

function Section({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) {
  return <section id={id} className="min-w-0 scroll-mt-24 rounded-[1.5rem] border border-line bg-[#fffdfa] p-4 sm:p-5">
    <h2 className="text-[0.9375rem] font-semibold text-ink">{title}</h2>
    <p className="mt-1 text-meta leading-relaxed text-ink-2">{note}</p>
    <div className="mt-4 grid gap-3">{children}</div>
  </section>;
}

export function SettingsForm({ user, canSendVerification }: SettingsFormProps) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [savedName, setSavedName] = useState(user.name);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const changed = name.trim() !== savedName;

  async function handleProfileUpdate(event: React.FormEvent) {
    event.preventDefault();
    const nextName = name.trim();
    if (savingProfile || !changed || nextName.length < 2 || nextName.length > 120) return;
    setProfileNotice(null);
    setSavingProfile(true);
    try {
      const response = await fetch("/api/user/profile", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nextName }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || "Could not update your profile.");
      setSavedName(nextName);
      setName(nextName);
      setProfileNotice({ kind: "success", text: "Profile updated." });
      router.refresh();
    } catch (err) {
      setProfileNotice({ kind: "error", text: err instanceof Error ? err.message : "Could not update your profile." });
    } finally { setSavingProfile(false); }
  }

  async function handlePasswordChange(event: React.FormEvent) {
    event.preventDefault();
    if (savingPassword) return;
    setPasswordNotice(null);
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ kind: "error", text: "Passwords do not match." });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordNotice({ kind: "error", text: "Password must be between 8 and 128 characters." });
      return;
    }
    setSavingPassword(true);
    try {
      const response = await fetch("/api/user/password", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || "Could not change your password.");
      setPasswordNotice({ kind: "success", text: "Password changed. Other sessions were signed out." });
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
    } catch (err) {
      setPasswordNotice({ kind: "error", text: err instanceof Error ? err.message : "Could not change your password." });
    } finally { setSavingPassword(false); }
  }

  return <div className="grid min-w-0 gap-4">
    <Section id="profile" title="Profile" note="The name shown on your account and support conversations.">
      <form onSubmit={handleProfileUpdate} className="grid gap-3">
        <div><label htmlFor="profile-name" className="field-label">Name</label>
          <input id="profile-name" autoComplete="name" maxLength={120} value={name} disabled={savingProfile} onChange={event => { setName(event.target.value); setProfileNotice(null); }} placeholder="Your name" className="field" />
          <p className="mt-1 text-meta text-ink-3">Use 2–120 characters.</p>
        </div>
        <div><label htmlFor="profile-email" className="field-label">Email</label>
          <input id="profile-email" value={user.email} readOnly aria-describedby="profile-email-hint" className="field bg-cream/50" />
          <p id="profile-email-hint" className="mt-1 text-meta text-ink-3">To change this address, use <a href="#sign-in-email" className="font-semibold text-lav-700 underline">sign-in email</a> below.</p>
        </div>
        {profileNotice && <Notice kind={profileNotice.kind}>{profileNotice.text}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={savingProfile || !changed || name.trim().length < 2} className="btn btn-primary min-h-11 !px-4 !text-[0.8125rem] disabled:opacity-50">{savingProfile ? "Saving…" : "Save profile"}</button>
          {changed && <button type="button" disabled={savingProfile} onClick={() => { setName(savedName); setProfileNotice(null); }} className="btn min-h-11 border border-line bg-white !px-4 !text-[0.8125rem] text-ink-2 hover:border-lav-300">Discard changes</button>}
        </div>
      </form>
    </Section>

    <Section id="appearance" title="Appearance" note="Choose how PryvaLogs looks on your screen. You can use light, dark, or follow your device settings.">
      <ThemeSegmentedPicker />
    </Section>

    <EmailChangeCard currentEmail={user.email} />

    <Section id="password" title="Password" note="Use a unique password. Changing it signs out your other sessions.">
      <form onSubmit={handlePasswordChange} className="grid gap-3">
        <div><label htmlFor="current-password" className="field-label">Current password</label><PasswordInput textOnly id="current-password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} placeholder="Current password" /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="new-password" className="field-label">New password</label><PasswordInput textOnly id="new-password" autoComplete="new-password" maxLength={128} value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="At least 8 characters" /></div>
          <div><label htmlFor="confirm-password" className="field-label">Confirm new password</label><PasswordInput textOnly id="confirm-password" autoComplete="new-password" maxLength={128} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Repeat it" /></div>
        </div>
        {passwordNotice && <Notice kind={passwordNotice.kind}>{passwordNotice.text}</Notice>}
        <button type="submit" disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword} className="btn min-h-11 w-fit border border-ink bg-ink !px-4 !text-[0.8125rem] text-white hover:bg-ink/90 disabled:opacity-50">{savingPassword ? "Changing…" : "Change password"}</button>
      </form>
    </Section>

    <Section id="email-verification" title="Email verification" note="Confirm that you control the address used for account recovery.">
      {user.emailVerifiedAt ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[0.8125rem] font-medium text-emerald-800 [overflow-wrap:anywhere]">{user.email} was verified on {new Date(user.emailVerifiedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}.</p> : <>
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-meta leading-relaxed text-amber-900 [overflow-wrap:anywhere]"><span className="font-semibold">{user.email}</span> is not verified yet.</p>
        {canSendVerification ? <Link href="/verify-email" className="btn min-h-11 w-fit border border-lav-300 bg-lav-50 !px-4 !text-[0.8125rem] font-semibold text-lav-700 hover:bg-lav-100">Send the confirmation link</Link> : <p className="text-meta leading-relaxed text-ink-3">Confirmation email is currently unavailable. <Link href="/contact" className="font-semibold text-lav-700 underline underline-offset-2">Contact support</Link> for help.</p>}
      </>}
    </Section>

    <Section id="account-details" title="Account details" note="A summary of your account.">
      <dl className="grid gap-2 text-[0.8125rem] sm:grid-cols-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-3.5 py-3"><dt className="text-ink-2">Member since</dt><dd className="font-semibold text-ink">{new Date(user.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</dd></div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-3.5 py-3"><dt className="text-ink-2">Wallet balance</dt><dd className="font-semibold text-ink">₦{user.walletBalance.toLocaleString()}</dd></div>
      </dl>
    </Section>
  </div>;
}
