/**
 * Legacy statement formatter — duplicates the advertised APY string instead of
 * importing from src/rates.js.
 */
export function formatMonthlyStatement(balance) {
  return `Monthly Savings Statement — Current APY: 4.10% | Balance: $${balance.toFixed(2)}`;
}
