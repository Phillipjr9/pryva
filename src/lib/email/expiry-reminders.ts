import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { expiryTemplate } from "./expiry-template";
import { canonicalSiteUrl } from "@/lib/platform/net";
import type { ResendPayload } from "./wallet-email-template";

// Only service end times. Never substitute a payment deadline, activation
// window, quote expiry or a duration calculated from the purchase date.
const eligible = sql`
  SELECT o.id, o.user_id, u.email, o.service, o.expires_at AS ends
  FROM orders o JOIN users u ON u.id=o.user_id
  WHERE u.email_verified_at IS NOT NULL AND u.deleted_at IS NULL AND u.suspended_at IS NULL
    AND o.refunded_at IS NULL AND o.expires_at > now()
    AND ((o.status='active' AND ((o.service='numbers' AND o.duration LIKE 'Rent%') OR (o.service='subscriptions' AND o.product_slug LIKE 'rent-%')))
      OR (o.service='esim' AND o.status IN ('active','delivered') AND
        (nullif(o.esim_activation_code,'') IS NOT NULL OR nullif(o.esim_install_url,'') IS NOT NULL)))
  UNION ALL
  SELECT o.id, o.user_id, u.email, o.service, min(s.expires_at) AS ends
  FROM orders o JOIN users u ON u.id=o.user_id JOIN proxy_slots s ON s.order_id=o.id
  WHERE u.email_verified_at IS NOT NULL AND u.deleted_at IS NULL AND u.suspended_at IS NULL
    AND o.service='proxies' AND o.status='active' AND o.refunded_at IS NULL
    AND s.status='active' AND s.expires_at > now()
  GROUP BY o.id, o.user_id, u.email, o.service`;

export async function queueExpiryReminders() {
  if (financialActionsUnavailable()) return;
  // Queue upcoming milestones ahead of time so regular outbox drains can
  // also pick them up between nightly runs. Skip missed early milestones.
  await db.execute(sql`
    WITH terms AS (${eligible})
    INSERT INTO wallet_email_outbox(user_id,order_id,event_kind,recipient,reminder_expiry,available_at,notification_due_at)
    SELECT t.user_id,t.id,m.kind,t.email,t.ends,now()+interval '10 years',greatest(now(),t.ends-m.lead_time)
    FROM terms t CROSS JOIN (VALUES ('expiry_3d',interval '72 hours'),('expiry_1d',interval '24 hours')) AS m(kind,lead_time)
    WHERE t.ends <= now()+interval '96 hours' AND (m.kind='expiry_1d' OR t.ends > now()+interval '48 hours')
    ORDER BY t.ends-m.lead_time ON CONFLICT DO NOTHING`);
}

// Recheck even when an earlier send attempt has a frozen payload.
export async function currentExpiry(id: string, token: string) {
  const rows = await db.execute(sql`
    WITH terms AS (${eligible})
    SELECT t.service, extract(epoch FROM t.ends)::double precision AS seconds
    FROM wallet_email_outbox j JOIN terms t ON t.id=j.order_id AND t.user_id=j.user_id
    WHERE j.id=${id} AND j.lock_token=${token} AND j.status='sending'
      AND j.recipient=t.email AND j.reminder_expiry=t.ends
      AND (j.event_kind='expiry_1d' OR t.ends > now()+interval '24 hours')`);
  return rows.rows[0] as { service: string; seconds: number } | undefined;
}

export function expiryEmail(term: { service: string; seconds: number }, orderId: string, recipient: string, from: string): ResendPayload {
  return expiryTemplate(term, orderId, recipient, from, canonicalSiteUrl());
}
