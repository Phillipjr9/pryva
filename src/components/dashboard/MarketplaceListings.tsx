"use client";

import dynamic from "next/dynamic";

// Keep listing filters, supplier hooks and purchase forms out of the directory bundle.
export const MarketplaceListings = dynamic(() => import("./ServiceExplorer").then(module => module.ServiceExplorer), {
  loading: () => (
    <div className="my-4 space-y-4" role="status">
      <div className="flex items-center gap-2 text-sm font-semibold text-lav-800">
        <span className="inline-block size-4 animate-spin rounded-full border-2 border-lav-300 border-t-lav-700" aria-hidden="true" />
        <span>Loading listings…</span>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-pulse" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-44 rounded-2xl border border-line bg-white/60 p-4" />
        ))}
      </div>
    </div>
  ),
});
