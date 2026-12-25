import Dexie, { type Table } from 'dexie';
import type {
  AuditEvent,
  Customer,
  Job,
  PhotoData,
  PhotoMeta,
  ReportData,
  ReportRecord,
  SyncQueueItem,
  VideoData,
  VideoMeta,
  VoiceNoteData,
  VoiceNoteMeta,
} from '../core/types';

export interface KV {
  key: string;
  value: unknown;
}

export class JobSealDB extends Dexie {
  jobs!: Table<Job, string>;
  photos!: Table<PhotoMeta, string>;
  photoData!: Table<PhotoData, string>;
  videos!: Table<VideoMeta, string>;
  videoData!: Table<VideoData, string>;
  voiceNotes!: Table<VoiceNoteMeta, string>;
  voiceData!: Table<VoiceNoteData, string>;
  audit!: Table<AuditEvent, number>;
  customers!: Table<Customer, string>;
  reports!: Table<ReportRecord, string>;
  reportData!: Table<ReportData, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  kv!: Table<KV, string>;

  constructor(name = 'jobseal') {
    super(name);
    this.version(1).stores({
      jobs: 'id, updatedAt, status, ticketNo, customerId',
      photos: 'id, jobId, capturedAt',
      photoData: 'id',
      audit: '++seq, jobId',
      customers: 'id, name',
      reports: 'id, jobId, sha256, createdAt',
      reportData: 'id',
      kv: 'key',
    });
    this.version(2).stores({
      jobs: 'id, updatedAt, status, ticketNo, customerId, syncStatus, jobSealId',
      photos: 'id, jobId, capturedAt',
      photoData: 'id',
      videos: 'id, jobId, capturedAt',
      videoData: 'id',
      voiceNotes: 'id, jobId, capturedAt',
      voiceData: 'id',
      audit: '++seq, jobId',
      customers: 'id, name',
      reports: 'id, jobId, sha256, createdAt, syncStatus',
      reportData: 'id',
      syncQueue: 'id, &idempotencyKey, jobId, status, createdAt',
      kv: 'key',
    });
  }
}

export const db = new JobSealDB();

export const TABLES = [
  'jobs',
  'photos',
  'photoData',
  'videos',
  'videoData',
  'voiceNotes',
  'voiceData',
  'audit',
  'customers',
  'reports',
  'reportData',
  'syncQueue',
  'kv',
] as const;
