import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FREE_REPORTS_PER_MONTH, type BillingPlan } from '../core/plan';
import { PRIVACY_URL, TERMS_URL } from '../core/links';
import { BillingError, billingAvailable, getPrices, openPortal, openUrl, reportsUsedThisMonth, startCheckout, type PriceInfo } from '../data/billing';
import { STORE_PRODUCTS, getStoreProducts, manageStoreSubscription, purchaseStore, restoreStore, storeKind, type StoreProduct } from '../data/appstore';
import { Button, Card, Field } from '../ui/kit';
import { useApp } from '../ui/store';


export function PlanCard() {
  const { t, lang, plan, refreshPlan, toast } = useApp();
  const used = useLiveQuery(() => reportsUsedThisMonth(), [], 0);
  const store = storeKind();
  const google = store === 'google';
  const [prices, setPrices] = useState<PriceInfo[] | null>(null);
  const [products, setProducts] = useState<StoreProduct[] | null | 'error'>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [code, setCode] = useState('');
  const ent = plan.source === 'store' ? plan.storeEnt : plan.ent;

  useEffect(() => {
    if (plan.pro) return;
    if (store) getStoreProducts().then(setProducts).catch(() => setProducts('error'));
    else if (billingAvailable()) getPrices().then(setPrices).catch(() => setPrices(null));
  }, [plan.pro, store]);

  const errMsg = (e: unknown) => {
    const c = e instanceof BillingError ? e.message : '';
    if (c === 'offline') return t('err_offline');
    if (c === 'invalid_license' || c === 'not_found') return t('err_license');
    if (c === 'already_subscribed') return t('err_already_pro');
    return `${t('err_generic')}: ${(e as Error).message}`;
  };
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  const check = (license?: string) => run(async () => {
    const pro = await refreshPlan(license, true);
    toast(t(pro ? 'pro_unlocked' : 'pro_not_active'), pro ? 'ok' : 'err');
    if (pro) setRestoring(false);
  });
  const buyStore = (id: BillingPlan) => run(async () => {
    const status = await purchaseStore(id);
    if (status === 'pending') toast(t('purchase_pending'));
    if (status !== 'purchased') return;
    const pro = await refreshPlan();
    toast(t(pro ? 'pro_unlocked' : 'pro_not_active'), pro ? 'ok' : 'err');
  });
  const restoreFromStore = run(async () => {
    await restoreStore();
    const pro = await refreshPlan();
    toast(t(pro ? 'pro_unlocked' : 'pro_not_active'), pro ? 'ok' : 'err');
  });
  const priceLabel = (id: BillingPlan) => {
    const per = t(id === 'monthly' ? 'per_month' : 'per_year');
    if (store) {
      const p = Array.isArray(products) ? products.find((x) => x.id === STORE_PRODUCTS[id]) : undefined;
      return p ? ` · ${p.displayPrice}${per}` : '';
    }
    const p = prices?.find((x) => x.id === id);
    if (!p) return '';
    const amount = new Intl.NumberFormat(lang, { style: 'currency', currency: p.currency.toUpperCase() }).format(p.amount / 100);
    return ` · ${amount}${per}`;
  };
  const muted = 'text-sm text-slate-500 dark:text-slate-400';
  const small = 'text-xs text-slate-500 dark:text-slate-400';
  const link = 'text-xs font-semibold text-blue-600 underline dark:text-blue-400';
  const storeReady = Array.isArray(products) && products.length > 0;

  const restoreLicense = billingAvailable() && (
    <>
      <Button block variant="ghost" onClick={() => setRestoring(!restoring)}>{t('restore_pro')}</Button>
      {restoring && (
        <div className="space-y-2">
          <Field label={t('license_code')} value={code} onChange={setCode} placeholder="DP-cus_…" />
          <Button block disabled={busy || !code.trim()} onClick={check(code)}>{t('restore_pro')}</Button>
        </div>
      )}
    </>
  );

  let actions;
  if (store) {
    actions = plan.pro ? (
      plan.source === 'store'
        ? <Button block disabled={busy} onClick={run(() => manageStoreSubscription(ent?.plan === 'year' ? 'yearly' : 'monthly'))}>{t('manage_sub')}</Button>
        : <p className={muted}>{t(google ? 'managed_elsewhere_play' : 'managed_elsewhere')}</p>
    ) : (
      <>
        {products === 'error' || (Array.isArray(products) && !storeReady) ? <p className={muted}>{t(google ? 'playstore_unavailable' : 'appstore_unavailable')}</p> : null}
        <Button block variant="primary" disabled={busy || !storeReady} onClick={buyStore('monthly')} data-testid="upgrade-monthly">{t('upgrade_monthly')}{priceLabel('monthly')}</Button>
        <Button block variant="primary" disabled={busy || !storeReady} onClick={buyStore('yearly')} data-testid="upgrade-yearly">{t('upgrade_yearly')}{priceLabel('yearly')}</Button>
        <Button block disabled={busy} onClick={restoreFromStore} data-testid="restore-store">{t(google ? 'restore_purchases_play' : 'restore_purchases')}</Button>
        {restoreLicense}
        <p className={small}>{t(google ? 'play_terms' : 'apple_terms')}</p>
        <div className="flex gap-4">
          <button type="button" className={link} onClick={() => openUrl(TERMS_URL)}>{t('terms_of_use')}</button>
          <button type="button" className={link} onClick={() => openUrl(PRIVACY_URL)}>{t('privacy_policy')}</button>
        </div>
      </>
    );
  } else if (!billingAvailable()) {
    actions = <p className={muted}>{t('billing_unavailable')}</p>;
  } else {
    actions = plan.pro ? (
      plan.source === 'stripe'
        ? <Button block disabled={busy} onClick={run(openPortal)}>{t('manage_sub')}</Button>
        : <p className={muted}>{t('managed_elsewhere')}</p>
    ) : (
      <>
        <Button block variant="primary" disabled={busy} onClick={run(() => startCheckout('monthly'))} data-testid="upgrade-monthly">{t('upgrade_monthly')}{priceLabel('monthly')}</Button>
        <Button block variant="primary" disabled={busy} onClick={run(() => startCheckout('yearly'))} data-testid="upgrade-yearly">{t('upgrade_yearly')}{priceLabel('yearly')}</Button>
        {plan.license && <Button block disabled={busy} onClick={check()}>{t('check_status')}</Button>}
        {restoreLicense}
        <p className={small}>{t('secure_checkout')}</p>
      </>
    );
  }

  return (
    <Card className="space-y-3">
      {plan.pro ? (
        <div>
          <p className="font-bold text-navy-900 dark:text-white" data-testid="plan-status">{t('plan_pro')}</p>
          {ent?.plan && <p className={muted} data-testid="plan-interval">{t(ent.plan === 'year' ? 'plan_yearly' : 'plan_monthly')}</p>}
          {ent && !ent.currentPeriodEnd && ent.cancelAtPeriodEnd && <p className={muted}>{t('auto_renew_off')}</p>}
          {ent?.currentPeriodEnd && (
            <p className={muted}>
              {t(ent.cancelAtPeriodEnd ? 'ends_on' : 'renews_on')} {new Date(ent.currentPeriodEnd).toLocaleDateString(lang)}
            </p>
          )}
        </div>
      ) : (
        <div>
          <p className="font-bold text-navy-900 dark:text-white" data-testid="plan-status">{t('plan_free')}</p>
          <p className={muted}>{Math.min(used, FREE_REPORTS_PER_MONTH)}/{FREE_REPORTS_PER_MONTH} {t('free_used')}</p>
          <p className={muted}>{t('pro_benefits')}</p>
          {plan.ent && plan.ent.status !== 'none' && <p className={muted}>{t('sub_status')}: {plan.ent.status}</p>}
        </div>
      )}

      {actions}

      {plan.license && plan.source === 'stripe' && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t('license_code')}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 p-2 text-xs dark:bg-navy-800 dark:text-white">{plan.license}</code>
            <Button onClick={() => navigator.clipboard?.writeText(plan.license!).then(() => toast(t('copied')), () => undefined)}>{t('copy')}</Button>
          </div>
          <p className={small}>{t('license_hint')}</p>
        </div>
      )}
      <p className={small}>{t('plan_note')}</p>
    </Card>
  );
}
