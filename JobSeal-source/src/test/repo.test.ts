import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db } from '../data/db';
import { addPhoto, createJob, deleteJob, deletePhoto, findReportByHash, getSettings, recentCustomTypes, saveReport, updateJob, verifyJob } from '../data/repo';
import { sha256 } from '../core/hash';
import { emptyLine, getCustomCalcs, saveCustomCalcs } from '../data/custom-calcs';

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe('repository', () => {
  it('keeps custom calculators and skips blank ones', async () => {
    const pool = { id: 'a', name: 'Pool cleaning', unit: '$', lines: [{ label: 'Chlorine', qty: '3', each: '12' }] };
    await saveCustomCalcs([pool, { id: 'b', name: ' ', unit: '', lines: [emptyLine()] }]);
    expect(await getCustomCalcs()).toEqual([pool]);
  });

  it('runs the core proof workflow end to end', async () => {
    const job = await createJob('dump_truck');
    expect(job.ticketNo).toMatch(/^DP-\d{6}-0001$/);
    expect(job.status).toBe('draft');
    expect((await getSettings()).ticketCounter).toBe(1);

    const p = await addPhoto({
      jobId: job.id, stage: 'before', source: 'camera', fileName: 'a.jpg', mime: 'image/jpeg',
      original: bytes('original-photo-bytes'), preview: bytes('preview'), width: 4, height: 3,
      gps: { lat: 45.5, lng: -73.6, accuracyM: 5, fixAt: 1 }, gpsStatus: 'ok',
    });
    expect(p.sha256).toBe(await sha256('original-photo-bytes'));
    expect((await db.jobs.get(job.id))!.status).toBe('in_progress');

    await updateJob(job.id, { completedAt: Date.now() }, 'job_completed');
    expect((await db.jobs.get(job.id))!.status).toBe('proof_captured');

    const fresh = (await db.jobs.get(job.id))!;
    const rec = await saveReport(fresh, bytes('%PDF-fake'));
    expect(rec.version).toBe(1);
    expect((await db.jobs.get(job.id))!.status).toBe('report_generated');
    expect((await findReportByHash(await sha256('%PDF-fake')))?.id).toBe(rec.id);

    await new Promise((r) => setTimeout(r, 2));
    await updateJob(job.id, { notes: 'changed' });
    expect((await db.jobs.get(job.id))!.status).toBe('proof_captured');

    const ok = await verifyJob(job.id);
    expect(ok.ok).toBe(true);
    expect(ok.checkedPhotos).toBe(1);

    await db.photoData.update(p.id, { original: bytes('tampered') });
    const bad = await verifyJob(job.id);
    expect(bad.ok).toBe(false);
    expect(bad.badPhotoIds).toEqual([p.id]);

    const first = await db.audit.where('jobId').equals(job.id).first();
    await db.audit.update(first!.seq!, { detail: 'edited' });
    expect((await verifyJob(job.id)).chainBreakAt).toBe(0);

    await deletePhoto(p);
    await deleteJob(job.id);
    expect(await db.jobs.count()).toBe(0);
    expect(await db.photoData.count()).toBe(0);
    expect(await db.audit.count()).toBe(0);
    expect(await db.reportData.count()).toBe(0);
  });

  it('keeps a typed category and offers it again once', async () => {
    const job = await createJob('general', { customType: '  Pool   cleaning ' });
    expect((await db.jobs.get(job.id))!.customType).toBe('Pool cleaning');
    await createJob('general', { customType: 'pool cleaning' });
    await createJob('general', { customType: '   ' });
    expect((await recentCustomTypes()).map((x) => x.toLowerCase())).toEqual(['pool cleaning']);
    expect((await verifyJob(job.id)).ok).toBe(true);
  });
});
