/** New sales only. Existing orders always use their stored provider and engine. */
export function otpRoute() {
  return process.env.OTP_SALES_ROUTE === "bitcall" ? "bitcall" : "fleexa";
}
