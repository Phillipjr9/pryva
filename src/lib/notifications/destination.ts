export function notificationDestination({ type, targetId }: { type: string; targetId?: string | null }) {
  if (targetId && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(targetId)) {
    if (type === "new_message") return `/admin/support/${targetId}`;
    if (type === "chat_reply") return `/dashboard/support/${targetId}`;
    if (["order_code", "order_delivery", "order_attention", "order_refund", "rental_expiry"].includes(type)) return `/dashboard/orders/${targetId}`;
  }
  return type === "order_refund" ? "/dashboard/wallet" : null;
}
