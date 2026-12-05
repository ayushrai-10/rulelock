// NOTE: Payment approval cutoffs are enforced separately in src/paymentApproval.js
export const OVERDRAFT_RESTRICTION_DAYS = 30;

export function isAccountRestricted(daysOverdrawn) {
  return daysOverdrawn >= OVERDRAFT_RESTRICTION_DAYS;
}
