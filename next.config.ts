import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Security headers live in src/proxy.ts (they must know whether the request
  // is inside an embedded preview, so they cannot be static here).
  poweredByHeader: false,
  // The console renders its own error boundary; keep the dev badge from
  // covering the sidebar footer in embedded previews.
  devIndicators: false,
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "0.0.0.0",
    "*.e2b.app",
    "**.e2b.app",
    "*.e2b.dev",
    "**.e2b.dev",
    "*.vercel.app",
    "**.vercel.app",
    "*.app.github.dev",
    "**.app.github.dev",
    "*.csb.app",
    "*.replit.dev",
    "**.replit.dev",
  ],
  images: {
    // Embedded development previews cannot always reach the image optimiser, so
    // only production builds resize and convert photos.
    unoptimized: process.env.NODE_ENV !== "production",
    remotePatterns: [
      { protocol: "https", hostname: "images.pexels.com", pathname: "/**" },
    ],
  },
};

export default nextConfig;
