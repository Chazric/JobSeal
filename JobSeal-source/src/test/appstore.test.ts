import { describe, expect, it } from 'vitest';
import { STORE_OFFLINE_MS, STORE_PRODUCTS, entitlementFromStore, storeKind, usesAppStore, withOfflineLimit } from '../data/appstore';
import { isProActive } from '../core/plan';

const e = (productId: string, expirationDate: number | null, willAutoRenew: boolean | null = true) =>
  ({ productId, originalTransactionId: '1', expirationDate, willAutoRenew });

describe('App store entitlements', () => {
  it('uses Apple IAP on iOS and Google Play Billing only in the Play build', () => {
    expect(storeKind('ios', false)).toBe('apple');
    expect(storeKind('android', true)).toBe('google');
    expect(storeKind('android', false)).toBe(null);
    expect(storeKind('web', true)).toBe(null);
    expect(usesAppStore('ios')).toBe(true);
    expect(usesAppStore('android', false)).toBe(false);
    expect(usesAppStore('web', false)).toBe(false);
  });

  it('no verified subscription means free', () => {
    const ent = entitlementFromStore([], 5);
    expect(ent.pro).toBe(false);
    expect(isProActive(ent)).toBe(false);
    expect(entitlementFromStore([e('com.other.app.sub', 99)]).pro).toBe(false);
  });

  it('picks the subscription that runs longest and maps plan + renewal', () => {
    const ent = entitlementFromStore([e(STORE_PRODUCTS.monthly, 1_000), e(STORE_PRODUCTS.yearly, 9_000, false)], 5);
    expect(ent).toMatchObject({ pro: true, plan: 'year', currentPeriodEnd: 9_000, cancelAtPeriodEnd: true, checkedAt: 5 });
    expect(isProActive(ent, 8_000)).toBe(true);
  });

  it('Google Play entitlements (no end date) lapse after a week unconfirmed offline', () => {
    const ent = entitlementFromStore([e(STORE_PRODUCTS.monthly, null, true)], 0);
    expect(ent).toMatchObject({ pro: true, plan: 'month', currentPeriodEnd: null, cancelAtPeriodEnd: false });
    expect(isProActive(withOfflineLimit(ent, STORE_OFFLINE_MS - 1))).toBe(true);
    expect(isProActive(withOfflineLimit(ent, STORE_OFFLINE_MS + 1))).toBe(false);
    const apple = entitlementFromStore([e(STORE_PRODUCTS.yearly, 10 * STORE_OFFLINE_MS)], 0);
    expect(withOfflineLimit(apple, 2 * STORE_OFFLINE_MS).pro).toBe(true);
  });
});
