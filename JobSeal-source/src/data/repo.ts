import { db } from './db';
import { GENESIS, makeEvent, verifyChain } from '../core/audit';
import { newId, sha256 } from '../core/hash';
import { ticketNumber } from '../core/format';
import { cleanCustomType, getTemplate } from '../core/templates';
import { signReportManifest, verifyReportManifest } from '../core/manifest';
import { enqueueSync } from './sync';
import {
  DEFAULT_SETTINGS,
  type Customer,
  type GpsFix,
  type GpsStatus,
  type Job,
  type JobStatus,
  type PhotoMeta,
  type PhotoStage,
  type ReportRecord,
  type SendInfo,
  type Settings,
  type Signature,
  type SignatureRole,
  type VideoMeta,
  type VoiceNoteMeta,
} from '../core/types';

export async function getSettings(): Promise<Settings> {
  const row = await db.kv.get('settings');
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<Settings>) ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await db.kv.put({ key: 'settings', value: next });
  return next;
}

async function lastHash(jobId: string): Promise<string> {
  const last = await db.audit.where('jobId').equals(jobId).last();
  return last?.hash ?? GENESIS;
}

let auditQueue: Promise<unknown> = Promise.resolve();

/** Appends to the job's hash chain. Serialized so concurrent writes can't fork the chain. */
export function logEvent(jobId: string, type: string, detail = ''): Promise<void> {
  const run = auditQueue.then(async () => {
    const ev = await makeEvent(jobId, type, detail, await lastHash(jobId));
    await db.audit.add(ev);
  });
  auditQueue = run.catch(() => undefined);
  return run;
}

export function computeStatus(job: Job, photoCount: number): JobStatus {
  if (job.lastReportAt && job.lastReportAt >= job.updatedAt) {
    return job.lastSharedAt && job.lastSharedAt >= job.lastReportAt ? 'shared' : 'report_generated';
  }
  if (job.completedAt) return 'proof_captured';
  if (photoCount > 0 || job.customerName || job.siteAddress || job.notes || job.signature) return 'in_progress';
  return 'draft';
}

async function refreshStatus(jobId: string): Promise<Job | undefined> {
  const job = await db.jobs.get(jobId);
  if (!job) return undefined;
  const status = computeStatus(job, await db.photos.where('jobId').equals(jobId).count());
  if (status !== job.status) await db.jobs.update(jobId, { status });
  return { ...job, status };
}

export function makeJobSealId(counter: number, at = new Date()): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `JS-${y}${m}${d}-${String(counter).padStart(4, '0')}`;
}

export async function createJob(
  templateId: string,
  init?: { gps?: GpsFix | null; gpsStatus?: GpsStatus; wizardStep?: number; customType?: string },
): Promise<Job> {
  const s = await getSettings();
  const counter = s.ticketCounter + 1;
  await saveSettings({ ticketCounter: counter });
  const now = Date.now();
  const tpl = getTemplate(templateId);
  const customType = cleanCustomType(init?.customType ?? '') || undefined;
  const jobSealId = makeJobSealId(counter, new Date(now));
  const job: Job = {
    id: newId(),
    jobSealId,
    ticketNo: ticketNumber(s.ticketPrefix, counter, new Date(now)),
    templateId: tpl.id,
    customType,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    customerName: '',
    customerRef: '',
    siteAddress: '',
    worker: s.worker,
    gps: init?.gps ?? null,
    gpsStatus: init?.gpsStatus ?? 'unavailable',
    material: '',
    quantity: '',
    quantityUnit: tpl.defaultUnit,
    notes: '',
    checklist: {},
    reportCount: 0,
    syncStatus: 'pending',
    wizardStep: init?.wizardStep,
  };
  await db.jobs.add(job);
  const gpsNote = job.gps ? `${job.gps.lat.toFixed(6)},${job.gps.lng.toFixed(6)}` : job.gpsStatus;
  await logEvent(job.id, 'job_created', `${job.jobSealId} ${job.ticketNo} ${tpl.id}${customType ? ` "${customType}"` : ''} gps=${gpsNote}`);
  return job;
}

/** Job types the user has typed before, most recently used first. */
export async function recentCustomTypes(limit = 6): Promise<string[]> {
  const found = new Map<string, string>();
  await db.jobs.orderBy('updatedAt').reverse().until(() => found.size >= limit).each((j) => {
    const key = j.customType?.toLowerCase();
    if (key && !found.has(key)) found.set(key, j.customType!);
  });
  return [...found.values()];
}

export async function getUnfinishedRecordDraft(): Promise<Job | undefined> {
  const recent = await db.jobs.orderBy('updatedAt').reverse().limit(10).toArray();
  return recent.find((j) => typeof j.wizardStep === 'number' && j.wizardStep >= 0 && j.reportCount === 0);
}

export async function updateJob(id: string, patch: Partial<Job>, eventType = 'details_updated', detail?: string) {
  const changed = Object.keys(patch).filter((k) => k !== 'updatedAt');
  await db.jobs.update(id, { ...patch, updatedAt: Date.now() });
  await logEvent(id, eventType, detail ?? changed.join(','));
  return refreshStatus(id);
}

export async function deleteJob(id: string) {
  await db.transaction(
    'rw',
    [db.jobs, db.photos, db.photoData, db.videos, db.videoData, db.voiceNotes, db.voiceData, db.audit, db.reports, db.reportData, db.syncQueue],
    async () => {
      const photoIds = (await db.photos.where('jobId').equals(id).primaryKeys()) as string[];
      const videoIds = (await db.videos.where('jobId').equals(id).primaryKeys()) as string[];
      const voiceIds = (await db.voiceNotes.where('jobId').equals(id).primaryKeys()) as string[];
      const reportIds = (await db.reports.where('jobId').equals(id).primaryKeys()) as string[];
      await db.photoData.bulkDelete(photoIds);
      await db.photos.bulkDelete(photoIds);
      await db.videoData.bulkDelete(videoIds);
      await db.videos.bulkDelete(videoIds);
      await db.voiceData.bulkDelete(voiceIds);
      await db.voiceNotes.bulkDelete(voiceIds);
      await db.reportData.bulkDelete(reportIds);
      await db.reports.bulkDelete(reportIds);
      await db.syncQueue.where('jobId').equals(id).delete();
      await db.audit.where('jobId').equals(id).delete();
      await db.jobs.delete(id);
    },
  );
}

export interface NewPhoto {
  jobId: string;
  stage: PhotoStage;
  source: 'camera' | 'import';
  fileName: string;
  mime: string;
  original: ArrayBuffer;
  preview: ArrayBuffer;
  width: number;
  height: number;
  gps: GpsFix | null;
  gpsStatus: GpsStatus;
  capturedAt?: number;
}

export async function addPhoto(p: NewPhoto): Promise<PhotoMeta> {
  const hash = await sha256(p.original);
  const meta: PhotoMeta = {
    id: newId(),
    jobId: p.jobId,
    stage: p.stage,
    caption: '',
    capturedAt: p.capturedAt ?? Date.now(),
    source: p.source,
    fileName: p.fileName,
    mime: p.mime,
    bytes: p.original.byteLength,
    width: p.width,
    height: p.height,
    sha256: hash,
    gps: p.gps,
    gpsStatus: p.gpsStatus,
  };
  await db.transaction('rw', db.photos, db.photoData, async () => {
    await db.photos.add(meta);
    await db.photoData.add({ id: meta.id, original: p.original, preview: p.preview });
  });
  const gpsTxt = p.gps ? `${p.gps.lat.toFixed(6)},${p.gps.lng.toFixed(6)}` : p.gpsStatus;
  await updateJob(p.jobId, {}, 'photo_added', `${p.stage} ${p.source} ${hash} ${gpsTxt}`);
  return meta;
}

export async function deletePhoto(photo: PhotoMeta) {
  await db.transaction('rw', db.photos, db.photoData, async () => {
    await db.photos.delete(photo.id);
    await db.photoData.delete(photo.id);
  });
  await updateJob(photo.jobId, {}, 'photo_deleted', `${photo.stage} ${photo.sha256}`);
}

export async function setPhotoCaption(photo: PhotoMeta, caption: string) {
  await db.photos.update(photo.id, { caption });
  await updateJob(photo.jobId, {}, 'caption_updated', photo.sha256);
}

export interface NewVideo {
  jobId: string;
  source?: 'camera' | 'import';
  fileName: string;
  mime: string;
  original: ArrayBuffer;
  durationSec: number;
  gps: GpsFix | null;
  gpsStatus: GpsStatus;
  caption?: string;
  capturedAt?: number;
}

export async function addVideo(v: NewVideo): Promise<VideoMeta> {
  const hash = await sha256(v.original);
  const meta: VideoMeta = {
    id: newId(),
    jobId: v.jobId,
    caption: v.caption ?? '',
    capturedAt: v.capturedAt ?? Date.now(),
    durationSec: v.durationSec,
    source: v.source,
    fileName: v.fileName,
    mime: v.mime,
    bytes: v.original.byteLength,
    sha256: hash,
    gps: v.gps,
    gpsStatus: v.gpsStatus,
  };
  await db.transaction('rw', db.videos, db.videoData, async () => {
    await db.videos.add(meta);
    await db.videoData.add({ id: meta.id, original: v.original });
  });
  const gpsTxt = v.gps ? `${v.gps.lat.toFixed(6)},${v.gps.lng.toFixed(6)}` : v.gpsStatus;
  await updateJob(v.jobId, {}, v.source === 'import' ? 'video_uploaded' : 'video_added', `${v.fileName} ${v.durationSec}s ${hash} ${gpsTxt}`);
  return meta;
}

export async function markVideoShared(video: VideoMeta, sentAs: string) {
  await logEvent(video.jobId, 'video_shared', `${sentAs} original ${video.sha256}`);
}

export async function deleteVideo(video: VideoMeta) {
  await db.transaction('rw', db.videos, db.videoData, async () => {
    await db.videos.delete(video.id);
    await db.videoData.delete(video.id);
  });
  await updateJob(video.jobId, {}, 'video_deleted', `${video.fileName} ${video.sha256}`);
}

export async function saveVoiceNote(params: {
  jobId: string;
  transcript: string;
  durationSec: number;
  preservedAudio: boolean;
  audio?: ArrayBuffer;
  mime?: string;
}): Promise<VoiceNoteMeta> {
  const hash = params.audio && params.preservedAudio
    ? await sha256(params.audio)
    : await sha256(params.transcript);
  const meta: VoiceNoteMeta = {
    id: newId(),
    jobId: params.jobId,
    capturedAt: Date.now(),
    durationSec: params.durationSec,
    mime: params.mime ?? 'audio/webm',
    bytes: params.audio && params.preservedAudio ? params.audio.byteLength : 0,
    sha256: hash,
    transcript: params.transcript,
    preservedAudio: Boolean(params.preservedAudio && params.audio),
  };
  await db.transaction('rw', db.voiceNotes, db.voiceData, async () => {
    await db.voiceNotes.add(meta);
    if (meta.preservedAudio && params.audio) {
      await db.voiceData.add({ id: meta.id, audio: params.audio });
    }
  });
  await updateJob(
    params.jobId,
    {
      voiceTranscript: params.transcript,
      voiceDurationSec: params.durationSec,
      preserveVoiceAudio: meta.preservedAudio,
    },
    'voice_recorded',
    `${params.durationSec}s audio=${meta.preservedAudio} ${hash}`,
  );
  return meta;
}

export async function saveSendInfo(jobId: string, sendInfo: SendInfo) {
  const dest = [sendInfo.recipientName, sendInfo.recipientCompany, sendInfo.recipientEmail || sendInfo.recipientPhone]
    .filter(Boolean)
    .join(' | ');
  return updateJob(
    jobId,
    { sendInfo },
    'send_info_updated',
    `${sendInfo.deliveryMethod} -> ${dest} ref=${sendInfo.referenceNo || 'none'}`,
  );
}

export async function saveRoleSignature(
  jobId: string,
  role: SignatureRole,
  signerName: string,
  png: string,
  reportVersion: number,
): Promise<Signature> {
  const sig: Signature = {
    signerName: signerName.trim(),
    role,
    reportVersion,
    png,
    signedAt: Date.now(),
    sha256: await sha256(png),
  };
  const patch: Partial<Job> =
    role === 'technician'
      ? { technicianSignature: sig, signature: sig }
      : { customerSignature: sig, signature: sig };
  await updateJob(jobId, patch, 'signature_captured', `${role} v${reportVersion} ${sig.signerName} ${sig.sha256}`);
  return sig;
}

export interface VerifyResult {
  ok: boolean;
  checkedPhotos: number;
  checkedVideos: number;
  badPhotoIds: string[];
  missingPhotoIds: string[];
  badVideoIds: string[];
  missingVideoIds: string[];
  badReportIds: string[];
  chainBreakAt: number;
  events: number;
}

export async function verifyJob(jobId: string): Promise<VerifyResult> {
  const photos = await db.photos.where('jobId').equals(jobId).toArray();
  const badPhotoIds: string[] = [];
  const missingPhotoIds: string[] = [];
  for (const p of photos) {
    const data = await db.photoData.get(p.id);
    if (!data) missingPhotoIds.push(p.id);
    else if ((await sha256(data.original)) !== p.sha256) badPhotoIds.push(p.id);
  }
  const videos = await db.videos.where('jobId').equals(jobId).toArray();
  const badVideoIds: string[] = [];
  const missingVideoIds: string[] = [];
  for (const v of videos) {
    const data = await db.videoData.get(v.id);
    if (!data) missingVideoIds.push(v.id);
    else if ((await sha256(data.original)) !== v.sha256) badVideoIds.push(v.id);
  }
  const reports = await db.reports.where('jobId').equals(jobId).toArray();
  const badReportIds: string[] = [];
  for (const r of reports) {
    const rData = await db.reportData.get(r.id);
    if (!rData || (await sha256(rData.pdf)) !== r.sha256) {
      badReportIds.push(r.id);
      continue;
    }
    if (r.manifest) {
      const valid = await verifyReportManifest(r.manifest);
      if (!valid || r.manifest.pdfHash !== r.sha256) badReportIds.push(r.id);
    }
  }
  const events = await db.audit.where('jobId').equals(jobId).sortBy('seq');
  const chainBreakAt = await verifyChain(events);
  return {
    ok:
      badPhotoIds.length === 0 &&
      missingPhotoIds.length === 0 &&
      badVideoIds.length === 0 &&
      missingVideoIds.length === 0 &&
      badReportIds.length === 0 &&
      chainBreakAt === -1,
    checkedPhotos: photos.length,
    checkedVideos: videos.length,
    badPhotoIds,
    missingPhotoIds,
    badVideoIds,
    missingVideoIds,
    badReportIds,
    chainBreakAt,
    events: events.length,
  };
}

export async function historyHead(jobId: string) {
  const events = await db.audit.where('jobId').equals(jobId).count();
  return { hash: await lastHash(jobId), events };
}

export async function saveReport(job: Job, pdf: ArrayBuffer): Promise<ReportRecord> {
  const hash = await sha256(pdf);
  const version = job.reportCount + 1;
  const now = Date.now();
  const photos = await db.photos.where('jobId').equals(job.id).toArray();
  const videos = await db.videos.where('jobId').equals(job.id).toArray();
  const latestVoice = await db.voiceNotes.where('jobId').equals(job.id).last();
  const head = await historyHead(job.id);

  const manifest = await signReportManifest({
    jobId: job.id,
    jobSealId: job.jobSealId ?? job.ticketNo,
    ticketNo: job.ticketNo,
    reportVersion: version,
    deviceReportedAt: now,
    gps: job.gps ?? photos.find((p) => p.gps)?.gps ?? null,
    gpsStatus: job.gpsStatus ?? photos.find((p) => p.gps)?.gpsStatus ?? 'unavailable',
    photoHashes: photos.map((p) => ({ id: p.id, stage: p.stage, sha256: p.sha256 })),
    videoHashes: videos.map((v) => ({ id: v.id, fileName: v.fileName, sha256: v.sha256 })),
    voiceHash: latestVoice?.sha256,
    pdfHash: hash,
    auditHeadHash: head.hash,
    auditEventCount: head.events,
    sendInfo: job.sendInfo,
  });

  const rec: ReportRecord = {
    id: newId(),
    jobId: job.id,
    ticketNo: job.ticketNo,
    version,
    createdAt: now,
    sha256: hash,
    fileName: `JobSeal_${job.ticketNo}_v${version}.pdf`,
    bytes: pdf.byteLength,
    sendInfo: job.sendInfo,
    manifest,
    syncStatus: 'pending',
  };
  await db.transaction('rw', db.reports, db.reportData, async () => {
    await db.reports.add(rec);
    await db.reportData.add({ id: rec.id, pdf });
  });
  await logEvent(job.id, 'report_generated', `v${version} ${hash} manifest=signed`);
  await db.jobs.update(job.id, {
    reportCount: version,
    lastReportAt: now,
    updatedAt: now,
    completedAt: job.completedAt ?? now,
    wizardStep: undefined,
    syncStatus: 'pending',
  });
  await refreshStatus(job.id);
  await enqueueSync(job.id, version, rec.id);
  return rec;
}

export async function markReportShared(rec: ReportRecord) {
  const now = Date.now();
  await db.reports.update(rec.id, { sharedAt: now });
  await logEvent(rec.jobId, 'report_shared', `v${rec.version} ${rec.sha256}`);
  const job = await db.jobs.get(rec.jobId);
  if (job && job.lastReportAt && job.lastReportAt >= job.updatedAt) {
    await db.jobs.update(rec.jobId, { lastSharedAt: now, updatedAt: job.updatedAt });
    await refreshStatus(rec.jobId);
  }
}

export async function findReportByHash(hash: string) {
  return db.reports.where('sha256').equals(hash).first();
}

export async function saveCustomer(c: Partial<Customer> & { name: string }): Promise<Customer> {
  const full: Customer = {
    id: c.id ?? newId(),
    name: c.name.trim(),
    phone: c.phone ?? '',
    email: c.email ?? '',
    address: c.address ?? '',
    notes: c.notes ?? '',
    createdAt: c.createdAt ?? Date.now(),
  };
  await db.customers.put(full);
  return full;
}

export async function deleteCustomer(id: string) {
  await db.customers.delete(id);
}
