"use client";

import type { ComponentType, SVGProps } from "react";
import {
  Phone,
  Sim,
  Signal,
  User,
  MonitorPlay,
  Gamepad,
  Plus,
  Gift,
  Card,
  ShieldCheck,
  Megaphone,
  Globe,
  Layers,
  Calendar,
  Bell,
  Chat,
  Grid,
  Home,
  Inbox,
  Receipt,
  Settings,
  Sparkle,
  Star,
  Users,
  Wallet,
} from "@/components/icons";

/**
 * Icons for the dashboard's own destinations.
 *
 * These rows used to load generated 3D tiles from `/images/nav`, one PNG plus
 * three WebP derivatives per destination. They are now stroked glyphs from the
 * same 24×24 set as the buttons and headings around them, so the sidebar is one
 * visual family, ships no image bytes, and follows `currentColor` in dark mode.
 *
 * Nothing here reproduces a brand: these are Pryva's own pages. Third-party
 * products keep their real logos via `BrandIcon`.
 */
export type NavArt =
  | "numbers"
  | "esim"
  | "data"
  | "accounts"
  | "subscriptions"
  | "games"
  | "topups"
  | "gift-cards"
  | "prepaid"
  | "app-verification"
  | "social-promotion"
  | "proxies"
  | "bulk"
  | "scheduled"
  | "overview"
  | "orders"
  | "wallet"
  | "inbox"
  | "referrals"
  | "services"
  | "notifications"
  | "reviews"
  | "feedback"
  | "settings"
  | "support";

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/** One distinct glyph per destination — no row borrows another's. */
const NAV_GLYPHS: Record<NavArt, Glyph> = {
  "numbers": Phone,
  "esim": Sim,
  "data": Signal,
  "accounts": User,
  "subscriptions": MonitorPlay,
  "games": Gamepad,
  "topups": Plus,
  "gift-cards": Gift,
  "prepaid": Card,
  "app-verification": ShieldCheck,
  "social-promotion": Megaphone,
  "proxies": Globe,
  "bulk": Layers,
  "scheduled": Calendar,
  overview: Home,
  orders: Receipt,
  wallet: Wallet,
  inbox: Inbox,
  referrals: Users,
  services: Grid,
  notifications: Bell,
  reviews: Star,
  feedback: Sparkle,
  settings: Settings,
  support: Chat,
};

export const NAV_ART_LABELS: Record<NavArt, string> = {
  "numbers": "Virtual numbers & rentals",
  "esim": "eSIM data plans",
  "data": "Mobile data & airtime",
  "accounts": "Social & Digital Accounts",
  "subscriptions": "Digital subscriptions",
  "games": "Game keys & credits",
  "topups": "Top-ups & Telegram Stars",
  "gift-cards": "Gift cards & vouchers",
  "prepaid": "Prepaid cards",
  "app-verification": "SMS OTP verification",
  "social-promotion": "Social media boosts",
  "proxies": "Residential proxies",
  "bulk": "Bulk Orders",
  "scheduled": "Scheduled",
  overview: "Overview",
  orders: "Orders",
  wallet: "Wallet",
  inbox: "Temporary inbox",
  referrals: "Refer and earn",
  services: "All services",
  notifications: "Notifications",
  reviews: "Reviews",
  feedback: "Help us improve",
  settings: "Settings",
  support: "Support",
};

const sizeMap = { xs: 20, sm: 24, md: 32 } as const;

/**
 * Always decorative: every call site puts the destination's name next to the
 * icon, so a label here would read it twice.
 */
export function NavIcon({
  name,
  size = "xs",
  className = "",
}: {
  name: NavArt;
  size?: keyof typeof sizeMap;
  className?: string;
}) {
  const pixelSize = sizeMap[size];
  const Icon = NAV_GLYPHS[name];
  return <Icon width={pixelSize} height={pixelSize} className={`shrink-0 ${className}`} />;
}
