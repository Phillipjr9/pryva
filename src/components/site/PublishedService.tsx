"use client";
import { createContext, useContext, type ReactNode } from "react";
import { hiddenServices } from "@/lib/services/visibility";

const PublicVisibility = createContext<string[]>(hiddenServices([]));
export function PublicVisibilityProvider({ hidden, children }: { hidden: string[]; children: ReactNode }) {
  return <PublicVisibility.Provider value={hidden}>{children}</PublicVisibility.Provider>;
}
export function usePublicVisibility() { return useContext(PublicVisibility); }
export function PublishedService({ id, children }: { id: string; children: ReactNode }) {
  const hidden = usePublicVisibility();
  return hidden.includes(id === "email-otp" ? "email" : id) ? null : children;
}
