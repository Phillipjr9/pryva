/**
 * Verification sales use 5SIM.net as the primary OTP provider.
 * Existing Bitcall and Fleexa orders still use their stored provider for
 * delivery and refunds, and Bitcall eSIMs are unaffected.
 */
export function otpRoute(): "fivesim" | "bitcall" | "fleexa" {
  const env = process.env.OTP_SALES_ROUTE?.trim().toLowerCase();
  if (env === "fleexa" || env === "bitcall" || env === "fivesim") return env;
  return "fivesim";
}
