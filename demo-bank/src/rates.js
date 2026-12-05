export const SAVINGS_INTEREST_RATE = 4.10;

export function calculateAnnualInterest(balance) {
  return Number(((balance * SAVINGS_INTEREST_RATE) / 100).toFixed(2));
}
