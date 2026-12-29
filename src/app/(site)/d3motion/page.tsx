import type { Metadata } from "next";
import { D3MotionShowcase } from "@/components/d3motion/D3MotionShowcase";

export const metadata: Metadata = {
  title: "D3motion Updated — Interactive UI Motion & Render Grid | PryvaLogs",
  description:
    "Explore the D3motion interactive widgets, animated product flows, and deterministic 1440x1080 canvas render engine.",
};

export default function D3MotionPage() {
  return (
    <main className="min-h-screen bg-[#f8f6f1] dark:bg-[#120c1e] text-ink transition-colors pb-16">
      <D3MotionShowcase />
    </main>
  );
}
