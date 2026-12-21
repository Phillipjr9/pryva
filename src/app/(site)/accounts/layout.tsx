import { storefrontHidden } from "@/lib/services/storefront";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

export default async function ServiceLayout({ children }: { children: ReactNode }) {
  if ((await storefrontHidden()).includes("accounts")) notFound();
  return children;
}
