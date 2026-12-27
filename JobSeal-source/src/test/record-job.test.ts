import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../data/db';
import {
  addPhoto,
  addVideo,
  createJob,
  getSettings,
  getUnfinishedRecordDraft,
  historyHead,
  saveReport,
  saveRoleSignature,
  saveSendInfo,
  saveVoiceNote,
  updateJob,
  verifyJob,
} from '../data/repo';
import { formatStructuredReportOffline } from '../core/aiReport';
import { verifyReportManifest } from '../core/manifest';
import { buildReportPdf } from '../data/report';
import { exportBackup, importBackup } from '../data/backup';
import { correctFalseReceipts, enqueueSync, getPendingSyncCount, processSyncQueue, type SyncTransport } from '../data/sync';
import { sha256 } from '../core/hash';

const buf = (s: string) => new TextEncoder().encode(s).buffer;
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('JobSeal Offline-First Record Job, Video Proof, Send Info, Manifest & Sync', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('creates an offline draft with JobSeal ID, GPS, and recovers unfinished drafts', async () => {
    const job = await createJob('general', {
      gps: { lat: 37.7749, lng: -122.4194, accuracyM: 8, fixAt: Date.now() },
      gpsStatus: 'ok',
      wizardStep: 1,
    });
    expect(job.jobSealId).toMatch(/^JS-\d{8}-0001$/);
    expect(job.gps?.lat).toBeCloseTo(37.7749);

    const recovered = await getUnfinishedRecordDraft();
    expect(recovered?.id).toBe(job.id);
    expect(recovered?.wizardStep).toBe(1);
  });

  it('formats 15-second voice transcript offline without fabricating missing details', () => {
    const r = formatStructuredReportOffline(
      'replaced 2-inch copper elbow, tested pressure at 60 PSI, no leaks',
      { customerName: '', siteAddress: '' },
    );
    expect(r.generatedBy).toBe('local-offline');
    expect(r.workPerformed).toBe('Replaced 2-inch copper elbow, tested pressure at 60 PSI, no leaks.');
    expect(r.measurements.some((m) => /60\s*PSI/i.test(m))).toBe(true);
    expect(r.materialsUsed.some((m) => /copper elbow/i.test(m))).toBe(true);
    expect(r.inspectionResults.some((t) => /no leaks/i.test(t))).toBe(true);
    expect(r.flaggedItems.some((f) => /Customer name not provided/i.test(f))).toBe(true);
    expect(r.flaggedItems.some((f) => /Jobsite address not provided/i.test(f))).toBe(true);
    expect(r.flaggedItems.some((f) => /Send-to recipient info not provided/i.test(f))).toBe(true);
  });

  it('completes full offline workflow: 3 photos + proof video + send info + voice + dual signatures + branded PDF + ECDSA manifest + idempotent sync', async () => {
    // Step 1: Create offline draft
    const job = await createJob('general', {
      gps: { lat: 40.7128, lng: -74.006, accuracyM: 12, fixAt: Date.now() },
      gpsStatus: 'ok',
      wizardStep: 0,
    });

    // Step 2: Capture 3 photos (Before, WIP, After) + Proof Video offline
    const pBefore = await addPhoto({
      jobId: job.id,
      stage: 'before',
      source: 'camera',
      fileName: 'before.jpg',
      mime: 'image/jpeg',
      original: buf('before-photo-bytes'),
      preview: buf('before-preview'),
      width: 800,
      height: 600,
      gps: job.gps!,
      gpsStatus: 'ok',
    });
    const pDuring = await addPhoto({
      jobId: job.id,
      stage: 'during',
      source: 'camera',
      fileName: 'wip.jpg',
      mime: 'image/jpeg',
      original: buf('wip-photo-bytes'),
      preview: buf('wip-preview'),
      width: 800,
      height: 600,
      gps: job.gps!,
      gpsStatus: 'ok',
    });
    const pAfter = await addPhoto({
      jobId: job.id,
      stage: 'after',
      source: 'camera',
      fileName: 'after.jpg',
      mime: 'image/jpeg',
      original: buf('after-photo-bytes'),
      preview: buf('after-preview'),
      width: 800,
      height: 600,
      gps: job.gps!,
      gpsStatus: 'ok',
    });
    const video = await addVideo({
      jobId: job.id,
      fileName: 'walkthrough.mp4',
      mime: 'video/mp4',
      original: buf('proof-video-binary-payload'),
      durationSec: 18,
      gps: job.gps!,
      gpsStatus: 'ok',
    });
    expect(video.sha256).toBe(await sha256(buf('proof-video-binary-payload')));

    // Step 3: Save Send / Recipient Info right after proof video
    await saveSendInfo(job.id, {
      recipientName: 'Sarah Jenkins',
      recipientCompany: 'Apex Facilities Management',
      recipientEmail: 'claims@apexfm.com',
      recipientPhone: '+15552345678',
      referenceNo: 'WO-48219',
      deliveryMethod: 'email',
      deliveryNotes: 'CC billing upon completion',
    });

    // Step 4: Record 15-second voice note + offline structured report
    await saveVoiceNote({
      jobId: job.id,
      transcript: 'Replaced 2-inch copper elbow, tested pressure at 60 PSI, no leaks',
      durationSec: 14,
      preservedAudio: true,
      audio: buf('fake-webm-audio-bytes'),
      mime: 'audio/webm',
    });
    const structured = formatStructuredReportOffline(
      'Replaced 2-inch copper elbow, tested pressure at 60 PSI, no leaks',
      {
        customerName: 'Sarah Jenkins',
        siteAddress: '123 Main St',
        sendInfo: (await db.jobs.get(job.id))!.sendInfo,
      },
    );
    await updateJob(job.id, {
      customerName: 'Sarah Jenkins',
      siteAddress: '123 Main St',
      structuredReport: structured,
    });

    // Step 5: Dual finger signatures (Technician + Customer) bound to version 1
    await saveRoleSignature(job.id, 'technician', 'Alex Rivera', TINY_PNG, 1);
    await saveRoleSignature(job.id, 'customer', 'Sarah Jenkins', TINY_PNG, 1);

    // Step 6: Generate branded PDF offline + sign ECDSA manifest
    const fresh = (await db.jobs.get(job.id))!;
    const head = await historyHead(job.id);
    const pdf = buildReportPdf({
      job: fresh,
      photos: [],
      videos: [video],
      settings: await getSettings(),
      lang: 'en',
      version: 1,
      history: head,
    });
    expect(pdf.byteLength).toBeGreaterThan(1000);

    const rec = await saveReport(fresh, pdf);
    expect(rec.version).toBe(1);
    expect(rec.sendInfo?.recipientEmail).toBe('claims@apexfm.com');
    expect(rec.manifest).toBeDefined();
    expect(await verifyReportManifest(rec.manifest!)).toBe(true);

    // Draft is cleared once report is generated
    expect(await getUnfinishedRecordDraft()).toBeUndefined();

    // Verify cryptographic integrity of photos, video, audit chain, and ECDSA manifest
    const check = await verifyJob(job.id);
    expect(check.ok).toBe(true);
    expect(check.checkedPhotos).toBe(3);
    expect(check.checkedVideos).toBe(1);
    expect(check.badReportIds).toEqual([]);

    // Offline sync stays queued when offline
    expect(await getPendingSyncCount()).toBe(1);
    const offlineRun = await processSyncQueue(undefined, () => false);
    expect(offlineRun.skippedOffline).toBe(true);
    expect(await getPendingSyncCount()).toBe(1);

    // Duplicate enqueue is idempotent (no duplicate sync queue entries)
    await enqueueSync(job.id, rec.version, rec.id);
    expect(await db.syncQueue.count()).toBe(1);

    // Interrupted upload fails cleanly and keeps local record intact for retry
    let callCount = 0;
    const flakyTransport: SyncTransport = async (payload) => {
      callCount += 1;
      if (callCount === 1) throw new Error('Network connection lost mid-upload');
      return {
        serverReceiptAt: 1798237000000,
        verifiedHashes: payload.hashes,
      };
    };
    const firstAttempt = await processSyncQueue(flakyTransport, () => true);
    expect(firstAttempt.failed).toBe(1);
    expect(await getPendingSyncCount()).toBe(1);

    // Retry succeeds and verifies all hashes (3 photos + 1 video + 1 voice + 1 PDF)
    const retryAttempt = await processSyncQueue(flakyTransport, () => true);
    expect(retryAttempt.synced).toBe(1);
    expect(await getPendingSyncCount()).toBe(0);

    const syncedReport = (await db.reports.get(rec.id))!;
    expect(syncedReport.syncStatus).toBe('synced');
    expect(syncedReport.serverReceiptAt).toBe(1798237000000);
    expect(syncedReport.manifest?.photoHashes.map((h) => h.sha256).sort()).toEqual(
      [pBefore.sha256, pDuring.sha256, pAfter.sha256].sort(),
    );
  });

  it('detects tampered video binary and tampered manifest signature', async () => {
    const job = await createJob('general');
    const video = await addVideo({
      jobId: job.id,
      fileName: 'site.mp4',
      mime: 'video/mp4',
      original: buf('original-video'),
      durationSec: 10,
      gps: null,
      gpsStatus: 'unavailable',
    });
    const head = await historyHead(job.id);
    const pdf = buildReportPdf({
      job: (await db.jobs.get(job.id))!,
      photos: [],
      videos: [video],
      settings: await getSettings(),
      lang: 'en',
      version: 1,
      history: head,
    });
    const rec = await saveReport((await db.jobs.get(job.id))!, pdf);

    // Tamper with stored video bytes
    await db.videoData.put({ id: video.id, original: buf('tampered-video') });
    const check = await verifyJob(job.id);
    expect(check.ok).toBe(false);
    expect(check.badVideoIds).toEqual([video.id]);

    // Tamper with manifest payload
    const forged = { ...rec.manifest!, ticketNo: 'FORGED-999' };
    expect(await verifyReportManifest(forged)).toBe(false);
  });

  it('never claims a sync without a server, and takes back earlier false claims', async () => {
    const job = await createJob('general');
    const make = async () => {
      const fresh = (await db.jobs.get(job.id))!;
      const pdf = buildReportPdf({ job: fresh, photos: [], videos: [], settings: await getSettings(), lang: 'en', version: fresh.reportCount + 1, history: await historyHead(job.id) });
      return saveReport(fresh, pdf);
    };
    const rec = await make();
    expect(await processSyncQueue(undefined, () => true)).toEqual({ synced: 0, failed: 0, skippedOffline: false });
    expect((await db.reports.get(rec.id))!.serverReceiptAt).toBeUndefined();

    // What earlier versions stored
    await db.reports.update(rec.id, { syncStatus: 'synced', serverReceiptAt: 5, manifest: { ...rec.manifest!, serverReceiptAt: 5 } });
    await db.jobs.update(job.id, { syncStatus: 'synced', serverReceiptAt: 5 });
    await db.syncQueue.where('jobId').equals(job.id).modify({ status: 'synced', serverReceiptAt: 5 });
    expect((await verifyJob(job.id)).ok).toBe(false);

    expect(await correctFalseReceipts()).toBe(1);
    const fixed = (await db.reports.get(rec.id))!;
    expect([fixed.syncStatus, fixed.serverReceiptAt]).toEqual(['pending', undefined]);
    expect((await db.jobs.get(job.id))!.serverReceiptAt).toBeUndefined();
    expect((await db.syncQueue.where('jobId').equals(job.id).first())!.status).toBe('pending');
    expect((await verifyJob(job.id)).ok).toBe(true);
    expect(await correctFalseReceipts()).toBe(0);
  });


  it('labels uploaded videos and keeps them through a backup', async () => {
    const job = await createJob('general');
    const v = await addVideo({ jobId: job.id, source: 'import', fileName: 'phone.mov', mime: 'video/quicktime', original: buf('phone-video'), durationSec: 4, gps: null, gpsStatus: 'unavailable' });
    expect(v.source).toBe('import');
    expect(await db.audit.where('jobId').equals(job.id).filter((e) => e.type === 'video_uploaded').count()).toBe(1);

    const backup = await exportBackup();
    await db.videoData.delete(v.id);
    await importBackup(backup);
    expect((await verifyJob(job.id)).ok).toBe(true);

    // A backup made before videos were included must not wipe the saved video.
    const old = JSON.parse(new TextDecoder().decode(backup));
    for (const row of old.tables.videoData) row.original = {};
    await importBackup(new TextEncoder().encode(JSON.stringify(old)).buffer as ArrayBuffer);
    expect((await verifyJob(job.id)).ok).toBe(true);
  });
});
