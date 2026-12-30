"use client";

import { useState } from "react";
import { PaystackTopUpFlow } from "@/components/dashboard/PaystackTopUpFlow";

export function AddMoneyButton({
  balance,
  userId,
  testMode = false,
  className,
}: {
  balance: number;
  userId: string;
  testMode?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white !px-4 text-[0.8125rem] font-bold !text-slate-900 shadow-md transition hover:bg-lav-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        }
        data-theme-ignore
      >
        <span aria-hidden="true" className="text-base leading-none">
          +
        </span>{" "}
        Add money
      </button>
      {open && (
        <PaystackTopUpFlow
          balance={balance}
          userId={userId}
          testMode={testMode}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
