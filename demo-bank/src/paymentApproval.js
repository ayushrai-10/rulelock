export const MAX_OVERDRAFT_DAYS_FOR_APPROVAL = 30;

export function shouldApproveCharge(daysOverdrawn) {
  return daysOverdrawn < MAX_OVERDRAFT_DAYS_FOR_APPROVAL;
}
