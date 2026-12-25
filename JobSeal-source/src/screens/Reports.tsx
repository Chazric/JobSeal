import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import type { ReportRecord } from '../core/types';
import { fmtBytes, fmtDateTime, shortHash } from '../core/format';
import { sha256 } from '../core/hash';
import { verifyReportManifest } from '../core/manifest';
import { findReportByHash, markReportShared } from '../data/repo';
import { shareFile } from '../data/share';
import { Button, Card, Chip, Empty, Field, Header, Icon, Section } from '../ui/kit';
import { useApp } from '../ui/store';

export function ReportCard({ rec, showTicket = true }: { rec: ReportRecord; showTicket?: boolean }) {
  const { t, lang, go, toast } = useApp();
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    try {
      const data = await db.reportData.get(rec.id);
      if (!data) throw new Error('missing');
      if (await shareFile(data.pdf, rec.fileName, 'application/pdf', rec.fileName)) await markReportShared(rec);
    } catch (e) {
      toast(`${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  const printPdf = async () => {
    const data = await db.reportData.get(rec.id);
    if (!data) return;
    const url = URL.createObjectURL(new Blob([data.pdf], { type: 'application/pdf' }));
    window.open(url, '_blank');
  };

  const emailRecipient = () => {
    const dest = rec.sendInfo?.recipientEmail ?? '';
    const subj = encodeURIComponent(`JobSeal Report ${rec.ticketNo} v${rec.version}`);
    const body = encodeURIComponent(
      `JobSeal Report ${rec.fileName}\nSHA-256: ${rec.sha256}\nReference #: ${rec.sendInfo?.referenceNo || 'N/A'}`,
    );
    window.location.href = `mailto:${encodeURIComponent(dest)}?subject=${subj}&body=${body}`;
  };

  const destLabel = [rec.sendInfo?.recipientName, rec.sendInfo?.recipientCompany, rec.sendInfo?.recipientEmail || rec.sendInfo?.recipientPhone]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card>
      <div className="flex items-start gap-3">
        <Icon name="file" className="h-10 w-10 shrink-0 text-brand" />
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => showTicket && go({ name: 'job', jobId: rec.jobId })}>
          <div className="flex flex-wrap items-center gap-2">
            {showTicket && <p className="font-mono text-sm font-bold text-brand dark:text-brand-light">{rec.ticketNo}</p>}
            {rec.syncStatus && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  rec.syncStatus === 'synced'
                    ? 'bg-emerald-100 text-emerald-800'
                    : rec.syncStatus === 'failed'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-amber-100 text-amber-800'
                }`}
              >
                {rec.syncStatus}
              </span>
            )}
          </div>
          <p className="font-semibold text-navy-900 dark:text-white">
            {t('version')} {rec.version} · {fmtBytes(rec.bytes)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{fmtDateTime(rec.createdAt, lang)}</p>
          {destLabel && <p className="text-xs font-medium text-sky-700 dark:text-sky-300">Sent To: {destLabel}</p>}
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            SHA-256 {shortHash(rec.sha256)}{rec.manifest ? ' · ECDSA Signed' : ''}
          </p>
          {rec.sharedAt && (
            <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">
              {t('status_shared')} · {fmtDateTime(rec.sharedAt, lang)}
            </p>
          )}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" icon="share" onClick={share} disabled={busy} aria-label={t('share')}>
          {t('share')}
        </Button>
        {rec.sendInfo?.recipientEmail && (
          <Button variant="secondary" icon="send" onClick={emailRecipient}>
            Email
          </Button>
        )}
        <Button variant="secondary" icon="printer" onClick={() => void printPdf()}>
          Open / Print
        </Button>
      </div>
    </Card>
  );
}

type DateRange = 'all' | 'today' | '7d' | '30d';

export function Reports() {
  const { t, lang } = useApp();
  const reportsRaw = useLiveQuery(() => db.reports.orderBy('createdAt').reverse().toArray(), []);
  const jobsRaw = useLiveQuery(() => db.jobs.toArray(), []);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<DateRange>('all');
  const [check, setCheck] = useState<{ name: string; hash: string; match?: ReportRecord; manifestOk?: boolean } | null>(null);

  const jobMap = useMemo(() => new Map((jobsRaw ?? []).map((j) => [j.id, j])), [jobsRaw]);

  const filtered = useMemo(() => {
    const reports = reportsRaw ?? [];
    const q = query.trim().toLowerCase();
    const now = Date.now();
    const minAt =
      range === 'today'
        ? now - 86_400_000
        : range === '7d'
          ? now - 7 * 86_400_000
          : range === '30d'
            ? now - 30 * 86_400_000
            : 0;
    return reports.filter((r) => {
      if (minAt && r.createdAt < minAt) return false;
      if (!q) return true;
      const job = jobMap.get(r.jobId);
      const hay = [
        r.ticketNo,
        r.fileName,
        job?.jobSealId,
        job?.customerName,
        job?.siteAddress,
        r.sendInfo?.recipientName,
        r.sendInfo?.recipientCompany,
        r.sendInfo?.recipientEmail,
        r.sendInfo?.referenceNo,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [reportsRaw, jobMap, query, range]);

  const onPick = async (file?: File) => {
    if (!file) return;
    const hash = await sha256(await file.arrayBuffer());
    const match = await findReportByHash(hash);
    const manifestOk = match?.manifest ? await verifyReportManifest(match.manifest) : undefined;
    setCheck({ name: file.name, hash, match, manifestOk });
  };

  return (
    <>
      <Header title={t('nav_reports')} />
      <main className="space-y-5 p-4">
        <Card className="space-y-3">
          <Field
            label="Search Reports (Customer, Job #, Recipient, or Ref #)"
            placeholder="Search by customer, JS-..., ticket #, or email..."
            value={query}
            onChange={setQuery}
          />
          <div className="flex gap-2 overflow-x-auto">
            <Chip active={range === 'all'} onClick={() => setRange('all')}>All Dates</Chip>
            <Chip active={range === 'today'} onClick={() => setRange('today')}>Today</Chip>
            <Chip active={range === '7d'} onClick={() => setRange('7d')}>Last 7 Days</Chip>
            <Chip active={range === '30d'} onClick={() => setRange('30d')}>Last 30 Days</Chip>
          </div>
        </Card>

        <Card>
          <div className="flex items-start gap-3">
            <Icon name="shield" className="h-10 w-10 shrink-0 text-brand" />
            <div className="flex-1 space-y-3">
              <div>
                <p className="font-bold text-navy-900 dark:text-white">{t('verify_pdf')}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">{t('verify_pdf_sub')}</p>
              </div>
              <Button onClick={() => input.current?.click()} icon="file">
                {t('verify_pdf')}
              </Button>
              <input
                ref={input}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  void onPick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {check && (
                <div
                  className={`rounded-xl p-3 text-sm ${
                    check.match
                      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100'
                      : 'bg-red-100 text-red-900 dark:bg-red-900/50 dark:text-red-100'
                  }`}
                >
                  <p className="font-bold">
                    {check.match
                      ? `${t('pdf_match')} ${check.match.ticketNo} v${check.match.version} (${fmtDateTime(check.match.createdAt, lang)})${check.manifestOk ? ' · ECDSA Signature Verified' : ''}`
                      : t('pdf_nomatch')}
                  </p>
                  <p className="break-all font-mono text-[11px]">
                    {check.name} · {check.hash}
                  </p>
                </div>
              )}
            </div>
          </div>
        </Card>

        <Section title={`${t('reports')} (${filtered.length})`}>
          {filtered.length === 0 && <Empty>{t('no_reports')}</Empty>}
          <div className="space-y-3">
            {filtered.map((r) => (
              <ReportCard key={r.id} rec={r} />
            ))}
          </div>
        </Section>
      </main>
    </>
  );
}
