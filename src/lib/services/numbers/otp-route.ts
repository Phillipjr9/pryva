/**
 * Verification sales use 5SIM.net as the primary OTP provider.
 * Existing Bitcall and Fleexa orders still use their stored provider for
 * delivery and refunds, and Bitcall eSIMs are unaffected.
 */
export function otpRoute(): "fivesim" | "bitcall" | "fleexa" {
  return "fivesim";
}
