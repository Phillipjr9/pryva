/**
 * Verification sales use 5SIM.net as the primary OTP provider.
 * Existing historical orders still use their stored provider for
 * delivery and refunds.
 */
export function otpRoute(): "fivesim" | "fleexa" {
  const env = process.env.OTP_SALES_ROUTE?.trim().toLowerCase();
  if (env === "fleexa" || env === "fivesim") return env;
  return "fivesim";
}
