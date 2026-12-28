import { AppProvider, useApp, type TabName } from './ui/store';
import { Icon, type IconName } from './ui/kit';
import type { StrKey } from './core/i18n';
import { Home } from './screens/Home';
import { Jobs } from './screens/Jobs';
import { JobDetail } from './screens/JobDetail';
import { RecordJob } from './screens/RecordJob';
import { Reports } from './screens/Reports';
import { Tools } from './screens/Tools';
import { Customers } from './screens/Customers';
import { SettingsScreen } from './screens/SettingsScreen';

const TABS: { name: TabName; icon: IconName; label: StrKey }[] = [
  { name: 'home', icon: 'home', label: 'nav_home' },
  { name: 'jobs', icon: 'list', label: 'nav_jobs' },
  { name: 'reports', icon: 'file', label: 'nav_reports' },
  { name: 'tools', icon: 'calc', label: 'nav_tools' },
  { name: 'customers', icon: 'users', label: 'nav_customers' },
];

function Shell() {
  const { route, under, tab, switchTab, t, ready, toastMsg } = useApp();
  if (!ready) return null;
  const shown = under ?? route;
  let screen;
  switch (shown.name) {
    case 'record': screen = <RecordJob key={shown.jobId} jobId={shown.jobId} />; break;
    case 'job': screen = <JobDetail key={shown.jobId} jobId={shown.jobId} />; break;
    case 'jobs': screen = <Jobs />; break;
    case 'reports': screen = <Reports />; break;
    case 'customers': screen = <Customers />; break;
    case 'settings': screen = <SettingsScreen />; break;
    default: screen = <Home />;
  }
  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-navy-950">
      <div className="relative min-h-0 flex-1">
        <div className={`h-full overflow-y-auto ${under ? 'invisible' : ''}`}>{screen}</div>
        {route.name === 'tools' && (
          <div className="absolute inset-0 overflow-y-auto bg-slate-100 dark:bg-navy-950">
            <Tools />
          </div>
        )}
      </div>
      {toastMsg && (
        <div role="status" className={`fixed inset-x-4 bottom-24 z-50 rounded-2xl p-4 text-center font-semibold text-white shadow-xl ${toastMsg.kind === 'err' ? 'bg-red-600' : 'bg-emerald-600'}`}>
          {toastMsg.msg}
        </div>
      )}
      <nav className="safe-bottom border-t border-slate-200 bg-white dark:border-navy-800 dark:bg-navy-900">
        <div className="grid grid-cols-5">
          {TABS.map((x) => (
            <button
              key={x.name}
              type="button"
              onClick={() => switchTab(x.name)}
              aria-current={tab === x.name ? 'page' : undefined}
              className={`flex min-h-[64px] flex-col items-center justify-center gap-1 text-[13px] font-semibold tracking-tight ${tab === x.name ? 'text-brand dark:text-brand-light' : 'text-slate-600 dark:text-slate-400'}`}
            >
              <Icon name={x.icon} className="h-6 w-6" />
              <span className="max-w-full truncate">{t(x.label)}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
