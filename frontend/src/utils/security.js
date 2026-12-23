// Security still to come from a resident: what was agreed less what was received. Nothing once it is settled.
export const securityToCome = (deposit) =>
  deposit && deposit.status !== 'SETTLED' ? Math.max(0, (deposit.agreedAmount || deposit.amount) - deposit.amount) : 0
