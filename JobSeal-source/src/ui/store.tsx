import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { isProActive, type Entitlement } from '../core/plan';
import { billingAvailable, getCachedEntitlement, getLicense, refreshEntitlement } from '../data/billing';
import { getCachedStoreEntitlement, onStoreEntitlementsChanged, refreshStoreEntitlement, usesAppStore } from '../data/appstore';
import { DEFAULT_SETTINGS, type Lang, type Settings } from '../core/types';
import { translate, type StrKey } from '../core/i18n';
import { getSettings, saveSettings } from '../data/repo';
import { correctFalseReceipts, processSyncQueue } from '../data/sync';

export type TabName = 'home' | 'jobs' | 'reports' | 'tools' | 'customers';
export type Route =
  | { name: TabName | 'settings' }
  | { name: 'job'; jobId: string }
  | { name: 'record'; jobId: string };

interface Ctx {
  settings: Settings;
  ready: boolean;
  lang: Lang;
  t: (k: StrKey) => string;
  update: (p: Partial<Settings>) => Promise<void>;
  route: Route;
  /** The screen under Calculators, kept open so Back returns to it exactly as it was. */
  under: Route | null;
  tab: TabName;
  go: (r: Route) => void;
  back: () => void;
  switchTab: (t: TabName) => void;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  toastMsg: { msg: string; kind: 'ok' | 'err' } | null;
  plan: PlanState & { pro: boolean; source: 'store' | 'stripe' | null };
  /** Re-checks Stripe (server) and app store (StoreKit / Google Play) entitlements; resolves to whether Pro is active. */
  refreshPlan: (license?: string, strict?: boolean) => Promise<boolean>;
}

interface PlanState {
  ent: Entitlement | null;
  storeEnt: Entitlement | null;
  license: string | null;
}

const TAB_NAMES: string[] = ['home', 'jobs', 'reports', 'tools', 'customers'] satisfies TabName[];
const activeTab = (stack: Route[]) => ([...stack].reverse().find((r) => TAB_NAMES.includes(r.name))?.name ?? 'home') as TabName;

const AppCtx = createContext<Ctx | null>(null);
const planPro = (p: PlanState) => isProActive(p.ent) || isProActive(p.storeEnt);

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [toastMsg, setToast] = useState<Ctx['toastMsg']>(null);
  const [planState, setPlan] = useState<PlanState>({ ent: null, storeEnt: null, license: null });
  const langRef = useRef(settings.lang);
  langRef.current = settings.lang;

  useEffect(() => {
    void correctFalseReceipts().catch(() => undefined);
    getSettings().then((s) => {
      setSettings(s);
      setReady(true);
    });
  }, []);

  useEffect(() => {
    const onOnline = () => {
      void processSyncQueue().catch(() => undefined);
    };
    window.addEventListener('online', onOnline);
    if (navigator.onLine) onOnline();
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      root.classList.toggle('dark', settings.theme === 'dark' || (settings.theme === 'system' && mq.matches));
    apply();
    mq.addEventListener('change', apply);
    root.lang = settings.lang;
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme, settings.lang]);

  const update = useCallback(async (p: Partial<Settings>) => {
    setSettings(await saveSettings(p));
  }, []);

  const go = useCallback((r: Route) => setStack((s) => [...s, r]), []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
  const switchTab = useCallback((t: TabName) => {
    setStack((s) => {
      if (t !== 'tools') return [{ name: t }];
      return s[s.length - 1].name === 'tools' ? s : [...s, { name: 'tools' }];
    });
  }, []);

  useEffect(() => {
    const h = CapApp.addListener('backButton', () => {
      setStack((s) => {
        if (s.length > 1) return s.slice(0, -1);
        if (s[0].name !== 'home') {
          return [{ name: 'home' }];
        }
        CapApp.exitApp();
        return s;
      });
    });
    return () => {
      h.then((x) => x.remove());
    };
  }, []);

  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3500);
  }, []);

  const refreshPlan = useCallback(async (license?: string, strict = !!license) => {
    const stripe = billingAvailable()
      ? refreshEntitlement(license).catch((e) => {
          if (strict) throw e;
          return getCachedEntitlement();
        })
      : getCachedEntitlement();
    const store = usesAppStore()
      ? refreshStoreEntitlement().catch((e) => {
          if (strict && !license) throw e;
          return getCachedStoreEntitlement();
        })
      : Promise.resolve(null);
    const [ent, storeEnt] = await Promise.all([stripe, store]);
    const next = { ent, storeEnt, license: await getLicense() };
    setPlan(next);
    return planPro(next);
  }, []);

  useEffect(() => {
    const cached = async (): Promise<PlanState> => ({
      ent: await getCachedEntitlement(),
      storeEnt: usesAppStore() ? await getCachedStoreEntitlement() : null,
      license: await getLicense(),
    });
    cached().then(setPlan);
    if (!billingAvailable() && !usesAppStore()) return;
    const quiet = async () => {
      const before = planPro(await cached());
      const pro = await refreshPlan().catch(() => false);
      if (!before && pro) toast(translate(langRef.current, 'pro_unlocked'));
    };
    quiet();
    const subs = [
      CapApp.addListener('appStateChange', (st) => { if (st.isActive) quiet(); }),
      CapApp.addListener('appUrlOpen', (e) => {
        if (!e.url.startsWith('jobseal://')) return;
        Browser.close().catch(() => undefined);
        quiet();
      }),
      Browser.addListener('browserFinished', () => { quiet(); }),
      ...(usesAppStore() ? [onStoreEntitlementsChanged(() => { quiet(); })] : []),
    ];
    return () => subs.forEach((p) => p.then((h) => h.remove()));
  }, [refreshPlan, toast]);

  const value = useMemo<Ctx>(
    () => ({
      settings,
      ready,
      lang: settings.lang,
      t: (k) => translate(settings.lang, k),
      update,
      route: stack[stack.length - 1],
      under: stack[stack.length - 1].name === 'tools' ? stack[stack.length - 2] ?? null : null,
      tab: activeTab(stack),
      go,
      back,
      switchTab,
      toast,
      toastMsg,
      plan: {
        ...planState,
        pro: planPro(planState),
        source: isProActive(planState.storeEnt) ? 'store' : isProActive(planState.ent) ? 'stripe' : null,
      },
      refreshPlan,
    }),
    [settings, ready, stack, go, back, switchTab, toast, toastMsg, update, planState, refreshPlan],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}
