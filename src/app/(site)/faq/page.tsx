import { Metadata } from "next";
import Link from "next/link";
import { Accordion, AccordionItem } from "@/components/ui/Accordion";

export const metadata: Metadata = {
  title: "FAQ",
  description: "Frequently asked questions about PryvaLogs services.",
};

const faqCategories = [
  {
    title: "General & Getting Started",
    questions: [
      {
        q: "What is PryvaLogs?",
        a: "PryvaLogs is Nigeria's digital services platform providing instant access to SMS verification numbers, social and digital accounts, international eSIM data, residential proxies, and email OTP services — all priced in Naira and delivered automatically to your dashboard.",
      },
      {
        q: "How does automatic instant delivery work?",
        a: "All orders are processed instantly by automated systems. As soon as you complete checkout, your digital account credentials, active phone numbers, eSIM activation QR codes, or proxy endpoints appear in your dashboard within seconds.",
      },
      {
        q: "Do I need a dollar card to use PryvaLogs?",
        a: "No foreign currency or dollar cards are required. All prices are fixed in Nigerian Naira (₦), and you can fund your wallet directly using local bank transfers, debit cards, or standard checkout methods.",
      },
      {
        q: "How do I create and secure my account?",
        a: "Click 'Get started' or 'Sign up', provide your name, email address, and choose a strong password. You can also enable two-factor authentication (2FA) and passkeys inside Settings for enhanced security.",
      },
      {
        q: "How does the referral program work?",
        a: "Every registered user gets a personal invite link. When friends or colleagues sign up through your link and fund their wallet or make purchases, you earn commission credited directly to your PryvaLogs wallet balance.",
      },
    ],
  },
  {
    title: "Virtual Numbers & SMS Verification",
    questions: [
      {
        q: "How quickly do I receive verification SMS codes?",
        a: "When you purchase a virtual number, your order page continuously listens for incoming SMS codes. Most verification messages arrive within 10 to 60 seconds depending on the destination service.",
      },
      {
        q: "What is the difference between single verification and number rentals?",
        a: "A single verification number is active for a 20-minute delivery window to receive one one-time password (OTP). A rental number keeps the exact same phone number dedicated to you for 30 or 90 days, allowing you to receive multiple codes over time.",
      },
      {
        q: "What happens if a verification code does not arrive?",
        a: "If the countdown timer expires without a code being received, the order is marked as failed or cancelled, and your wallet balance is automatically refunded or eligible for instant support reconciliation.",
      },
      {
        q: "Which platforms and countries are supported for virtual numbers?",
        a: "PryvaLogs supports hundreds of global platforms including WhatsApp, Telegram, Google, OpenAI, TikTok, Instagram, Twitter/X, Steam, Netflix, and banks, covering over 100+ countries worldwide.",
      },
      {
        q: "Can I receive voice calls on virtual numbers?",
        a: "Virtual numbers are specifically provisioned for SMS text verification codes. They do not support inbound or outbound audio voice calls.",
      },
    ],
  },
  {
    title: "Social & Digital Accounts",
    questions: [
      {
        q: "How are social and digital accounts delivered?",
        a: "Account credentials (usernames, email logins, passwords, and 2FA recovery keys where applicable) are delivered immediately to your order receipt and Dashboard under Orders as soon as payment is confirmed.",
      },
      {
        q: "How do I get my 2FA verification code for Facebook or other accounts?",
        a: "When your account includes a 2FA Secret Key (such as for Facebook, Instagram, Gmail, or X), copy the secret key and paste it into https://2fa.run or https://2fa.live (or use the built-in 2FA Code Generator on your order page) to instantly generate your live 6-digit login verification code.",
      },
      {
        q: "Are accounts pre-warmed and ready to use?",
        a: "Yes. Available accounts are aged and formatted according to their catalog specifications (e.g. aged accounts, verified profiles, or developer seats).",
      },
      {
        q: "What should I do immediately after receiving my account credentials?",
        a: "Log in promptly using clean network conditions (or matching residential proxies), verify access, and update the recovery email and password to secure ownership.",
      },
      {
        q: "What is the replacement warranty for accounts?",
        a: "Each account listing specifies its warranty window (typically 24 to 72 hours). If you receive invalid credentials upon initial delivery, contact support immediately with your order reference for a prompt replacement or refund.",
      },
    ],
  },
  {
    title: "eSIM & International Data",
    questions: [
      {
        q: "How do I activate and install my eSIM?",
        a: "After purchasing an eSIM plan from Services → eSIM, you will immediately receive an installation QR code and manual activation code both in your dashboard and via email. Open your phone's cellular settings, select 'Add eSIM' or 'Add Cellular Plan', and scan the QR code.",
      },
      {
        q: "Which phones support eSIM?",
        a: "Most modern smartphones support eSIM, including iPhone XS and newer, Google Pixel 3 and newer, Samsung Galaxy S20/S21/S22/S23/S24 series, and select iPads and smartwatches. Ensure your device is carrier-unlocked.",
      },
      {
        q: "Can I keep my WhatsApp and regular phone number active while using an eSIM?",
        a: "Yes. An eSIM is data-only: it does not move your phone number, it adds a second high-speed data connection while your primary physical SIM keeps handling normal calls, SMS, and WhatsApp without interruption.",
      },
      {
        q: "When does the eSIM data validity period start?",
        a: "The validity period (e.g., 7 days, 15 days, or 30 days) begins automatically when the eSIM first connects to a supported cellular network in the destination country.",
      },
    ],
  },
  {
    title: "Residential Proxies & Email OTP",
    questions: [
      {
        q: "What are residential proxies and how do I connect to them?",
        a: "Residential proxies route your internet traffic through real consumer IP addresses in specific countries or cities. Your dashboard generates host, port, username, and password credentials that you can plug into anti-detect browsers, scripts, or network tools.",
      },
      {
        q: "How does the temporary email OTP service work?",
        a: "Email OTP provides disposable and private email addresses to receive email verification links and verification codes without exposing your personal inbox.",
      },
    ],
  },
  {
    title: "Payments, Wallet & Refunds",
    questions: [
      {
        q: "How do I fund my wallet?",
        a: "Navigate to Dashboard → Wallet, enter the amount you wish to top up, and choose your preferred checkout method (such as instant bank transfer or debit card). Your balance updates immediately upon payment confirmation.",
      },
      {
        q: "Can I withdraw unused funds back to my bank account?",
        a: "Yes. You can request a payout anytime from Dashboard → Wallet → Withdraw. Payouts are transferred directly to your verified Nigerian bank account.",
      },
      {
        q: "Do wallet balances or account credits expire?",
        a: "No. Your wallet balance never expires. You can keep funds in your wallet and use them whenever you need numbers, data, proxies, or accounts.",
      },
      {
        q: "How do refunds work if a service cannot be fulfilled?",
        a: "If a virtual number does not receive a code, or an automated service cannot be provisioned by the provider, the cost is automatically credited back to your wallet balance without penalty.",
      },
    ],
  },
];

export const dynamic = "force-dynamic";
export default async function FAQPage() {
  return (
    <div className="min-h-screen bg-cream">
      {/* Hero */}
      <section className="py-16">
        <div className="shell text-center">
          <h1 className="text-[2.5rem] font-medium tracking-tight text-ink sm:text-[3rem]">
            Frequently Asked Questions
          </h1>
          <p className="mt-4 text-[1.125rem] text-ink-2 max-w-2xl mx-auto">
            Find answers to common questions about PryvaLogs and our services.
          </p>
        </div>
      </section>

      {/* FAQ Content */}
      <section className="pb-16">
        <div className="shell max-w-3xl">
          <div className="space-y-8">
            {faqCategories.map((category) => (
              <div key={category.title}>
                <h2 className="text-[1.5rem] font-semibold text-ink mb-4">
                  {category.title}
                </h2>
                <Accordion>
                  {category.questions.map((faq, index) => (
                    <AccordionItem key={index} title={faq.q}>
                      {faq.a}
                    </AccordionItem>
                  ))}
                </Accordion>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact CTA */}
      <section className="pb-16">
        <div className="shell">
          <div className="max-w-2xl mx-auto rounded-2xl border border-line bg-white p-8 text-center">
            <h2 className="text-[1.5rem] font-semibold text-ink mb-3">
              Still have questions?
            </h2>
            <p className="text-[0.9375rem] text-ink-2 mb-6">
              Can&apos;t find what you&apos;re looking for? Our support team is here to help.
            </p>
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 rounded-xl bg-lav-700 px-6 py-3 text-[0.9375rem] font-semibold text-white hover:bg-lav-800"
            >
              Contact Support
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
