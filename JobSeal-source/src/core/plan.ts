export const FREE_REPORTS_PER_MONTH = 10;
/** How long a cached Pro entitlement stays valid past its period end while offline. */
export const OFFLINE_GRACE_MS = 3 * 24 * 3600 * 1000;

export type BillingPlan = 'monthly' | 'yearly';

export interface Entitlement {
  pro: boolean;
  status: string;
  plan: 'month' | 'year' | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  checkedAt: number;
}

export function isProActive(ent: Entitlement | null | undefined, now = Date.now()): boolean {
  if (!ent?.pro) return false;
  return ent.currentPeriodEnd == null || now <= ent.currentPeriodEnd + OFFLINE_GRACE_MS;
}

export function monthKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function canGenerateReport(pro: boolean, usedThisMonth: number): boolean {
  return pro || usedThisMonth < FREE_REPORTS_PER_MONTH;
}
