import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { newId } from '../core/hash';
import { monthKey, type BillingPlan, type Entitlement } from '../core/plan';
import { db } from './db';

export const BILLING_URL: string = (import.meta.env.VITE_BILLING_URL ?? '').replace(/\/+$/, '');
export const billingAvailable = () => BILLING_URL !== '';

export class BillingError extends Error {}

export interface PriceInfo {
  id: BillingPlan;
  amount: number;
  currency: string;
  interval: string | null;
}

const kvGet = async <T>(key: string): Promise<T | null> => ((await db.kv.get(key))?.value as T) ?? null;
const kvSet = (key: string, value: unknown) => db.kv.put({ key, value });

export async function getInstallId(): Promise<string> {
  const id = await kvGet<string>('installId');
  if (id) return id;
  const fresh = newId();
  await kvSet('installId', fresh);
  return fresh;
}

export const getLicense = () => kvGet<string>('license');
export const getCachedEntitlement = () => kvGet<Entitlement>('entitlement');

async function api<T>(path: string, init: RequestInit = {}, license?: string | null): Promise<T> {
  if (!billingAvailable()) throw new BillingError('billing_unavailable');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  let res: Response;
  try {
    res = await fetch(BILLING_URL + path, {
      ...init,
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(license ? { Authorization: `Bearer ${license}` } : {}) },
    });
  } catch {
    throw new BillingError('offline');
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new BillingError(body.error || `http_${res.status}`);
  return body;
}

export async function openUrl(url: string) {
  if (Capacitor.isNativePlatform()) await Browser.open({ url });
  else window.open(url, '_blank', 'noopener');
}

export async function getPrices(): Promise<PriceInfo[]> {
  return (await api<{ plans: PriceInfo[] }>('/api/plans')).plans;
}

export async function startCheckout(plan: BillingPlan): Promise<void> {
  const r = await api<{ url: string; license: string }>('/api/checkout', {
    method: 'POST',
    body: JSON.stringify({ installId: await getInstallId(), plan, license: await getLicense() }),
  });
  await kvSet('license', r.license);
  await openUrl(r.url);
}

/** Fetches the current entitlement for a license and caches it. Throws BillingError when offline/invalid. */
export async function refreshEntitlement(license?: string): Promise<Entitlement | null> {
  const code = license?.trim() || (await getLicense());
  if (!code) return null;
  const ent = await api<Entitlement>('/api/entitlement', {}, code);
  await db.transaction('rw', db.kv, async () => {
    await kvSet('license', code);
    await kvSet('entitlement', ent);
  });
  return ent;
}

export async function openPortal(): Promise<void> {
  const license = await getLicense();
  if (!license) throw new BillingError('invalid_license');
  await openUrl((await api<{ url: string }>('/api/portal', { method: 'POST', body: '{}' }, license)).url);
}

/** Free-plan usage counter; deleting jobs/reports doesn't reset it. */
export async function reportsUsedThisMonth(now = Date.now()): Promise<number> {
  const u = await kvGet<{ month: string; n: number }>('reportUsage');
  return u?.month === monthKey(now) ? u.n : 0;
}

export async function noteReportGenerated(now = Date.now()): Promise<void> {
  await db.transaction('rw', db.kv, async () => {
    const n = await reportsUsedThisMonth(now);
    await kvSet('reportUsage', { month: monthKey(now), n: n + 1 });
  });
}
