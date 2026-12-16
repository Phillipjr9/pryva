import "server-only";
import { createHash } from "node:crypto";

export function supplierCatalogueKey(family: string, identity: string): string {
  return `supplier:${family}:v1:${createHash("sha256").update(identity).digest("hex").slice(0, 32)}`;
}
