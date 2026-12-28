export type Lang = 'en' | 'fr' | 'es';
export type Units = 'imperial' | 'metric';
export type Theme = 'system' | 'light' | 'dark';

export type JobStatus = 'draft' | 'in_progress' | 'proof_captured' | 'report_generated' | 'shared';

export type PhotoStage = 'before' | 'during' | 'after' | 'ticket' | 'other';

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyM: number;
  fixAt: number;
}

export type GpsStatus = 'ok' | 'denied' | 'unavailable';

export type SignatureRole = 'technician' | 'customer' | 'inspector' | 'supervisor';

export interface Signature {
  signerName: string;
  role?: SignatureRole;
  reportVersion?: number;
  png: string;
  signedAt: number;
  sha256: string;
}

export type DeliveryMethod = 'email' | 'sms' | 'share' | 'print' | 'cloud_sync';

export interface SendInfo {
  recipientName: string;
  recipientCompany: string;
  recipientEmail: string;
  recipientPhone: string;
  referenceNo: string;
  deliveryMethod: DeliveryMethod;
  deliveryNotes: string;
  sentAt?: number;
}

export interface StructuredReport {
  workPerformed: string;
  materialsUsed: string[];
  equipment: string[];
  measurements: string[];
  inspectionResults: string[];
  additionalNotes: string;
  flaggedItems: string[];
  generatedBy: 'ai' | 'local-offline';
  generatedAt: number;
}

export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed';

export interface VideoMeta {
  id: string;
  jobId: string;
  caption: string;
  capturedAt: number;
  durationSec: number;
  /** Missing on videos saved before uploads were labelled. */
  source?: 'camera' | 'import';
  fileName: string;
  mime: string;
  bytes: number;
  sha256: string;
  gps: GpsFix | null;
  gpsStatus: GpsStatus;
}

export interface VideoData {
  id: string;
  original: ArrayBuffer;
}

export interface VoiceNoteMeta {
  id: string;
  jobId: string;
  capturedAt: number;
  durationSec: number;
  mime: string;
  bytes: number;
  sha256: string;
  transcript: string;
  preservedAudio: boolean;
}

export interface VoiceNoteData {
  id: string;
  audio: ArrayBuffer;
}

export interface SignedManifest {
  jobId: string;
  jobSealId: string;
  ticketNo: string;
  reportVersion: number;
  deviceReportedAt: number;
  serverReceiptAt?: number;
  gps: GpsFix | null;
  gpsStatus: GpsStatus;
  photoHashes: { id: string; stage: PhotoStage; sha256: string }[];
  videoHashes: { id: string; fileName: string; sha256: string }[];
  voiceHash?: string;
  pdfHash: string;
  auditHeadHash: string;
  auditEventCount: number;
  sendInfo?: SendInfo;
  nonce?: string;
  keyFingerprint?: string;
  algorithm: 'ECDSA-P256-SHA256';
  publicKeyJwk: JsonWebKey;
  signatureB64: string;
  nonClaimNotice: string;
}

export interface SyncQueueItem {
  id: string;
  idempotencyKey: string;
  jobId: string;
  reportId?: string;
  reportVersion: number;
  status: SyncStatus;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  serverReceiptAt?: number;
  verifiedHashes: Record<string, string>;
  lastError?: string;
  conflictDetected?: boolean;
}

export interface Job {
  id: string;
  jobSealId?: string;
  ticketNo: string;
  templateId: string;
  /** Job type typed by the user. The job then uses the general checklist. */
  customType?: string;
  status: JobStatus;
  createdAt: number;
  updatedAt: number;
  customerId?: string;
  customerName: string;
  customerRef: string;
  siteAddress: string;
  worker: string;
  gps?: GpsFix | null;
  gpsStatus?: GpsStatus;
  arrivalAt?: number;
  completedAt?: number;
  material: string;
  quantity: string;
  quantityUnit: string;
  notes: string;
  checklist: Record<string, boolean>;
  voiceTranscript?: string;
  voiceDurationSec?: number;
  preserveVoiceAudio?: boolean;
  structuredReport?: StructuredReport;
  sendInfo?: SendInfo;
  signature?: Signature;
  technicianSignature?: Signature;
  customerSignature?: Signature;
  reportCount: number;
  lastReportAt?: number;
  lastSharedAt?: number;
  syncStatus?: SyncStatus;
  serverReceiptAt?: number;
  wizardStep?: number;
}

export interface PhotoMeta {
  id: string;
  jobId: string;
  stage: PhotoStage;
  caption: string;
  capturedAt: number;
  source: 'camera' | 'import';
  fileName: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  sha256: string;
  gps: GpsFix | null;
  gpsStatus: GpsStatus;
}

export interface PhotoData {
  id: string;
  original: ArrayBuffer;
  preview: ArrayBuffer;
}

export interface AuditEvent {
  seq?: number;
  jobId: string;
  at: number;
  type: string;
  detail: string;
  prevHash: string;
  hash: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  createdAt: number;
}

export interface ReportRecord {
  id: string;
  jobId: string;
  ticketNo: string;
  version: number;
  createdAt: number;
  sha256: string;
  fileName: string;
  bytes: number;
  sharedAt?: number;
  sendInfo?: SendInfo;
  manifest?: SignedManifest;
  syncStatus?: SyncStatus;
  serverReceiptAt?: number;
}

export interface ReportData {
  id: string;
  pdf: ArrayBuffer;
}

export interface Settings {
  companyName: string;
  companyPhone: string;
  companyEmail: string;
  companyLogo: string;
  worker: string;
  units: Units;
  lang: Lang;
  theme: Theme;
  ticketPrefix: string;
  ticketCounter: number;
}

export const DEFAULT_SETTINGS: Settings = {
  companyName: '',
  companyPhone: '',
  companyEmail: '',
  companyLogo: '',
  worker: '',
  units: 'imperial',
  lang: 'en',
  theme: 'system',
  ticketPrefix: 'DP',
  ticketCounter: 0,
};
