/** A display estimate only; the withdrawal transaction rechecks the live balance. */
export function withdrawableBalance(input: { balance: number; reserved: number; referral: number; known: boolean }): number {
  if (!input.known || ![input.balance, input.reserved, input.referral].every(value => Number.isSafeInteger(value) && value >= 0)) return 0;
  return Math.max(0, input.balance - input.reserved - input.referral);
}
