import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import type { Job, PhotoMeta, PhotoStage } from '../core/types';
import { cleanCustomType, CUSTOM_TYPE_MAX, getTemplate, jobTypeName, QTY_UNITS, tl } from '../core/templates';
import { fmtBytes, fmtDateTime, fmtGps, fmtTzOffset, shortHash } from '../core/format';
import { sha256 } from '../core/hash';
import type { StrKey } from '../core/i18n';
import { addPhoto, addVideo, deleteJob, deletePhoto, deleteVideo, historyHead, saveCustomer, saveReport, setPhotoCaption, updateJob, verifyJob, type VerifyResult } from '../data/repo';
import { captureNative, getGps, hasNativeVideo, isNative, makePreview, MediaError, readFile, readVideo, recordVideoNative, type RawImage } from '../data/media';
import { buildReportPdf } from '../data/report';
import { noteReportGenerated, reportsUsedThisMonth } from '../data/billing';
import { canGenerateReport } from '../core/plan';
import { Button, Card, Chip, Empty, Field, Header, Icon, Section, Select, Sheet, StatusBadge, TextArea, Thumb, usePreviewUrl } from '../ui/kit';
import { SendVideoButton, VideoPreview } from '../ui/VideoPreview';
import { SignaturePad } from '../ui/SignaturePad';
import { useApp } from '../ui/store';
import { ReportCard } from './Reports';

const STAGES: PhotoStage[] = ['before', 'during', 'after', 'ticket', 'other'];

function blobToDataUrl(buf: ArrayBuffer, mime: string): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(new Blob([buf], { type: mime }));
  });
}

export function JobDetail({ jobId }: { jobId: string }) {
  const { t, lang, back, go, toast, settings, plan } = useApp();
  const job = useLiveQuery(() => db.jobs.get(jobId), [jobId]);
  const photos = useLiveQuery(() => db.photos.where('jobId').equals(jobId).sortBy('capturedAt'), [jobId]);
  const videos = useLiveQuery(() => db.videos.where('jobId').equals(jobId).sortBy('capturedAt'), [jobId]);
  const reports = useLiveQuery(() => db.reports.where('jobId').equals(jobId).reverse().sortBy('version'), [jobId]);
  const events = useLiveQuery(() => db.audit.where('jobId').equals(jobId).sortBy('seq'), [jobId]);
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), []);

  const [stage, setStage] = useState<PhotoStage>('before');
  const stageTouched = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<Job | null>(null);
  const [viewing, setViewing] = useState<PhotoMeta | null>(null);
  const [signing, setSigning] = useState(false);
  const [signer, setSigner] = useState('');
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const camInput = useRef<HTMLInputElement>(null);
  const videoCamInput = useRef<HTMLInputElement>(null);
  const videoFileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (job && (!form || form.id !== job.id)) setForm(job);
  }, [job, form]);

  useEffect(() => {
    if (!photos || stageTouched.current) return;
    setStage(photos.some((p) => p.stage === 'before') ? 'after' : 'before');
  }, [photos]);

  if (job === undefined || !form) return <Header title="…" onBack={back} />;
  if (job === null) return <Header title="—" onBack={back} />;

  const tpl = getTemplate(job.templateId);
  const outdated = !!job.lastReportAt && job.updatedAt > job.lastReportAt;

  const saveField = (k: keyof Job) => () => {
    if (form[k] !== job[k]) updateJob(job.id, { [k]: form[k] } as Partial<Job>, 'details_updated', String(k));
  };
  const saveCustomType = () => {
    const customType = cleanCustomType(form.customType ?? '') || job.customType;
    setForm({ ...form, customType });
    if (customType !== job.customType) updateJob(job.id, { customType }, 'details_updated', `customType ${customType}`);
  };
  const set = (k: keyof Job) => (v: string) => setForm({ ...form, [k]: v });

  const ingest = async (raws: RawImage[], source: 'camera' | 'import', gpsP: ReturnType<typeof getGps>) => {
    const { gps, status } = await gpsP;
    for (const raw of raws) {
      const pv = await makePreview(raw);
      await addPhoto({ jobId: job.id, stage, source, fileName: raw.fileName, mime: raw.mime, original: raw.bytes, preview: pv.preview, width: pv.width, height: pv.height, gps, gpsStatus: status });
    }
  };

  const takePhoto = async () => {
    if (!isNative()) {
      camInput.current?.click();
      return;
    }
    setBusy('photo');
    try {
      const gpsP = getGps();
      const raw = await captureNative();
      if (raw) await ingest([raw], 'camera', gpsP);
    } catch (e) {
      toast(e instanceof MediaError ? t('camera_denied') : `${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(null);
    }
  };

  const onFiles = async (files: FileList | null, source: 'camera' | 'import') => {
    if (!files?.length) return;
    setBusy('photo');
    try {
      const gpsP = getGps();
      await ingest(await Promise.all(Array.from(files).map(readFile)), source, gpsP);
    } catch (e) {
      toast(`${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(null);
    }
  };

  const onVideo = async (file: File | undefined, source: 'camera' | 'import'): Promise<boolean> => {
    if (!file) return false;
    setBusy('video');
    try {
      // An uploaded video may have been filmed anywhere, so it never gets the phone's current location.
      const gpsP = source === 'camera' ? getGps() : Promise.resolve({ gps: null, status: 'unavailable' as const });
      const { bytes, mime, fileName, durationSec } = await readVideo(file);
      const { gps, status } = await gpsP;
      await addVideo({ jobId: job.id, source, fileName, mime, original: bytes, durationSec, gps, gpsStatus: status });
      toast(t('video_saved'));
      return true;
    } catch (e) {
      toast(e instanceof MediaError ? t('video_too_large') : `${t('err_generic')}: ${(e as Error).message}`, 'err');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const recordVideo = async () => {
    if (!hasNativeVideo()) {
      videoCamInput.current?.click();
      return;
    }
    setBusy('video');
    try {
      const result = await recordVideoNative((file) => onVideo(file, 'camera'));
      if (result === 'kept') toast(t('video_kept_in_photos'), 'err');
      if (result === 'failed') toast(t('err_generic'), 'err');
    } catch (e) {
      toast(e instanceof MediaError ? t('camera_denied') : `${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(null);
    }
  };

  const generate = async () => {
    if (!canGenerateReport(plan.pro, await reportsUsedThisMonth())) {
      toast(t('limit_reached'), 'err');
      go({ name: 'settings' });
      return;
    }
    setBusy('report');
    try {
      const fresh = (await db.jobs.get(job.id))!;
      const metas = await db.photos.where('jobId').equals(job.id).sortBy('capturedAt');
      const data = await db.photoData.bulkGet(metas.map((m) => m.id));
      const appLogo = settings.companyLogo ? undefined : await fetch('./icon-256.png').then((r) => r.arrayBuffer()).then((b) => blobToDataUrl(b, 'image/png')).catch(() => undefined);
      const pdf = buildReportPdf({
        job: fresh,
        photos: metas.map((meta, i) => ({ meta, preview: data[i]!.preview })),
        videos: await db.videos.where('jobId').equals(job.id).sortBy('capturedAt'),
        settings,
        lang,
        version: fresh.reportCount + 1,
        history: await historyHead(job.id),
        appLogo,
      });
      await saveReport(fresh, pdf);
      await noteReportGenerated();
      toast(t('report_ready'));
    } catch (e) {
      toast(`${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(null);
    }
  };

  const toggleCheck = (id: string) => {
    const checklist = { ...job.checklist, [id]: !job.checklist[id] };
    updateJob(job.id, { checklist }, 'checklist_updated', `${id}=${checklist[id]}`);
  };

  const saveSignature = async (png: string) => {
    const signature = { signerName: signer.trim() || form.customerName || '—', png, signedAt: Date.now(), sha256: await sha256(png) };
    await updateJob(job.id, { signature }, 'signature_captured', `${signature.signerName} ${signature.sha256}`);
    setSigning(false);
  };

  const pickCustomer = async (id: string) => {
    const c = customers?.find((x) => x.id === id);
    if (!c) return;
    const patch = { customerId: c.id, customerName: c.name, siteAddress: form.siteAddress || c.address };
    setForm({ ...form, ...patch });
    await updateJob(job.id, patch, 'details_updated', 'customer');
  };

  const saveAsCustomer = async () => {
    if (!form.customerName.trim()) return;
    const c = await saveCustomer({ name: form.customerName, address: form.siteAddress });
    await updateJob(job.id, { customerId: c.id }, 'details_updated', 'customerId');
    toast(t('save'));
  };

  return (
    <>
      <Header title={job.ticketNo} subtitle={jobTypeName(job, lang)} onBack={back} />
      <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { onFiles(e.target.files, 'import'); e.target.value = ''; }} />
      <input ref={camInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFiles(e.target.files, 'camera'); e.target.value = ''; }} />
      <input ref={videoCamInput} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => { void onVideo(e.target.files?.[0], 'camera'); e.target.value = ''; }} />
      <input ref={videoFileInput} type="file" accept="video/*" className="hidden" onChange={(e) => { void onVideo(e.target.files?.[0], 'import'); e.target.value = ''; }} />
      <main className="space-y-7 p-4 pb-10">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={job.status} />
          <span className="text-xs text-slate-600 dark:text-slate-400">{t('local_only')}</span>
        </div>
        {outdated && <p className="rounded-xl bg-amber-100 p-3 text-sm font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">{t('report_outdated')}</p>}

        {/* Capture */}
        <Section title={t('photos')}>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {STAGES.map((s) => (
              <Chip key={s} active={stage === s} onClick={() => { stageTouched.current = true; setStage(s); }}>
                {t(`stage_${s}` as StrKey)} ({photos?.filter((p) => p.stage === s).length ?? 0})
              </Chip>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Button variant="primary" size="xl" icon="camera" className="col-span-2" onClick={takePhoto} disabled={!!busy} data-testid="take-photo">
              {busy === 'photo' ? t('working') : t('take_photo')}
            </Button>
            <Button size="xl" icon="image" onClick={() => fileInput.current?.click()} disabled={!!busy} className="!text-base flex-col !gap-1" data-testid="import-photo">
              {t('import_photo')}
            </Button>
            <Button variant="primary" size="xl" icon="video" className="col-span-2" onClick={() => void recordVideo()} disabled={!!busy} data-testid="record-video">
              {busy === 'video' ? t('working') : t('record_video')}
            </Button>
            <Button size="xl" icon="video" onClick={() => videoFileInput.current?.click()} disabled={!!busy} className="!text-base flex-col !gap-1" data-testid="upload-video">
              {t('upload_video')}
            </Button>
          </div>
          {photos && photos.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-400">{t('photos_tip')}</p>}
          {STAGES.filter((s) => photos?.some((p) => p.stage === s)).map((s) => (
            <div key={s}>
              <p className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-600">{t(`stage_${s}` as StrKey)}</p>
              <div className="grid grid-cols-3 gap-2">
                {photos!.filter((p) => p.stage === s).map((p) => (
                  <button key={p.id} type="button" onClick={() => setViewing(p)} className="relative aspect-square overflow-hidden rounded-xl" aria-label={`${t(`stage_${s}` as StrKey)} ${fmtDateTime(p.capturedAt, lang)}`}>
                    <Thumb photoId={p.id} className="h-full w-full" />
                    {p.gps && <Icon name="pin" className="absolute right-1 top-1 h-5 w-5 rounded-full bg-pin p-0.5 text-white" />}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!!videos?.length && (
            <div className="space-y-3">
              <p className="text-sm font-bold uppercase tracking-wide text-slate-600">{t('videos')}</p>
              {videos.map((v) => (
                <Card key={v.id} className="space-y-2">
                  <VideoPreview video={v} />
                  <p className="text-sm font-semibold dark:text-white">
                    {t(v.source === 'import' ? 'video_uploaded' : 'video_recorded')} · {fmtDateTime(v.capturedAt, lang)}
                  </p>
                  <p className="text-xs text-slate-600">{v.durationSec}s · {fmtBytes(v.bytes)} · SHA-256 {shortHash(v.sha256)}</p>
                  <SendVideoButton video={v} />
                  <Button variant="ghost" icon="trash" onClick={async () => { if (window.confirm(t('confirm_delete_video'))) await deleteVideo(v); }}>
                    {t('delete_video')}
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </Section>

        {/* Details */}
        <Section title={t('job_details')}>
          <Card className="space-y-3">
            {customers && customers.length > 0 && (
              <Select label={t('pick_customer')} value={job.customerId ?? ''} onChange={pickCustomer} options={[{ value: '', label: '—' }, ...customers.map((c) => ({ value: c.id, label: c.name }))]} />
            )}
            {job.customType && (
              <Field label={t('job_type')} value={form.customType ?? ''} onChange={set('customType')} onBlur={saveCustomType} maxLength={CUSTOM_TYPE_MAX} />
            )}
            <Field label={t('customer')} value={form.customerName} onChange={set('customerName')} onBlur={saveField('customerName')} />
            {form.customerName.trim() && !job.customerId && (
              <Button variant="ghost" icon="plus" onClick={saveAsCustomer}>
                {t('add_customer')}
              </Button>
            )}
            <Field label={t('customer_ref')} value={form.customerRef} onChange={set('customerRef')} onBlur={saveField('customerRef')} />
            <Field label={t('site_address')} value={form.siteAddress} onChange={set('siteAddress')} onBlur={saveField('siteAddress')} />
            <Field label={t('worker')} value={form.worker} onChange={set('worker')} onBlur={saveField('worker')} />
            <Field label={t('material')} value={form.material} onChange={set('material')} onBlur={saveField('material')} />
            {tpl.quantity && (
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Field label={t('quantity')} value={form.quantity} onChange={set('quantity')} onBlur={saveField('quantity')} inputMode="decimal" />
                </div>
                <Select
                  label={"\u00a0"}
                  value={form.quantityUnit}
                  onChange={(v) => { setForm({ ...form, quantityUnit: v }); updateJob(job.id, { quantityUnit: v }, 'details_updated', 'quantityUnit'); }}
                  options={QTY_UNITS.map((u) => ({ value: u, label: u.replace('3', '³').replace('2', '²') }))}
                />
              </div>
            )}
            <TextArea label={t('notes')} value={form.notes} onChange={set('notes')} onBlur={saveField('notes')} />
            <div className="grid grid-cols-2 gap-3 pt-1 text-sm">
              <div>
                <p className="font-semibold text-slate-600">{t('arrival')}</p>
                {job.arrivalAt ? <p className="dark:text-white">{fmtDateTime(job.arrivalAt, lang)}</p> : <Button icon="clock" onClick={() => updateJob(job.id, { arrivalAt: Date.now() }, 'arrived')}>{t('mark_arrived')}</Button>}
              </div>
              <div>
                <p className="font-semibold text-slate-600">{t('completion')}</p>
                <p className="dark:text-white">{fmtDateTime(job.completedAt, lang)}</p>
              </div>
            </div>
          </Card>
        </Section>

        {/* Checklist */}
        <Section title={t('checklist')}>
          <Card className="divide-y divide-slate-200 p-0 dark:divide-navy-700">
            {tpl.checklist.map((c) => (
              <button key={c.id} type="button" onClick={() => toggleCheck(c.id)} role="checkbox" aria-checked={!!job.checklist[c.id]} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 ${job.checklist[c.id] ? 'border-brand bg-brand text-white' : 'border-slate-400'}`}>
                  {job.checklist[c.id] && <Icon name="check" className="h-5 w-5" />}
                </span>
                <span className="text-base text-slate-800 dark:text-slate-100">{tl(c.label, lang)}</span>
              </button>
            ))}
          </Card>
        </Section>

        {/* Signature */}
        <Section title={t('signature')}>
          {job.signature ? (
            <Card className="space-y-2">
              <img src={job.signature.png} alt={t('signature')} className="h-28 rounded-xl bg-white" />
              <p className="font-semibold dark:text-white">{t('signed_by')}: {job.signature.signerName}</p>
              <p className="text-xs text-slate-600">{fmtDateTime(job.signature.signedAt, lang)} · SHA-256 {shortHash(job.signature.sha256)}</p>
              <Button variant="ghost" onClick={() => updateJob(job.id, { signature: undefined }, 'signature_removed')}>{t('remove_signature')}</Button>
            </Card>
          ) : (
            <Button size="lg" icon="pen" block onClick={() => { setSigner(form.customerName); setSigning(true); }}>
              {t('add_signature')}
            </Button>
          )}
        </Section>

        {/* Complete + report */}
        <Section title={t('reports')}>
          {job.completedAt ? (
            <Button variant="ghost" onClick={() => updateJob(job.id, { completedAt: undefined }, 'job_reopened')}>{t('reopen')}</Button>
          ) : (
            <Button size="lg" icon="check" block onClick={() => updateJob(job.id, { completedAt: Date.now() }, 'job_completed')} data-testid="mark-complete">
              {t('mark_complete')}
            </Button>
          )}
          <Button variant="primary" size="lg" icon="file" block onClick={generate} disabled={!!busy} data-testid="generate-report">
            {busy === 'report' ? t('working') : t('generate_report')}
          </Button>
          <div className="space-y-3">{reports?.map((r) => <ReportCard key={r.id} rec={r} showTicket={false} />)}</div>
        </Section>

        {/* Verify + history */}
        <Section title={t('integrity')}>
          <Button icon="shield" block onClick={async () => setVerify(await verifyJob(job.id))}>{t('verify_job')}</Button>
          {verify && (
            <div className={`rounded-xl p-3 text-sm font-semibold ${verify.ok ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100' : 'bg-red-100 text-red-900 dark:bg-red-900/50 dark:text-red-100'}`} data-testid="verify-result">
              {verify.ok ? `${t('verify_ok')} (${verify.checkedPhotos} ${t('photos').toLowerCase()}, ${verify.checkedVideos} ${t('videos').toLowerCase()}, ${verify.events} ${t('history_events')})` : `${t('verify_failed')}: ${verify.badPhotoIds.length + verify.missingPhotoIds.length} photo(s), ${verify.badVideoIds.length} video(s)${verify.chainBreakAt >= 0 ? `, history #${verify.chainBreakAt + 1}` : ''}`}
            </div>
          )}
          <Button variant="ghost" onClick={() => setShowHistory((x) => !x)}>{t('history')} ({events?.length ?? 0})</Button>
          {showHistory && (
            <Card className="space-y-2 text-xs">
              {events?.map((e) => (
                <div key={e.seq} className="border-b border-slate-100 pb-1 dark:border-navy-800">
                  <p className="font-semibold text-navy-900 dark:text-white">{fmtDateTime(e.at, lang)} · {e.type}</p>
                  <p className="break-all font-mono text-xs text-slate-600">{e.detail}</p>
                </div>
              ))}
            </Card>
          )}
        </Section>

        <Button variant="danger" icon="trash" block onClick={async () => { if (window.confirm(t('confirm_delete_job'))) { await deleteJob(job.id); back(); } }}>
          {t('delete_job')}
        </Button>
      </main>

      <Sheet open={signing} onClose={() => setSigning(false)} title={t('signature')}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('sign_ack')}</p>
          <Field label={t('signer_name')} value={signer} onChange={setSigner} />
          <SignaturePad onSave={saveSignature} />
        </div>
      </Sheet>
      {viewing && <PhotoSheet photo={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function PhotoSheet({ photo, onClose }: { photo: PhotoMeta; onClose: () => void }) {
  const { t, lang } = useApp();
  const url = usePreviewUrl(photo.id);
  const [caption, setCaption] = useState(photo.caption);
  const gpsTxt = photo.gps ? fmtGps(photo.gps) : photo.gpsStatus === 'denied' ? t('gps_denied') : t('gps_unavailable');
  return (
    <Sheet open onClose={onClose} title={t(`stage_${photo.stage}` as StrKey)}>
      <div className="space-y-3">
        {url ? <img src={url} alt="" className="w-full rounded-2xl" /> : <Empty>…</Empty>}
        <Card className="space-y-1 text-sm dark:text-slate-100">
          <p><b>{t('time')}:</b> {fmtDateTime(photo.capturedAt, lang)} ({fmtTzOffset(photo.capturedAt)})</p>
          <p><b>{t('gps')}:</b> {gpsTxt}</p>
          {photo.gps && (
            <a className="font-semibold text-brand" href={`https://www.google.com/maps?q=${photo.gps.lat},${photo.gps.lng}`} target="_blank" rel="noreferrer">
              Map →
            </a>
          )}
          <p><b>{photo.source === 'camera' ? t('source_camera') : t('source_import')}</b> · {photo.width}×{photo.height} · {fmtBytes(photo.bytes)}</p>
          {photo.source === 'import' && <p className="text-xs text-slate-600">{t('import_note')}</p>}
          <p className="break-all font-mono text-xs"><b>SHA-256</b> {photo.sha256}</p>
        </Card>
        <Field label={t('caption')} value={caption} onChange={setCaption} onBlur={() => caption !== photo.caption && setPhotoCaption(photo, caption)} />
        <Button variant="danger" icon="trash" block onClick={async () => { if (window.confirm(t('confirm_delete_photo'))) { await deletePhoto(photo); onClose(); } }}>
          {t('delete')}
        </Button>
      </div>
    </Sheet>
  );
}
