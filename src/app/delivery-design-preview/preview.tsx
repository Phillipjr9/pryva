"use client";

import { useState } from "react";
import { OrderActions } from "@/components/dashboard/OrderActions";
import { EsimProfile } from "@/app/dashboard/orders/[id]/EsimProfile";
import { CredentialList } from "@/app/dashboard/orders/[id]/CredentialList";
import { BrandLockup } from "@/components/brand/BrandLockup";

type Example = "verification" | "rental" | "accounts" | "esim" | "proxies" | "social" | "codes";
const examples: { id: Example; label: string; name: string; service: string; status: string; description: string }[] = [
  { id: "verification", label: "Verification", name: "WhatsApp verification", service: "numbers", status: "delivered", description: "Your number and code are together, ready to copy." },
  { id: "rental", label: "Number rentals", name: "Virtual number rental", service: "numbers", status: "active", description: "Your rental number and messages remain easy to find." },
  { id: "accounts", label: "Accounts", name: "Social account", service: "accounts", status: "delivered", description: "Account details stay together in the delivery card." },
  { id: "esim", label: "eSIM", name: "Travel eSIM", service: "esim", status: "delivered", description: "Activation details and installation steps in one place." },
  { id: "proxies", label: "Proxies", name: "Residential proxy", service: "proxies", status: "active", description: "A direct path to your private proxy slots." },
  { id: "social", label: "Promotions", name: "Social promotion", service: "social", status: "active", description: "Delivery progress is visible alongside the order." },
  { id: "codes", label: "Digital codes", name: "Digital code", service: "gift-cards", status: "delivered", description: "A delivered code is ready to copy, with the order details beside it." },
];

export function DeliveryDesignPreview({ sampleQr = null }: { sampleQr?: string | null }) {
  const [selected, setSelected] = useState<Example>("verification");
  const example = examples.find(item => item.id === selected)!;
  return <main className="min-h-screen bg-[#f8f6f1] text-ink">
    <div className="border-b border-line bg-white/90 px-4 py-4 sm:px-8"><div className="mx-auto flex max-w-6xl items-center justify-between gap-3"><BrandLockup /><span className="rounded-full bg-lav-50 px-3 py-1.5 text-xs font-semibold text-lav-700">Design preview</span></div></div>
    <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10">
      <div className="max-w-2xl"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-lav-700">One consistent experience</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Your service, ready to use.</h1><p className="mt-2 text-sm leading-relaxed text-ink-2">Choose a service to see how its delivery page looks. All details below are examples, not real orders or credentials.</p></div>
      <div role="group" aria-label="Choose a service example" className="mt-6 flex flex-wrap gap-2">{examples.map(item => <button key={item.id} type="button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)} className={`min-h-11 rounded-full border px-4 text-xs font-semibold transition-colors ${selected === item.id ? "border-lav-700 bg-lav-700 text-white" : "border-line bg-white text-ink-2 hover:border-lav-300"}`}>{item.label}</button>)}</div>
      <div className="mt-7 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold text-ink-3">SAMPLE ORDER · PRY-EXAMPLE</p><h2 className="mt-1 text-xl font-semibold">{example.name}</h2><p className="mt-1 text-sm text-ink-2">{example.description}</p></div><span className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-2">Example only</span></div>
      <div className="mt-5 grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <OrderActions key={selected} orderId="sample-only" status={example.status} expiresAt={null} amount={1000} referenceCode={selected === "verification" || selected === "rental" ? "+234 800 000 0000" : selected === "codes" ? "SAMPLE-CODE-ONLY" : null} otpCode={selected === "verification" ? "123456" : null} service={example.service} initialNow={0} progress={selected === "social" ? "Delivery is under way. Check the latest status in your order." : null}>
            {selected === "accounts" ? <CredentialList accounts={["example-user@example.test:sample-password"]} /> : selected === "esim" ? <EsimProfile orderId="sample-only" qrDataUrl={sampleQr} activationCode="LPA:1$example.test$SAMPLE-CODE" installUrl={null} iccid={null} pending={false} /> : null}
          </OrderActions>
          <section className="rounded-[1.5rem] border border-lav-200 bg-lav-50 p-5"><h3 className="text-sm font-semibold text-lav-800">How to use your purchase</h3><p className="mt-2 text-sm leading-relaxed text-ink-2">Your service-specific instructions appear here, followed by a link to get help with this order.</p></section>
        </div>
        <aside className="min-w-0 rounded-[1.5rem] border border-line bg-white p-5"><h3 className="text-base font-semibold">Order information</h3><dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 text-sm lg:grid-cols-1"><div><dt className="text-xs text-ink-3">Product</dt><dd className="mt-1 font-medium">{example.name}</dd></div><div><dt className="text-xs text-ink-3">Status</dt><dd className="mt-1 font-medium capitalize">{example.status}</dd></div><div><dt className="text-xs text-ink-3">Reference</dt><dd className="mt-1 break-all font-medium">PRY-EXAMPLE</dd></div><div><dt className="text-xs text-ink-3">Amount</dt><dd className="mt-1 font-medium">Example only</dd></div></dl><p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-ink-3">Real order pages show their own status, receipt, timeline and support options.</p></aside>
      </div>
    </div>
  </main>;
}
