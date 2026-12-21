import { notFound } from "next/navigation";
import { DeliveryDesignPreview } from "./preview";
import { esimQrDataUrl } from "@/lib/services/esim/esim-qr";

/** A design-only sample: never available on production or preview deployments. */
export default async function DeliveryDesignPage() {
  if (process.env.NODE_ENV !== "development" || process.env.VERCEL_ENV) notFound();
  const sampleQr = await esimQrDataUrl("LPA:1$example.test$SAMPLE-CODE");
  return <DeliveryDesignPreview sampleQr={sampleQr} />;
}
