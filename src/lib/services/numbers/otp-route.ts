/**
 * New verification sales use Fleexa only while Bitcall OTP is paused.
 * Ignore old deployment overrides: an environment variable must not silently
 * resume sales. Existing Bitcall orders still use their stored provider for
 * delivery and refunds, and Bitcall eSIMs are unaffected.
 */
export function otpRoute(): "fleexa" | "bitcall" {
  return "fleexa";
}
