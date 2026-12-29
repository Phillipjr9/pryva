import { Metadata } from "next";
import Link from "next/link";
import { Shield, Lock, Eye, FileText, CheckCircle } from "@/components/icons";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Learn how PryvaLogs collects, uses, and protects your personal information and transaction records.",
  alternates: { canonical: "/privacy" },
};

const sections = [
  {
    id: "collection",
    title: "1. Information We Collect",
    icon: Eye,
    body: (
      <>
        <p>
          We collect only the information necessary to provide automated digital services, process your Naira wallet transactions, and secure your account:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-ink-2">
          <li>
            <strong className="text-ink">Account credentials:</strong> Your name, email address, and cryptographically hashed passwords when you sign up.
          </li>
          <li>
            <strong className="text-ink">Wallet and transaction records:</strong> Payment references, top-up amounts, purchase receipts, and payout bank account details submitted for withdrawals.
          </li>
          <li>
            <strong className="text-ink">Service delivery data:</strong> Virtual phone numbers, delivered SMS verification codes, active rental records, eSIM profile references, and support conversation logs.
          </li>
          <li>
            <strong className="text-ink">Security and authentication signals:</strong> IP addresses, browser user-agent headers, failed sign-in attempts, and two-factor authentication challenge tokens.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "use",
    title: "2. How We Use Your Information",
    icon: FileText,
    body: (
      <>
        <p>Your information is used strictly to operate and secure our digital services:</p>
        <ul className="list-disc pl-5 space-y-1.5 text-ink-2">
          <li>Fulfill orders automatically and display verification codes, account credentials, and eSIM data in your dashboard.</li>
          <li>Credit wallet top-ups, process bank withdrawals, and calculate referral rewards.</li>
          <li>Protect accounts against unauthorized sign-in attempts using automated rate limiting and lockout safeguards.</li>
          <li>Respond to support tickets and resolve order reconciliation inquiries.</li>
        </ul>
      </>
    ),
  },
  {
    id: "security",
    title: "3. Data Security and Encryption",
    icon: Lock,
    body: (
      <>
        <p>
          We implement modern technical controls to safeguard your data at rest and in transit:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-ink-2">
          <li>All traffic between your browser and our servers is encrypted using modern TLS (HTTPS).</li>
          <li>Passwords are stored using irreversible cryptographic hashes — plain-text passwords are never saved.</li>
          <li>Authentication uses secure, HTTP-only session cookies protected against cross-site scripting (XSS).</li>
          <li>Optional Two-Factor Authentication (2FA / TOTP) and FIDO2/WebAuthn passkeys are supported in your Security Settings.</li>
        </ul>
      </>
    ),
  },
  {
    id: "sharing",
    title: "4. Third-Party Service Providers",
    icon: Shield,
    body: (
      <>
        <p>
          PryvaLogs never sells, rents, or monetizes your personal data. We share information only with trusted infrastructure providers required to deliver services:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-ink-2">
          <li>Licensed payment gateway providers to process bank transfers, card checkouts, and payout disbursements.</li>
          <li>Transactional email delivery services to send order receipts, password resets, and critical account notices.</li>
          <li>Upstream telecommunication carriers and inventory providers to provision phone numbers and eSIM profiles.</li>
        </ul>
      </>
    ),
  },
  {
    id: "cookies",
    title: "5. Cookies and Browser Storage",
    icon: FileText,
    body: (
      <>
        <p>
          We use strictly essential cookies for session management and authentication. Your cookie consent choice and theme preference (light or dark mode) are saved locally in your browser. For a full breakdown of each cookie, please review our{" "}
          <Link href="/cookie-policy" className="font-semibold text-lav-700 underline underline-offset-2">
            Cookie Policy
          </Link>.
        </p>
      </>
    ),
  },
  {
    id: "rights",
    title: "6. Your Rights and Self-Service Account Closure",
    icon: CheckCircle,
    body: (
      <>
        <p>
          You have full control over your personal data on PryvaLogs:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-ink-2">
          <li>
            <strong className="text-ink">Data export:</strong> You can download a structured copy of your account activity directly from your Settings page.
          </li>
          <li>
            <strong className="text-ink">Self-service deletion:</strong> You can permanently close your account yourself in Settings at any time without submitting a support ticket. Closing removes your name, email address, password hash, passkeys, 2FA credentials, and active sessions.
          </li>
          <li>
            <strong className="text-ink">Financial records:</strong> Necessary financial transaction logs, payout references, and fraud prevention signals are retained as required by applicable laws and payment processor dispute rules.
          </li>
        </ul>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <div>
      {/* Header */}
      <section className="border-b border-line/70 bg-gradient-to-b from-cream to-white">
        <div className="shell py-14 sm:py-16">
          <div className="inline-flex items-center gap-2 rounded-full border border-lav-200 bg-lav-50 px-3 py-1 text-micro font-semibold uppercase tracking-[0.14em] text-lav-700">
            <Shield className="h-3.5 w-3.5" /> Privacy & Data Protection
          </div>
          <h1 className="mt-4 text-[2.2rem] font-semibold tracking-tight text-ink sm:text-[2.8rem]">
            Privacy Policy
          </h1>
          <p className="mt-3 max-w-2xl text-[0.9375rem] leading-relaxed text-ink-2 sm:text-[1rem]">
            Learn how PryvaLogs collects, uses, and safeguards your account, wallet, and order information with privacy-by-design principles.
          </p>
        </div>
      </section>

      {/* Content */}
      <section className="shell py-10 sm:py-14">
        <div className="max-w-3xl space-y-6">
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <div
                key={section.id}
                id={section.id}
                className="rounded-2xl border border-line bg-white p-6 shadow-xs sm:p-7"
              >
                <h2 className="flex items-center gap-2.5 text-[1.125rem] font-semibold text-ink sm:text-[1.25rem]">
                  <Icon className="h-5 w-5 text-lav-600 shrink-0" />
                  {section.title}
                </h2>
                <div className="mt-3.5 space-y-3 text-[0.9375rem] leading-relaxed text-ink-2">
                  {section.body}
                </div>
              </div>
            );
          })}

          <div className="rounded-2xl border border-line bg-white p-6 shadow-xs sm:p-7">
            <h2 className="text-[1.125rem] font-semibold text-ink sm:text-[1.25rem]">
              7. Questions and Data Protection Contact
            </h2>
            <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">
              If you have any questions about this Privacy Policy, your data rights, or need assistance with your account, please reach out to our team through our{" "}
              <Link href="/contact" className="font-semibold text-lav-700 underline underline-offset-2">
                contact page
              </Link>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
