import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import {
  addPhoto,
  addVideo,
  deletePhoto,
  deleteVideo,
  historyHead,
  markReportShared,
  saveRoleSignature,
  saveReport,
  saveSendInfo,
  saveVoiceNote,
  updateJob,
} from '../data/repo';
import { captureNative, getGps, hasNativeVideo, isNative, makePreview, MediaError, readFile, readVideo, recordVideoNative } from '../data/media';
import { buildReportPdf } from '../data/report';
import { copyText, shareReport } from '../data/share';
import { SYNC_ENABLED } from '../data/sync';
import { startVoiceCapture, type VoiceRecorderSession } from '../data/voice';
import { formatStructuredReport } from '../core/aiReport';
import { fmtBytes, fmtDateTime, fmtGps, shortHash } from '../core/format';
import type { DeliveryMethod, PhotoMeta, PhotoStage, ReportRecord, SendInfo } from '../core/types';
import { Button, Card, Chip, Field, Header, Icon, Section, Select, Sheet, TextArea, Thumb } from '../ui/kit';
import { SendVideoButton, VideoPreview } from '../ui/VideoPreview';
import { SignaturePad } from '../ui/SignaturePad';
import { useApp } from '../ui/store';

const STEPS = [
  { id: 0, label: '1. Photos & Video' },
  { id: 1, label: '2. Send Info' },
  { id: 2, label: '3. Voice & AI' },
  { id: 3, label: '4. Signatures' },
  { id: 4, label: '5. PDF & Send' },
] as const;

const REQUIRED_STAGES: { stage: PhotoStage; title: string; subtitle: string }[] = [
  { stage: 'before', title: '1. BEFORE', subtitle: 'Original condition before work starts' },
  { stage: 'during', title: '2. WORK IN PROGRESS', subtitle: 'Repair or installation underway' },
  { stage: 'after', title: '3. AFTER', subtitle: 'Completed work & site condition' },
];

const EMPTY_SEND: SendInfo = {
  recipientName: '',
  recipientCompany: '',
  recipientEmail: '',
  recipientPhone: '',
  referenceNo: '',
  deliveryMethod: 'email',
  deliveryNotes: '',
};

export function RecordJob({ jobId }: { jobId: string }) {
  const { t, back, go, settings, lang, toast } = useApp();
  const job = useLiveQuery(() => db.jobs.get(jobId), [jobId]);
  const photos = useLiveQuery(() => db.photos.where('jobId').equals(jobId).sortBy('capturedAt'), [jobId]) ?? [];
  const videos = useLiveQuery(() => db.videos.where('jobId').equals(jobId).sortBy('capturedAt'), [jobId]) ?? [];
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), []) ?? [];
  const reports = useLiveQuery(() => db.reports.where('jobId').equals(jobId).reverse().sortBy('version'), [jobId]) ?? [];

  const [step, setStep] = useState<number>(0);
  const [stepSynced, setStepSynced] = useState(false);
  const [busy, setBusy] = useState(false);

  // Media file inputs
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const videoUploadRef = useRef<HTMLInputElement>(null);
  const [pendingStage, setPendingStage] = useState<PhotoStage>('before');
  const [retake, setRetake] = useState<PhotoMeta | null>(null);
  const replaceRef = useRef<PhotoMeta | undefined>(undefined);

  // Send / Recipient info state
  const [sendForm, setSendForm] = useState<SendInfo>(EMPTY_SEND);
  const [customerName, setCustomerName] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [formLoaded, setFormLoaded] = useState(false);

  // Voice state
  const [recording, setRecording] = useState(false);
  const [remainingSec, setRemainingSec] = useState(15);
  const [transcript, setTranscript] = useState('');
  const [preserveAudio, setPreserveAudio] = useState(true);
  const [lastDurationSec, setLastDurationSec] = useState(0);
  const [lastAudio, setLastAudio] = useState<{ bytes: ArrayBuffer; mime: string } | null>(null);
  const voiceSessionRef = useRef<VoiceRecorderSession | null>(null);

  // Signature state
  const [techName, setTechName] = useState('');
  const [custSignerName, setCustSignerName] = useState('');
  const [signRole, setSignRole] = useState<'technician' | 'customer'>('technician');

  // Finalized PDF state
  const [generatedRec, setGeneratedRec] = useState<ReportRecord | null>(null);

  useEffect(() => {
    if (!job || stepSynced) return;
    if (typeof job.wizardStep === 'number' && job.wizardStep >= 0 && job.wizardStep <= 4) {
      setStep(job.wizardStep);
    }
    setStepSynced(true);
  }, [job, stepSynced]);

  useEffect(() => {
    if (!job || formLoaded) return;
    setSendForm(job.sendInfo ?? EMPTY_SEND);
    setCustomerName(job.customerName || '');
    setSiteAddress(job.siteAddress || '');
    setTranscript(job.voiceTranscript || '');
    setPreserveAudio(job.preserveVoiceAudio ?? true);
    setTechName(job.technicianSignature?.signerName || job.worker || settings.worker || '');
    setCustSignerName(job.customerSignature?.signerName || job.sendInfo?.recipientName || job.customerName || '');
    setFormLoaded(true);
  }, [job, formLoaded, settings.worker]);

  useEffect(() => {
    return () => {
      void voiceSessionRef.current?.stop();
    };
  }, []);

  if (!job) return null;

  const setWizardStep = async (next: number) => {
    setStep(next);
    await updateJob(job.id, { wizardStep: next }, 'wizard_step', `step_${next}`);
  };

  const photoForStage = (stage: PhotoStage): PhotoMeta | undefined =>
    photos.filter((p) => p.stage === stage).slice(-1)[0];

  const handleCapturePhoto = async (stage: PhotoStage, replaceExisting?: PhotoMeta) => {
    setPendingStage(stage);
    setRetake(null);
    replaceRef.current = replaceExisting;
    if (isNative()) {
      setBusy(true);
      try {
        const [raw, gpsRes] = await Promise.all([captureNative(), getGps()]);
        if (!raw) return;
        const { preview, width, height } = await makePreview(raw);
        await addPhoto({
          jobId: job.id,
          stage,
          source: 'camera',
          fileName: raw.fileName,
          mime: raw.mime,
          original: raw.bytes,
          preview,
          width,
          height,
          gps: gpsRes.gps,
          gpsStatus: gpsRes.status,
        });
        if (replaceExisting) await deletePhoto(replaceExisting);
        toast(`${stage.toUpperCase()} photo saved locally`);
      } catch (e) {
        toast(`Camera error: ${(e as Error).message}`, 'err');
      } finally {
        setBusy(false);
      }
      return;
    }
    photoInputRef.current?.click();
  };

  const onPhotoFilePicked = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const [raw, gpsRes] = await Promise.all([readFile(file), getGps()]);
      const { preview, width, height } = await makePreview(raw);
      await addPhoto({
        jobId: job.id,
        stage: pendingStage,
        source: 'import',
        fileName: raw.fileName,
        mime: raw.mime,
        original: raw.bytes,
        preview,
        width,
        height,
        gps: gpsRes.gps,
        gpsStatus: gpsRes.status,
      });
      if (replaceRef.current) await deletePhoto(replaceRef.current);
      toast(`${pendingStage.toUpperCase()} photo saved locally`);
    } catch (e) {
      toast(`Photo error: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  const onVideoFilePicked = async (file: File | undefined, source: 'camera' | 'import'): Promise<boolean> => {
    if (!file) return false;
    setBusy(true);
    try {
      const gpsP = source === 'camera' ? getGps() : Promise.resolve({ gps: null, status: 'unavailable' as const });
      const { bytes, mime, fileName, durationSec } = await readVideo(file);
      const { gps, status } = await gpsP;
      await addVideo({ jobId: job.id, source, fileName, mime, original: bytes, durationSec, gps, gpsStatus: status });
      toast('Video saved on this phone. Next, confirm Send Info.');
      return true;
    } catch (e) {
      toast(e instanceof MediaError ? t('video_too_large') : `Video error: ${(e as Error).message}`, 'err');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const recordVideo = async () => {
    if (!hasNativeVideo()) {
      videoInputRef.current?.click();
      return;
    }
    setBusy(true);
    try {
      const result = await recordVideoNative((file) => onVideoFilePicked(file, 'camera'));
      if (result === 'kept') toast(t('video_kept_in_photos'), 'err');
      if (result === 'failed') toast(t('err_generic'), 'err');
    } catch (e) {
      toast(e instanceof MediaError ? t('camera_denied') : `${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  const persistSendInfo = async (advance = false) => {
    setBusy(true);
    try {
      const finalCustomer = customerName.trim() || sendForm.recipientName.trim();
      await updateJob(job.id, {
        customerName: finalCustomer,
        siteAddress: siteAddress.trim(),
        customerRef: sendForm.referenceNo.trim() || job.customerRef,
      });
      await saveSendInfo(job.id, sendForm);
      if (!custSignerName && sendForm.recipientName.trim()) {
        setCustSignerName(sendForm.recipientName.trim());
      }
      toast('Send / recipient info saved');
      if (advance) await setWizardStep(2);
    } finally {
      setBusy(false);
    }
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      const res = await voiceSessionRef.current?.stop();
      voiceSessionRef.current = null;
      setRecording(false);
      if (res) {
        if (res.transcript) setTranscript(res.transcript);
        setLastDurationSec(res.durationSec);
        if (res.audio) setLastAudio({ bytes: res.audio, mime: res.mime ?? 'audio/webm' });
      }
      return;
    }
    setRecording(true);
    setRemainingSec(15);
    try {
      voiceSessionRef.current = await startVoiceCapture({
        lang,
        maxSeconds: 15,
        onTick: (_elapsed, rem) => setRemainingSec(rem),
        onTranscript: (txt) => setTranscript(txt),
        onDone: (res) => {
          voiceSessionRef.current = null;
          setRecording(false);
          setRemainingSec(0);
          if (res.transcript) setTranscript(res.transcript);
          setLastDurationSec(res.durationSec);
          if (res.audio) setLastAudio({ bytes: res.audio, mime: res.mime ?? 'audio/webm' });
        },
      });
    } catch (e) {
      setRecording(false);
      toast(`Microphone unavailable: ${(e as Error).message}`, 'err');
    }
  };

  const runStructuredFormat = async (advance = false) => {
    setBusy(true);
    try {
      const cleanTranscript = transcript.trim();
      await saveVoiceNote({
        jobId: job.id,
        transcript: cleanTranscript,
        durationSec: lastDurationSec || 15,
        preservedAudio: preserveAudio,
        audio: lastAudio?.bytes,
        mime: lastAudio?.mime,
      });
      const structured = await formatStructuredReport(cleanTranscript, {
        customerName: customerName || job.customerName,
        siteAddress: siteAddress || job.siteAddress,
        material: job.material,
        sendInfo: sendForm,
      });
      await updateJob(
        job.id,
        {
          structuredReport: structured,
          notes: structured.workPerformed || job.notes,
          material: structured.materialsUsed.join(', ') || job.material,
        },
        'report_formatted',
        `${structured.generatedBy} flags=${structured.flaggedItems.length}`,
      );
      toast('Structured report formatted');
      if (advance) await setWizardStep(3);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSignature = async (png: string) => {
    const name = signRole === 'technician' ? techName.trim() : custSignerName.trim();
    if (!name) {
      toast('Enter printed signer name first', 'err');
      return;
    }
    setBusy(true);
    try {
      await saveRoleSignature(job.id, signRole, name, png, job.reportCount + 1);
      toast(`${signRole === 'technician' ? 'Technician' : 'Customer'} signature saved`);
      if (signRole === 'technician') setSignRole('customer');
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePdf = async () => {
    setBusy(true);
    try {
      const freshJob = (await db.jobs.get(job.id)) ?? job;
      const photoRows = await db.photos.where('jobId').equals(job.id).sortBy('capturedAt');
      const photoInputs = [];
      for (const meta of photoRows) {
        const d = await db.photoData.get(meta.id);
        if (d) photoInputs.push({ meta, preview: d.preview });
      }
      const videoRows = await db.videos.where('jobId').equals(job.id).sortBy('capturedAt');
      const head = await historyHead(job.id);
      const nextVersion = freshJob.reportCount + 1;
      const pdf = buildReportPdf({
        job: freshJob,
        photos: photoInputs,
        videos: videoRows,
        settings,
        lang,
        version: nextVersion,
        history: head,
      });
      const rec = await saveReport(freshJob, pdf);
      setGeneratedRec(rec);
      toast(`JobSeal PDF v${rec.version} saved on this phone`);
    } catch (e) {
      toast(`PDF error: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  const latestRec = generatedRec ?? reports[0] ?? null;

  const handleSharePdf = async () => {
    if (!latestRec) return;
    setBusy(true);
    try {
      const data = await db.reportData.get(latestRec.id);
      if (!data) throw new Error('PDF not found locally');
      const ok = await shareReport(latestRec, data.pdf, { lang, companyName: settings.companyName });
      if (ok) {
        await markReportShared(latestRec);
        if (job.sendInfo) {
          await saveSendInfo(job.id, { ...job.sendInfo, sentAt: Date.now() });
        }
        toast('Report shared & logged');
      }
    } catch (e) {
      toast(`Share error: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  /** The share sheet attaches the PDF; a mailto: link cannot. */
  const handleEmailRecipient = async () => {
    const dest = job.sendInfo?.recipientEmail?.trim();
    if (dest) toast((await copyText(dest)) ? `Choose Mail, then paste ${dest}` : `Choose Mail, then enter ${dest}`);
    await handleSharePdf();
  };

  const handlePrintPdf = async () => {
    if (!latestRec) return;
    const data = await db.reportData.get(latestRec.id);
    if (!data) return;
    const url = URL.createObjectURL(new Blob([data.pdf], { type: 'application/pdf' }));
    const w = window.open(url, '_blank');
    if (w) {
      w.addEventListener('load', () => {
        try {
          w.print();
        } catch {
          /* ignore */
        }
      });
    } else {
      window.print();
    }
  };

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  return (
    <>
      <Header
        title={`Record Job · ${job.jobSealId ?? job.ticketNo}`}
        subtitle={`${fmtDateTime(job.createdAt, lang)}${job.gps ? ` · GPS ${fmtGps(job.gps)}` : ' · Offline Draft Saved'}`}
        onBack={back}
        right={
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${offline ? 'bg-amber-500 text-navy-950' : 'bg-emerald-500 text-white'}`}>
            {offline ? 'OFFLINE' : 'ONLINE'}
          </span>
        }
      />

      <main className="space-y-4 p-4 pb-10">
        {/* Stepper chips */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {STEPS.map((s) => (
            <Chip key={s.id} active={step === s.id} onClick={() => void setWizardStep(s.id)}>
              {s.label}
            </Chip>
          ))}
        </div>

        {/* STEP 0: 3 PHOTOS + PROOF VIDEO */}
        {step === 0 && (
          <div className="space-y-4">
            <Section title="Step 1: Capture 3 Proof Photos (Before / WIP / After)">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {REQUIRED_STAGES.map(({ stage, title, subtitle }) => {
                  const existing = photoForStage(stage);
                  const count = photos.filter((p) => p.stage === stage).length;
                  return (
                    <Card key={stage} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-bold text-navy-900 dark:text-white">{title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
                        </div>
                        {existing && <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">{count > 1 ? `${count} photos` : 'Saved'}</span>}
                      </div>
                      {existing ? (
                        <div className="space-y-2">
                          <Thumb photoId={existing.id} className="h-40 w-full rounded-xl" />
                          <p className="font-mono text-[11px] text-slate-500">SHA-256 {shortHash(existing.sha256)}</p>
                          <Button size="md" block icon="camera" disabled={busy} onClick={() => setRetake(existing)}>
                            Retake {title}
                          </Button>
                        </div>
                      ) : (
                        <Button variant="primary" size="lg" block icon="camera" disabled={busy} onClick={() => void handleCapturePhoto(stage)}>
                          Capture {title}
                        </Button>
                      )}
                    </Card>
                  );
                })}
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void onPhotoFilePicked(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </Section>

            <Section title="Proof Video (Optional — SHA-256 Hashed)">
              <Card className="space-y-3 border-brand/40">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Record a walkthrough proof video on-site. Immediately after recording, Step 2 captures the exact recipient and destination where this proof is being sent.
                </p>
                <Button variant="primary" size="lg" block icon="video" disabled={busy} onClick={() => void recordVideo()}>
                  {videos.length > 0 ? 'Record Another Proof Video' : 'Record Proof Video'}
                </Button>
                <Button size="lg" block icon="video" disabled={busy} onClick={() => videoUploadRef.current?.click()}>
                  Upload Video From Phone
                </Button>
                <input
                  ref={videoUploadRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    void onVideoFilePicked(e.target.files?.[0], 'import');
                    e.target.value = '';
                  }}
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    void onVideoFilePicked(e.target.files?.[0], 'camera');
                    e.target.value = '';
                  }}
                />
                {videos.map((v) => (
                  <div key={v.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-navy-700">
                    <VideoPreview video={v} />
                    <SendVideoButton video={v} />
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        {v.fileName} · {v.durationSec}s · {fmtBytes(v.bytes)}
                      </span>
                      <button type="button" className="font-semibold text-red-600" onClick={() => { if (window.confirm(t('confirm_delete_video'))) void deleteVideo(v); }}>
                        Remove
                      </button>
                    </div>
                    <p className="break-all font-mono text-[11px] text-slate-500">SHA-256 {v.sha256}</p>
                  </div>
                ))}
                {videos.length > 0 && (
                  <div className="rounded-xl bg-sky-50 p-3 text-sm font-semibold text-sky-900 dark:bg-sky-950/50 dark:text-sky-100">
                    Proof video saved locally. Tap below to enter the recipient &amp; send-to info for this proof.
                  </div>
                )}
              </Card>
            </Section>

            <Button variant="primary" size="lg" block icon="send" onClick={() => void setWizardStep(1)}>
              Next: Enter Send / Recipient Info →
            </Button>
          </div>
        )}

        <Sheet open={retake !== null} onClose={() => setRetake(null)} title="Keep this photo?">
          {retake && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Keeping both is safer: this one stays as evidence and both appear in the report.
              </p>
              <Button variant="primary" size="lg" block icon="camera" onClick={() => void handleCapturePhoto(retake.stage)}>
                Keep both
              </Button>
              <Button variant="danger" size="lg" block icon="trash" onClick={() => void handleCapturePhoto(retake.stage, retake)}>
                Replace and delete this photo
              </Button>
            </div>
          )}
        </Sheet>

        {/* STEP 1: SEND / RECIPIENT INFO */}
        {step === 1 && (
          <div className="space-y-4">
            <Section title="Step 2: Where Is This Proof Being Sent?">
              <Card className="space-y-3 border-brand/50">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Every proof video, photo set, and PDF report is stamped with the exact recipient and destination below.
                </p>

                {customers.length > 0 && (
                  <Select
                    label="Quick-Fill From Saved Customers"
                    value=""
                    onChange={(id) => {
                      const c = customers.find((x) => x.id === id);
                      if (!c) return;
                      setCustomerName(c.name);
                      setSiteAddress(c.address || siteAddress);
                      setSendForm((prev) => ({
                        ...prev,
                        recipientName: c.name,
                        recipientEmail: c.email || prev.recipientEmail,
                        recipientPhone: c.phone || prev.recipientPhone,
                      }));
                    }}
                    options={[{ value: '', label: 'Select a customer (optional)...' }, ...customers.map((c) => ({ value: c.id, label: `${c.name}${c.email ? ` (${c.email})` : ''}` }))]}
                  />
                )}

                <Field
                  label="Recipient Name (Who is receiving this proof?)"
                  placeholder="e.g., Sarah Jenkins (Property Manager)"
                  value={sendForm.recipientName}
                  onChange={(v) => setSendForm((p) => ({ ...p, recipientName: v }))}
                />
                <Field
                  label="Recipient Company / Insurer / GC"
                  placeholder="e.g., Apex Facilities Management"
                  value={sendForm.recipientCompany}
                  onChange={(v) => setSendForm((p) => ({ ...p, recipientCompany: v }))}
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field
                    label="Send-To Email Address"
                    type="email"
                    inputMode="email"
                    placeholder="claims@company.com"
                    value={sendForm.recipientEmail}
                    onChange={(v) => setSendForm((p) => ({ ...p, recipientEmail: v }))}
                  />
                  <Field
                    label="Send-To Phone / SMS"
                    type="tel"
                    inputMode="tel"
                    placeholder="+1 (555) 234-5678"
                    value={sendForm.recipientPhone}
                    onChange={(v) => setSendForm((p) => ({ ...p, recipientPhone: v }))}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field
                    label="Claim / Work Order / PO Reference #"
                    placeholder="e.g., WO-48219"
                    value={sendForm.referenceNo}
                    onChange={(v) => setSendForm((p) => ({ ...p, referenceNo: v }))}
                  />
                  <Select
                    label="Delivery Method"
                    value={sendForm.deliveryMethod}
                    onChange={(v) => setSendForm((p) => ({ ...p, deliveryMethod: v as DeliveryMethod }))}
                    options={[
                      { value: 'email', label: 'Email (PDF + Proof Summary)' },
                      { value: 'share', label: 'OS Share Sheet (AirDrop / Messages / Drive)' },
                      { value: 'sms', label: 'Text Message (PDF)' },
                      { value: 'print', label: 'Print Hard Copy' },
                    ]}
                  />
                </div>
                <Field
                  label="Customer Name (for Report Header)"
                  placeholder="Defaults to Recipient Name if blank"
                  value={customerName}
                  onChange={setCustomerName}
                />
                <Field
                  label="Jobsite Address"
                  placeholder="123 Main St, Suite 200"
                  value={siteAddress}
                  onChange={setSiteAddress}
                />
                <TextArea
                  label="Delivery / Routing Notes"
                  placeholder="e.g., CC billing department upon completion"
                  value={sendForm.deliveryNotes}
                  onChange={(v) => setSendForm((p) => ({ ...p, deliveryNotes: v }))}
                />

                {(sendForm.recipientName || sendForm.recipientEmail || sendForm.recipientPhone) && (
                  <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100">
                    <p className="font-bold">Proof Destination Confirmed:</p>
                    <p>
                      {[sendForm.recipientName, sendForm.recipientCompany].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-xs">
                      Via <strong>{sendForm.deliveryMethod.toUpperCase()}</strong> →{' '}
                      {[sendForm.recipientEmail, sendForm.recipientPhone].filter(Boolean).join(' / ') || 'Direct Share'}
                      {sendForm.referenceNo ? ` · Ref #${sendForm.referenceNo}` : ''}
                    </p>
                  </div>
                )}
              </Card>
            </Section>

            <div className="flex gap-3">
              <Button className="flex-1" onClick={() => void setWizardStep(0)}>
                ← Back
              </Button>
              <Button className="flex-[2]" variant="primary" size="lg" disabled={busy} onClick={() => void persistSendInfo(true)}>
                Save Send Info &amp; Continue →
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: 15-SECOND VOICE DESCRIPTION & AI/OFFLINE STRUCTURED REPORT */}
        {step === 2 && (
          <div className="space-y-4">
            <Section title="Step 3: 15-Second Voice Description">
              <Card className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Tap and speak naturally — e.g. <em>&ldquo;Replaced 2-inch copper elbow, tested pressure at 60 PSI, no leaks.&rdquo;</em> Works offline and never invents technical details.
                </p>

                <Button
                  variant={recording ? 'danger' : 'primary'}
                  size="xl"
                  block
                  icon="mic"
                  onClick={() => void toggleVoiceRecording()}
                >
                  {recording ? `STOP RECORDING (${remainingSec}s left)` : 'RECORD 15s VOICE'}
                </Button>

                <label className="flex items-center gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    className="h-5 w-5 rounded"
                    checked={preserveAudio}
                    onChange={(e) => setPreserveAudio(e.target.checked)}
                  />
                  Preserve original voice audio locally (SHA-256 hashed)
                </label>

                <TextArea
                  label="Editable Voice Transcription"
                  placeholder="Speak above or type your job description directly..."
                  value={transcript}
                  onChange={setTranscript}
                />

                <Button variant="secondary" size="lg" block disabled={busy} onClick={() => void runStructuredFormat(false)}>
                  Format Structured Report (Offline / AI)
                </Button>
              </Card>
            </Section>

            {job.structuredReport && (
              <Section title={`Structured Report (${job.structuredReport.generatedBy === 'ai' ? 'Cloud AI' : 'Offline Engine'})`}>
                <Card className="space-y-2 text-sm">
                  <p>
                    <strong>Work Performed:</strong> {job.structuredReport.workPerformed || '—'}
                  </p>
                  {job.structuredReport.materialsUsed.length > 0 && (
                    <p>
                      <strong>Materials Used:</strong> {job.structuredReport.materialsUsed.join(', ')}
                    </p>
                  )}
                  {job.structuredReport.equipment.length > 0 && (
                    <p>
                      <strong>Equipment:</strong> {job.structuredReport.equipment.join(', ')}
                    </p>
                  )}
                  {job.structuredReport.measurements.length > 0 && (
                    <p>
                      <strong>Measurements / Readings:</strong> {job.structuredReport.measurements.join(', ')}
                    </p>
                  )}
                  {job.structuredReport.inspectionResults.length > 0 && (
                    <p>
                      <strong>Inspection &amp; Test Results:</strong> {job.structuredReport.inspectionResults.join('; ')}
                    </p>
                  )}
                  {job.structuredReport.flaggedItems.length > 0 && (
                    <div className="mt-2 rounded-xl bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                      <p className="font-bold">Flagged for Confirmation (Not Fabricated):</p>
                      <ul className="list-disc pl-5">
                        {job.structuredReport.flaggedItems.map((f, idx) => (
                          <li key={idx}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Card>
              </Section>
            )}

            <div className="flex gap-3">
              <Button className="flex-1" onClick={() => void setWizardStep(1)}>
                ← Back
              </Button>
              <Button className="flex-[2]" variant="primary" size="lg" disabled={busy} onClick={() => void runStructuredFormat(true)}>
                Save Report &amp; Sign →
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: FINGER SIGNATURES */}
        {step === 3 && (
          <div className="space-y-4">
            <Section title="Step 4: Finger Signatures (Bound to Report Version)">
              <div className="flex gap-2">
                <Chip active={signRole === 'technician'} onClick={() => setSignRole('technician')}>
                  Technician {job.technicianSignature ? '✓' : ''}
                </Chip>
                <Chip active={signRole === 'customer'} onClick={() => setSignRole('customer')}>
                  Customer (Optional) {job.customerSignature ? '✓' : ''}
                </Chip>
              </div>

              <Card className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Signing Role: {signRole} · Report Version v{job.reportCount + 1}
                </p>
                <Field
                  label={signRole === 'technician' ? 'Technician Printed Name' : 'Customer Printed Name'}
                  placeholder="Enter full printed name"
                  value={signRole === 'technician' ? techName : custSignerName}
                  onChange={signRole === 'technician' ? setTechName : setCustSignerName}
                />
                <SignaturePad onSave={(png) => void handleSaveSignature(png)} />
              </Card>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {job.technicianSignature && (
                  <Card className="space-y-1 text-xs">
                    <p className="font-bold text-emerald-700 dark:text-emerald-300">Technician Signed ✓</p>
                    <img src={job.technicianSignature.png} alt="Technician signature" className="h-20 rounded border bg-white" />
                    <p>{job.technicianSignature.signerName} · v{job.technicianSignature.reportVersion ?? 1}</p>
                    <p className="font-mono text-[10px] text-slate-500">SHA-256 {shortHash(job.technicianSignature.sha256)}</p>
                  </Card>
                )}
                {job.customerSignature && (
                  <Card className="space-y-1 text-xs">
                    <p className="font-bold text-emerald-700 dark:text-emerald-300">Customer Signed ✓</p>
                    <img src={job.customerSignature.png} alt="Customer signature" className="h-20 rounded border bg-white" />
                    <p>{job.customerSignature.signerName} · v{job.customerSignature.reportVersion ?? 1}</p>
                    <p className="font-mono text-[10px] text-slate-500">SHA-256 {shortHash(job.customerSignature.sha256)}</p>
                  </Card>
                )}
              </div>
            </Section>

            <div className="flex gap-3">
              <Button className="flex-1" onClick={() => void setWizardStep(2)}>
                ← Back
              </Button>
              <Button className="flex-[2]" variant="primary" size="lg" onClick={() => void setWizardStep(4)}>
                Next: Generate PDF &amp; Send →
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: AUTOMATIC BRANDED PDF GENERATION & SEND */}
        {step === 4 && (
          <div className="space-y-4">
            <Section title="Step 5: Branded JobSeal PDF & Delivery">
              <Card className="space-y-3">
                <div className="rounded-xl bg-slate-100 p-3 text-sm dark:bg-navy-950">
                  <p className="font-bold text-navy-900 dark:text-white">Proof Package Summary</p>
                  <p>JobSeal ID: <strong>{job.jobSealId ?? job.ticketNo}</strong></p>
                  <p>Photos: <strong>{photos.length}</strong> · Proof Videos: <strong>{videos.length}</strong></p>
                  <p>
                    Sending To:{' '}
                    <strong>
                      {[job.sendInfo?.recipientName, job.sendInfo?.recipientCompany, job.sendInfo?.recipientEmail || job.sendInfo?.recipientPhone]
                        .filter(Boolean)
                        .join(' · ') || 'Not specified (tap Step 2 to add)'}
                    </strong>
                  </p>
                  {job.sendInfo?.referenceNo && <p>Reference #: <strong>{job.sendInfo.referenceNo}</strong></p>}
                </div>

                <Button variant="primary" size="xl" block icon="file" disabled={busy} onClick={() => void handleGeneratePdf()}>
                  {latestRec ? `Generate New Version (v${job.reportCount + 1})` : 'Generate Branded JobSeal PDF'}
                </Button>
              </Card>

              {latestRec && (
                <Card className="space-y-3 border-emerald-500/60">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                    <Icon name="shield" className="h-6 w-6" />
                    <p className="font-bold">
                      {latestRec.fileName} · {fmtBytes(latestRec.bytes)} · ECDSA Signed
                    </p>
                  </div>
                  <p className="break-all font-mono text-[11px] text-slate-500">PDF SHA-256: {latestRec.sha256}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {!SYNC_ENABLED
                      ? 'Saved on this phone'
                      : latestRec.serverReceiptAt
                        ? `Synced · Server receipt ${fmtDateTime(latestRec.serverReceiptAt, lang)}`
                        : 'Saved on this phone · Will sync when online'}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Button variant="primary" icon="share" disabled={busy} onClick={() => void handleSharePdf()}>
                      Share / Send PDF
                    </Button>
                    <Button variant="secondary" icon="send" disabled={busy} onClick={() => void handleEmailRecipient()}>
                      Email Recipient
                    </Button>
                    <Button variant="secondary" icon="printer" onClick={() => void handlePrintPdf()}>
                      Print PDF
                    </Button>
                  </div>
                </Card>
              )}
            </Section>

            <div className="flex gap-3">
              <Button className="flex-1" onClick={() => void setWizardStep(3)}>
                ← Back
              </Button>
              <Button className="flex-1" onClick={() => go({ name: 'job', jobId: job.id })}>
                Open Full Job Record
              </Button>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
