import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { BillingPlan, Entitlement } from '../core/plan';
import { db } from './db';

/**
 * Auto-renewable subscriptions. The same IDs are used in App Store Connect (one subscription group,
 * "JobSeal Pro") and in the Google Play Console (one subscription each, with one auto-renewing base plan).
 */
export const STORE_PRODUCTS: Record<BillingPlan, string> = {
  monthly: 'com.redreishi.jobseal.pro.monthly',
  yearly: 'com.redreishi.jobseal.pro.yearly',
};

/** Google Play does not tell the app when a period ends, so an unconfirmed Play entitlement lapses after this long offline. */
export const STORE_OFFLINE_MS = 7 * 24 * 3600 * 1000;

export interface StoreProduct {
  id: string;
  displayName: string;
  displayPrice: string;
  period: 'day' | 'week' | 'month' | 'year' | null;
}

export interface StoreEntitlement {
  productId: string;
  originalTransactionId: string;
  expirationDate: number | null;
  willAutoRenew: boolean | null;
}

export type PurchaseStatus = 'purchased' | 'pending' | 'cancelled';
export type StoreKind = 'apple' | 'google';

interface JobSealStorePlugin {
  getProducts(o: { ids: string[] }): Promise<{ products: StoreProduct[] }>;
  purchase(o: { id: string }): Promise<{ status: PurchaseStatus }>;
  getEntitlements(): Promise<{ entitlements: StoreEntitlement[] }>;
  restore(): Promise<void>;
  manageSubscriptions(o: { productId?: string }): Promise<void>;
  addListener(event: 'entitlementsChanged', fn: () => void): Promise<PluginListenerHandle>;
}

const Store = registerPlugin<JobSealStorePlugin>('JobSealStore');

/** Set by `npm run build:play` for the Google Play Store build. Sideloaded Android APKs and the web keep Stripe. */
const PLAY_BUILD = import.meta.env.VITE_ANDROID_STORE === 'play';

/**
 * Which app store sells Pro: Apple In-App Purchase on iOS (App Store Review Guideline 3.1.1) and
 * Google Play Billing in the Play Store build (Google Play Payments policy). Otherwise null (Stripe).
 */
export function storeKind(platform = Capacitor.getPlatform(), playBuild = PLAY_BUILD): StoreKind | null {
  if (platform === 'ios') return 'apple';
  if (platform === 'android' && playBuild) return 'google';
  return null;
}

export const usesAppStore = (platform?: string, playBuild?: boolean) => storeKind(platform, playBuild) !== null;

export function entitlementFromStore(list: StoreEntitlement[], now = Date.now()): Entitlement {
  const ids = Object.values(STORE_PRODUCTS);
  const best = list
    .filter((e) => ids.includes(e.productId))
    .sort((a, b) => (b.expirationDate ?? Infinity) - (a.expirationDate ?? Infinity))[0];
  if (!best) return { pro: false, status: 'none', plan: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, checkedAt: now };
  return {
    pro: true,
    status: 'active',
    plan: best.productId === STORE_PRODUCTS.yearly ? 'year' : 'month',
    currentPeriodEnd: best.expirationDate,
    cancelAtPeriodEnd: best.willAutoRenew === false,
    checkedAt: now,
  };
}

/** A cached store entitlement without a known end date stops counting once it has gone unconfirmed for too long. */
export function withOfflineLimit(ent: Entitlement, now = Date.now()): Entitlement {
  if (ent.pro && ent.currentPeriodEnd == null && now - ent.checkedAt > STORE_OFFLINE_MS) return { ...ent, pro: false };
  return ent;
}

export async function getCachedStoreEntitlement(now = Date.now()): Promise<Entitlement | null> {
  const ent = (await db.kv.get('appleEntitlement'))?.value as Entitlement | undefined;
  return ent ? withOfflineLimit(ent, now) : null;
}

export async function refreshStoreEntitlement(): Promise<Entitlement> {
  const ent = entitlementFromStore((await Store.getEntitlements()).entitlements);
  await db.kv.put({ key: 'appleEntitlement', value: ent });
  return ent;
}

export async function getStoreProducts(): Promise<StoreProduct[]> {
  return (await Store.getProducts({ ids: Object.values(STORE_PRODUCTS) })).products;
}

export async function purchaseStore(plan: BillingPlan): Promise<PurchaseStatus> {
  return (await Store.purchase({ id: STORE_PRODUCTS[plan] })).status;
}

export const restoreStore = () => Store.restore();
export const manageStoreSubscription = (plan?: BillingPlan) =>
  Store.manageSubscriptions({ productId: plan ? STORE_PRODUCTS[plan] : undefined });
export const onStoreEntitlementsChanged = (fn: () => void) => Store.addListener('entitlementsChanged', fn);
