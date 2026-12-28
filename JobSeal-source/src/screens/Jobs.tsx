import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import type { Job, JobStatus } from '../core/types';
import { getTemplate, tl } from '../core/templates';
import { fmtDateTime } from '../core/format';
import { Card, Chip, Empty, Header, StatusBadge } from '../ui/kit';
import { useApp } from '../ui/store';
import type { StrKey } from '../core/i18n';

export function JobRow({ job }: { job: Job }) {
  const { go, lang, t } = useApp();
  const count = useLiveQuery(() => db.photos.where('jobId').equals(job.id).count(), [job.id]);
  return (
    <Card onClick={() => go({ name: 'job', jobId: job.id })}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-bold text-brand dark:text-brand-light">{job.ticketNo}</p>
          <p className="break-words text-lg font-semibold text-navy-900 dark:text-white">{job.customerName || tl(getTemplate(job.templateId).name, lang)}</p>
          {job.siteAddress && <p className="break-words text-sm text-slate-600 dark:text-slate-400">{job.siteAddress}</p>}
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {fmtDateTime(job.updatedAt, lang)} · {count ?? 0} {t('photos').toLowerCase()}
          </p>
        </div>
        <StatusBadge status={job.status} />
      </div>
    </Card>
  );
}

const FILTERS: (JobStatus | 'all')[] = ['all', 'draft', 'in_progress', 'proof_captured', 'report_generated', 'shared'];

export function Jobs() {
  const { t } = useApp();
  const [q, setQ] = useState('');
  const [f, setF] = useState<JobStatus | 'all'>('all');
  const jobs = useLiveQuery(() => db.jobs.orderBy('updatedAt').reverse().toArray(), []);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (jobs ?? []).filter(
      (j) =>
        (f === 'all' || j.status === f) &&
        (!s || [j.ticketNo, j.customerName, j.siteAddress, j.customerRef, j.material].some((x) => x.toLowerCase().includes(s))),
    );
  }, [jobs, q, f]);

  return (
    <>
      <Header title={t('nav_jobs')} subtitle={`${jobs?.length ?? 0} ${t('jobs_count')}`} />
      <main className="space-y-4 p-4">
        <input
          className="w-full min-h-[52px] rounded-2xl border-2 border-slate-300 bg-white px-4 text-base dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          placeholder={t('search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('search')}
        />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {FILTERS.map((s) => (
            <Chip key={s} active={f === s} onClick={() => setF(s)}>
              {s === 'all' ? t('all') : t(`status_${s}` as StrKey)}
            </Chip>
          ))}
        </div>
        {jobs && shown.length === 0 && <Empty>{t('no_jobs')}</Empty>}
        <div className="space-y-3">{shown.map((j) => <JobRow key={j.id} job={j} />)}</div>
      </main>
    </>
  );
}
