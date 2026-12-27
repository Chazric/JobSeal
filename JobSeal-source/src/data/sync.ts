import { db } from './db';
import { newId, sha256 } from '../core/hash';
import type { SyncQueueItem } from '../core/types';
import { logEvent } from './repo';

export interface SyncTransportResult {
  serverReceiptAt: number;
  verifiedHashes: Record<string, string>;
  conflictDetected?: boolean;
}

export type SyncTransport = (payload: {
  idempotencyKey: string;
  jobId: string;
  reportId?: string;
  reportVersion: number;
  hashes: Record<string, string>;
}) => Promise<SyncTransportResult>;

const SYNC_URL = (import.meta.env?.VITE_SYNC_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Without a server, reports live only on this phone and nothing may be called synced. */
export const SYNC_ENABLED = SYNC_URL !== '';

export const defaultSyncTransport: SyncTransport = async (payload) => {
  const res = await fetch(`${SYNC_URL}/api/sync/reports`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': payload.idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Sync HTTP ${res.status}`);
  const data = (await res.json()) as Partial<SyncTransportResult>;
  if (!data.serverReceiptAt || !data.verifiedHashes) throw new Error('The server did not confirm this report');
  return {
    serverReceiptAt: data.serverReceiptAt,
    verifiedHashes: data.verifiedHashes,
    conflictDetected: Boolean(data.conflictDetected),
  };
};

/**
 * Earlier versions marked reports as synced, with a made-up server receipt, when there was no server.
 * Takes those claims back. The job history keeps its original entries and gains a correction.
 */
export async function correctFalseReceipts(): Promise<number> {
  if (SYNC_ENABLED) return 0;
  const reports = await db.reports.filter((r) => r.serverReceiptAt != null || r.syncStatus === 'synced').toArray();
  const jobs = await db.jobs.filter((j) => j.serverReceiptAt != null || j.syncStatus === 'synced').toArray();
  for (const r of reports) {
    // The receipt was added after signing, so removing it makes the signature valid again.
    const manifest = r.manifest ? { ...r.manifest, serverReceiptAt: undefined } : undefined;
    await db.reports.update(r.id, { syncStatus: 'pending', serverReceiptAt: undefined, manifest });
  }
  for (const j of jobs) await db.jobs.update(j.id, { syncStatus: 'pending', serverReceiptAt: undefined });
  await db.syncQueue
    .filter((q) => q.serverReceiptAt != null || q.status === 'synced')
    .modify({ status: 'pending', serverReceiptAt: undefined, verifiedHashes: {} });
  for (const id of new Set([...reports.map((r) => r.jobId), ...jobs.map((j) => j.id)])) {
    await logEvent(id, 'sync_corrected', 'Earlier "synced" entries were wrong: saved on this phone only');
  }
  return reports.length;
}

export function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

/** Enqueues a report/job for idempotent synchronization. Duplicate keys are safely ignored. */
export async function enqueueSync(jobId: string, reportVersion: number, reportId?: string): Promise<SyncQueueItem> {
  const idempotencyKey = `jobseal:${jobId}:v${reportVersion}:${reportId ?? 'draft'}`;
  const existing = await db.syncQueue.where('idempotencyKey').equals(idempotencyKey).first();
  if (existing) return existing;

  const now = Date.now();
  const item: SyncQueueItem = {
    id: newId(),
    idempotencyKey,
    jobId,
    reportId,
    reportVersion,
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    verifiedHashes: {},
  };
  await db.syncQueue.add(item);
  await db.jobs.update(jobId, { syncStatus: 'pending' });
  if (reportId) await db.reports.update(reportId, { syncStatus: 'pending' });
  return item;
}

/** Recomputes SHA-256 of every original photo, video, voice note, and PDF before upload. */
async function collectVerifiedHashes(jobId: string, reportId?: string): Promise<Record<string, string>> {
  const hashes: Record<string, string> = {};
  const photos = await db.photos.where('jobId').equals(jobId).toArray();
  for (const p of photos) {
    const data = await db.photoData.get(p.id);
    if (!data) throw new Error(`Missing photo binary ${p.id}`);
    const computed = await sha256(data.original);
    if (computed !== p.sha256) throw new Error(`Photo hash mismatch for ${p.id}`);
    hashes[`photo:${p.id}`] = computed;
  }
  const videos = await db.videos.where('jobId').equals(jobId).toArray();
  for (const v of videos) {
    const data = await db.videoData.get(v.id);
    if (!data) throw new Error(`Missing video binary ${v.id}`);
    const computed = await sha256(data.original);
    if (computed !== v.sha256) throw new Error(`Video hash mismatch for ${v.id}`);
    hashes[`video:${v.id}`] = computed;
  }
  const voices = await db.voiceNotes.where('jobId').equals(jobId).toArray();
  for (const vn of voices) {
    if (vn.preservedAudio) {
      const data = await db.voiceData.get(vn.id);
      if (data) {
        const computed = await sha256(data.audio);
        if (computed !== vn.sha256) throw new Error(`Voice hash mismatch for ${vn.id}`);
        hashes[`voice:${vn.id}`] = computed;
      }
    }
  }
  if (reportId) {
    const rec = await db.reports.get(reportId);
    const rData = await db.reportData.get(reportId);
    if (rec && rData) {
      const computed = await sha256(rData.pdf);
      if (computed !== rec.sha256) throw new Error(`PDF hash mismatch for ${reportId}`);
      hashes[`pdf:${reportId}`] = computed;
    }
  }
  return hashes;
}

export interface SyncRunSummary {
  synced: number;
  failed: number;
  skippedOffline: boolean;
}

/** Processes all pending/failed items in the sync queue with hash verification and idempotency. */
export async function processSyncQueue(
  transport: SyncTransport | undefined = SYNC_ENABLED ? defaultSyncTransport : undefined,
  onlineCheck: () => boolean = isOnline,
): Promise<SyncRunSummary> {
  if (!onlineCheck()) return { synced: 0, failed: 0, skippedOffline: true };
  if (!transport) return { synced: 0, failed: 0, skippedOffline: false };

  const items = await db.syncQueue.where('status').anyOf(['pending', 'failed']).sortBy('createdAt');
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    const now = Date.now();
    await db.syncQueue.update(item.id, { status: 'syncing', attempts: item.attempts + 1, updatedAt: now });
    try {
      const hashes = await collectVerifiedHashes(item.jobId, item.reportId);
      const res = await transport({
        idempotencyKey: item.idempotencyKey,
        jobId: item.jobId,
        reportId: item.reportId,
        reportVersion: item.reportVersion,
        hashes,
      });

      for (const [k, localHash] of Object.entries(hashes)) {
        if (res.verifiedHashes[k] !== localHash) {
          throw new Error(`Remote hash verification failed for ${k}`);
        }
      }

      await db.syncQueue.update(item.id, {
        status: 'synced',
        updatedAt: Date.now(),
        serverReceiptAt: res.serverReceiptAt,
        verifiedHashes: res.verifiedHashes,
        conflictDetected: res.conflictDetected,
        lastError: undefined,
      });
      await db.jobs.update(item.jobId, {
        syncStatus: 'synced',
        serverReceiptAt: res.serverReceiptAt,
      });
      if (item.reportId) {
        await db.reports.update(item.reportId, {
          syncStatus: 'synced',
          serverReceiptAt: res.serverReceiptAt,
        });
      }
      await logEvent(
        item.jobId,
        'report_synced',
        `v${item.reportVersion} serverReceipt=${new Date(res.serverReceiptAt).toISOString()} hashes=${Object.keys(hashes).length}`,
      );
      synced += 1;
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      await db.syncQueue.update(item.id, {
        status: 'failed',
        updatedAt: Date.now(),
        lastError: msg,
      });
      await db.jobs.update(item.jobId, { syncStatus: 'failed' });
      if (item.reportId) await db.reports.update(item.reportId, { syncStatus: 'failed' });
      failed += 1;
    }
  }

  return { synced, failed, skippedOffline: false };
}

export async function getPendingSyncCount(): Promise<number> {
  return db.syncQueue.where('status').anyOf(['pending', 'failed', 'syncing']).count();
}
