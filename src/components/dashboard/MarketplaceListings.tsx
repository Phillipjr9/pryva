"use client";

import dynamic from "next/dynamic";

// Keep listing filters, supplier hooks and purchase forms out of the directory bundle.
export const MarketplaceListings = dynamic(() => import("./ServiceExplorer").then(module => module.ServiceExplorer), {
  loading: () => <p role="status">Loading listings…</p>,
});
