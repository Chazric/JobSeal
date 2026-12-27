import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { createJob, getUnfinishedRecordDraft } from '../data/repo';
import { getGps } from '../data/media';
import { processSyncQueue, SYNC_ENABLED } from '../data/sync';
import { Button, Card, Empty, Header, Icon, Section } from '../ui/kit';
import { useApp } from '../ui/store';
import { JobRow } from './Jobs';
import { TemplateSheet } from './TemplateSheet';

export function Home() {
  const { t, go, switchTab, settings, toast } = useApp();
  const [pick, setPick] = useState(false);
  const [starting, setStarting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const jobs = useLiveQuery(() => db.jobs.orderBy('updatedAt').reverse().limit(6).toArray(), []);
  const activeCount = useLiveQuery(() => db.jobs.where('status').anyOf(['draft', 'in_progress', 'proof_captured']).count(), []) ?? 0;
  const completedCount = useLiveQuery(() => db.jobs.where('status').anyOf(['report_generated', 'shared']).count(), []) ?? 0;
  const pendingSyncCount = useLiveQuery(() => db.syncQueue.where('status').anyOf(['pending', 'failed', 'syncing']).count(), []) ?? 0;
  const reportCount = useLiveQuery(() => db.reports.count(), []) ?? 0;
  const unfinishedDraft = useLiveQuery(() => getUnfinishedRecordDraft(), []);

  /** One-Tap RECORD JOB: immediately creates an offline draft with JobSeal ID, timestamp, GPS & technician. */
  const startRecordJob = async () => {
    setStarting(true);
    try {
      const gpsRes = await Promise.race([
        getGps(),
        new Promise<{ gps: null; status: 'unavailable' }>((r) => setTimeout(() => r({ gps: null, status: 'unavailable' }), 1800)),
      ]);
      const job = await createJob('general', { gps: gpsRes.gps, gpsStatus: gpsRes.status, wizardStep: 0 });
      go({ name: 'record', jobId: job.id });
    } finally {
      setStarting(false);
    }
  };

  const startTemplate = async (templateId: string) => {
    setPick(false);
    const job = await createJob(templateId);
    go({ name: 'job', jobId: job.id });
  };

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await processSyncQueue();
      if (res.skippedOffline) toast('Offline — reports stay queued locally', 'err');
      else toast(`Synced ${res.synced} report(s)${res.failed ? ` (${res.failed} failed)` : ''}`);
    } finally {
      setSyncing(false);
    }
  };

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  return (
    <>
      <Header
        title="JobSeal"
        subtitle={settings.companyName || undefined}
        right={
          <button type="button" aria-label={t('settings')} onClick={() => go({ name: 'settings' })} className="flex h-12 w-12 items-center justify-center rounded-xl active:bg-navy-700">
            <Icon name="gear" className="w-7 h-7" />
          </button>
        }
      />
      <main className="space-y-5 p-4">
        <div className="flex items-center gap-4 rounded-3xl bg-gradient-to-br from-navy-800 to-navy-950 p-4 text-white">
          <img src="./icon-256.png" alt="JobSeal" className="h-20 w-20 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium leading-snug text-sky-100">{t('app_tagline')}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${offline ? 'bg-amber-400 text-navy-950' : 'bg-emerald-500 text-white'}`}>
                {offline ? 'OFFLINE MODE' : 'ONLINE'}
              </span>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-100">
                {SYNC_ENABLED ? `${pendingSyncCount} Pending Sync` : 'Saved on this phone'}
              </span>
            </div>
          </div>
        </div>

        {/* PROMINENT ONE-TAP RECORD JOB BUTTON */}
        <Button
          variant="primary"
          size="xl"
          icon="camera"
          block
          disabled={starting}
          onClick={() => void startRecordJob()}
          data-testid="record-job-btn"
          className="shadow-xl shadow-brand/40"
        >
          {starting ? 'STARTING DRAFT...' : 'RECORD JOB'}
        </Button>

        {/* DRAFT RECOVERY BANNER */}
        {unfinishedDraft && (
          <Card onClick={() => go({ name: 'record', jobId: unfinishedDraft.id })} className="border-brand/60 bg-sky-50 dark:bg-sky-950/40">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-bold text-navy-900 dark:text-white">Resume Unfinished Draft</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {unfinishedDraft.jobSealId ?? unfinishedDraft.ticketNo} · Step {(unfinishedDraft.wizardStep ?? 0) + 1} of 5
                </p>
              </div>
              <span className="rounded-xl bg-brand px-3 py-1.5 text-xs font-bold text-white">Resume →</span>
            </div>
          </Card>
        )}

        {/* PENDING SYNC BANNER */}
        {SYNC_ENABLED && pendingSyncCount > 0 && (
          <Card className="flex items-center justify-between gap-3 border-amber-400/60 bg-amber-50 dark:bg-amber-950/30">
            <div>
              <p className="font-bold text-amber-900 dark:text-amber-200">
                {pendingSyncCount} Report{pendingSyncCount === 1 ? '' : 's'} Pending Sync
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Saved safely offline with SHA-256 hashes.
              </p>
            </div>
            <Button variant="secondary" icon="refresh" disabled={syncing} onClick={() => void runSync()}>
              {syncing ? 'Syncing...' : 'Sync Now'}
            </Button>
          </Card>
        )}

        {/* DASHBOARD QUICK METRICS */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card onClick={() => switchTab('jobs')}>
            <p className="text-xs font-semibold text-slate-500">Active Jobs</p>
            <p className="text-2xl font-bold text-navy-900 dark:text-white">{activeCount}</p>
          </Card>
          <Card onClick={() => switchTab('jobs')}>
            <p className="text-xs font-semibold text-slate-500">Completed</p>
            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{completedCount}</p>
          </Card>
          <Card onClick={() => switchTab('reports')}>
            <p className="text-xs font-semibold text-slate-500">PDF Reports</p>
            <p className="text-2xl font-bold text-brand dark:text-brand-light">{reportCount}</p>
          </Card>
          <Card onClick={() => setPick(true)}>
            <p className="text-xs font-semibold text-slate-500">Templates</p>
            <p className="text-sm font-bold text-navy-900 dark:text-white">Pick Trade →</p>
          </Card>
        </div>

        {!settings.companyName && (
          <Card onClick={() => go({ name: 'settings' })} className="border-pin/60 bg-amber-50 dark:bg-amber-950/30">
            <p className="font-semibold text-amber-900 dark:text-amber-200">{t('company')}</p>
            <p className="text-sm text-amber-800 dark:text-amber-300">
              {t('company_name')} / {t('logo')} →
            </p>
          </Card>
        )}

        <Section title={t('recent_jobs')}>
          {jobs && jobs.length === 0 && <Empty>{t('no_jobs')}</Empty>}
          <div className="space-y-3">{jobs?.map((j) => <JobRow key={j.id} job={j} />)}</div>
        </Section>
      </main>
      <TemplateSheet open={pick} onClose={() => setPick(false)} onPick={startTemplate} />
    </>
  );
}
