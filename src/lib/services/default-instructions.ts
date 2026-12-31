import type { OrderServiceTag } from "@/lib/services/registry";

type Guide = { title: string; steps: readonly string[] };
export const guides = {
  accounts: { title: "Sign in to your account", steps: [
    "Each line is one account. Copy one line at a time and check the listing for the order of the fields. Do not paste the entire line into the password box.",
    "Open the platform’s official app or website and choose Sign in, not Create account. Enter the supplied username, email, or UID and password in their separate fields, exactly as provided.",
    "If two-factor authentication (2FA) is requested (e.g. for Facebook, Instagram, or Google), copy your 2FA Secret Key and generate your live 6-digit login code via the 2FA Code Generator button on your order or an authenticator.",
    "If the field order is unclear, a login fails or you’re asked for verification you don’t control, stop and contact support. Never share secret login codes or passwords.",
    "For an account transferred to you, follow the platform’s rules to update the password and recovery details and enable your own two-factor authentication. Do not change a shared account’s settings.",
  ] },
  numbers: { title: "Receive your verification code", steps: [
    "Copy the assigned phone number from this order. In the app you selected, choose the matching country and enter the number. Don’t enter the country code twice.",
    "Request an SMS in that app. Return to this order and wait for the verification code before the timer ends.",
    "Enter the code only in the app that requested it. This number is temporary; don’t use it for long-term account recovery.",
  ] },
  rental: { title: "Use your rented number", steps: [
    "Copy the assigned number and check the rental expiry on this order.",
    "Enter it in the supported app with the correct country code and request an SMS. Return to this order to check for the code.",
    "Before the rental ends, remove the number from any recovery settings. Access is not guaranteed after expiry.",
  ] },
  "email-otp": { title: "Check your temporary inbox", steps: [
    "Copy the assigned email address while it is active and enter it in the service requesting verification.",
    "Request the email, then return to the inbox for the message. Use the code only on the site that requested it.",
    "Do not use a temporary address for password recovery or sensitive messages.",
  ] },
  esim: { title: "Install your eSIM", steps: [
    "Open the order on Wi-Fi. Confirm the phone is unlocked and supports eSIM. Check when the plan starts before installing; some plans start immediately.",
    "On iPhone, go to Settings → Cellular or Mobile Service → Add eSIM. On Android, look for Add eSIM under SIM manager or Network & internet.",
    "Scan the order QR code from another screen, or use the installation option provided. Keep the profile private; it may install only once.",
    "At your destination, select the eSIM for mobile data. Enable roaming on that line only if the plan requires it. If setup fails, don’t delete the profile; contact support.",
  ] },
  proxies: { title: "Connect your proxy", steps: [
    "Open Your proxy slots and match the order reference. Choose Extract credentials when ready to activate a slot, or Reveal credentials for an active slot.",
    "In your app’s proxy settings, select the protocol purchased (HTTP/HTTPS or SOCKS5). Enter the host, port, username and password in the matching fields.",
    "Save and test the connection. If it fails, check the protocol and slot expiry. Turn off the proxy when finished.",
  ] },
  social: { title: "Track your promotion", steps: [
    "Check the target link and quantity on your order. Delivery goes to that target automatically; there is no code to redeem.",
    "Keep the target accessible and avoid renaming, deleting or making it private while delivery is underway.",
    "Compare order progress with the target. If the completed quantity looks wrong, report the reference rather than placing a duplicate order.",
  ] },
  stars: { title: "Find your Telegram Stars", steps: [
    "Open Telegram on the recipient account. If this was a gift, ask the recipient to check their account.",
    "Go to Settings → My Stars and check the balance and transaction history. The Stars are credited directly; no code is needed.",
    "Choose a supported purchase in Telegram and select Stars at checkout. If the credit is missing, check the username before contacting support.",
  ] },
  topup: { title: "Check your top-up", steps: [
    "Open the official app or game and sign in to the recipient account. Check the player ID, region and server where applicable.",
    "Refresh the wallet, inventory or in-game mailbox. Claim the item if prompted. A direct credit does not need a redemption code.",
    "If the credit is missing, check transaction history and contact support before paying again. Never send a password or one-time code to support.",
  ] },
  subscriptions: { title: "Check your subscription", steps: [
    "Sign in to the official service with the account used for the purchase.",
    "If an activation code was supplied, use the service’s Redeem option. Otherwise check your membership or billing settings for the updated plan.",
    "Confirm the plan and expiry date before starting another subscription.",
  ] },
  "gift-cards": { title: "Redeem your code", steps: [
    "Open the order and copy the delivered code, not the order reference. Check the product, platform, region and expiry before redemption.",
    "Sign in to the intended account on the issuer’s official app or store. Choose Redeem code or Activate product, enter the code and review the item before confirming.",
    "Check your balance, library or purchase history. If the code is rejected, keep it private and report the error without sending the code.",
  ] },
  wallet: { title: "Check your wallet", steps: [
    "Open your wallet to review your balance and transaction history.",
    "Keep your payment reference and contact support if a transaction needs review.",
  ] },
  data: { title: "Use your mobile data", steps: [
    "Check the recipient number and network, then look for the network’s confirmation message or check your bundle balance in its app.",
    "Select the credited SIM for mobile data. Turn on mobile data and turn off Wi-Fi briefly to test the connection.",
    "Check the bundle’s validity and any app or time restrictions if the balance appears but data is not working.",
  ] },
  airtime: { title: "Check your airtime", steps: [
    "Confirm the recipient number and network on your purchase.",
    "Check the network’s confirmation message or airtime balance in its official app. Airtime is not automatically a data plan.",
    "If the credit is missing, contact support with the reference before buying again.",
  ] },
} satisfies Record<OrderServiceTag | "rental" | "stars" | "topup" | "wallet", Guide>;

export type GuideKey = keyof typeof guides;

export function orderGuide(order: {
  service: OrderServiceTag; productSlug: string; status: string; refundedAt: Date | null;
}): GuideKey | null {
  if (order.refundedAt || !["active", "delivered"].includes(order.status)) return null;
  if (order.service === "numbers" && order.productSlug.startsWith("rent-")) return "rental";
  if (order.service === "subscriptions") {
    if (order.productSlug === "telegram-stars") return "stars";
    if (["direct-topup", "login-topup"].includes(order.productSlug)) return "topup";
  }
  return order.service;
}
