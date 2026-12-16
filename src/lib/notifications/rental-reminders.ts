import { sql } from "drizzle-orm";
import { db } from "@/db";

export async function remindExpiringRentals() {
  await db.execute(sql`
    INSERT INTO notifications(user_id,target_id,event_key,type,title,message)
    SELECT user_id,id,'expiry:' || id::text || ':' || extract(epoch FROM expires_at)::text,
      'rental_expiry','Number rental ending soon','Check the end time on your order.'
    FROM orders WHERE service='numbers' AND status='active' AND refunded_at IS NULL
      AND duration LIKE 'Rent%' AND expires_at > now() AND expires_at <= now() + interval '26 hours'
    ON CONFLICT (user_id,event_key) DO NOTHING
  `);
}
