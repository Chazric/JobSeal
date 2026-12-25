import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { canGenerateReport, FREE_REPORTS_PER_MONTH, isProActive, monthKey, OFFLINE_GRACE_MS, type Entitlement } from '../core/plan';
import { getInstallId, noteReportGenerated, reportsUsedThisMonth } from '../data/billing';

const ent = (p: Partial<Entitlement>): Entitlement => ({ pro: true, status: 'active', plan: 'month', currentPeriodEnd: 1_000_000, cancelAtPeriodEnd: false, checkedAt: 0, ...p });

describe('plan', () => {
  it('pro stays active offline only until period end + grace', () => {
    expect(isProActive(null)).toBe(false);
    expect(isProActive(ent({ pro: false }), 0)).toBe(false);
    expect(isProActive(ent({}), 1_000_000 + OFFLINE_GRACE_MS)).toBe(true);
    expect(isProActive(ent({}), 1_000_001 + OFFLINE_GRACE_MS)).toBe(false);
  });

  it('free plan allows 10 reports a month', () => {
    expect(canGenerateReport(false, FREE_REPORTS_PER_MONTH - 1)).toBe(true);
    expect(canGenerateReport(false, FREE_REPORTS_PER_MONTH)).toBe(false);
    expect(canGenerateReport(true, 999)).toBe(true);
    expect(monthKey(new Date(2026, 0, 31).getTime())).toBe('2026-01');
  });

  it('counts report usage per month and keeps a stable install id', async () => {
    const oct = new Date(2026, 9, 15).getTime();
    const nov = new Date(2026, 10, 1).getTime();
    expect(await reportsUsedThisMonth(oct)).toBe(0);
    await noteReportGenerated(oct);
    await noteReportGenerated(oct);
    expect(await reportsUsedThisMonth(oct)).toBe(2);
    expect(await reportsUsedThisMonth(nov)).toBe(0);
    const id = await getInstallId();
    expect(id).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(await getInstallId()).toBe(id);
  });
});
