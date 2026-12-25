import { db } from '../data/db';
import { sha256 } from './hash';
import type { GpsFix, GpsStatus, PhotoStage, SendInfo, SignedManifest } from './types';

export const NON_CLAIM_NOTICE =
  'Device-reported capture timestamps and GPS coordinates reflect device readings at capture time and do not independently prove physical presence or wall-clock time. Cryptographic SHA-256 hashes and ECDSA manifest signatures verify document integrity after capture; server receipt timestamps are recorded upon cloud synchronization.';

const KEY_KV = 'device_ecdsa_p256_keypair_v2';

interface StoredKeyRecord {
  publicKeyJwk: JsonWebKey;
  keyFingerprint: string;
  /** Non-extractable CryptoKey stored via IndexedDB structured clone in browsers/Capacitor WebViews. */
  privateKey?: CryptoKey;
  /** Fallback JWK only for test environments (e.g. fake-indexeddb) that cannot clone non-extractable CryptoKey. */
  privateKeyJwk?: JsonWebKey;
}

function b64Encode(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64Decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomNonceHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getOrCreateSigningKey(): Promise<{ privateKey: CryptoKey; publicKeyJwk: JsonWebKey; keyFingerprint: string }> {
  const existing = await db.kv.get(KEY_KV);
  if (existing?.value) {
    const rec = existing.value as StoredKeyRecord;
    if (rec.privateKey) {
      return { privateKey: rec.privateKey, publicKeyJwk: rec.publicKeyJwk, keyFingerprint: rec.keyFingerprint };
    }
    if (rec.privateKeyJwk) {
      const privateKey = await crypto.subtle.importKey(
        'jwk',
        rec.privateKeyJwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
      );
      return { privateKey, publicKeyJwk: rec.publicKeyJwk, keyFingerprint: rec.keyFingerprint };
    }
  }

  // Prefer non-extractable private key so JS/memory scrapers cannot export raw signing key material.
  try {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const publicKeyJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const keyFingerprint = await sha256(new TextEncoder().encode(JSON.stringify(publicKeyJwk)));
    await db.kv.put({ key: KEY_KV, value: { publicKeyJwk, keyFingerprint, privateKey: kp.privateKey } satisfies StoredKeyRecord });
    return { privateKey: kp.privateKey, publicKeyJwk, keyFingerprint };
  } catch {
    // Fallback for test harnesses whose IndexedDB cannot structured-clone CryptoKey objects.
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const publicKeyJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const privateKeyJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const keyFingerprint = await sha256(new TextEncoder().encode(JSON.stringify(publicKeyJwk)));
    await db.kv.put({ key: KEY_KV, value: { publicKeyJwk, keyFingerprint, privateKeyJwk } satisfies StoredKeyRecord });
    return { privateKey: kp.privateKey, publicKeyJwk, keyFingerprint };
  }
}

export interface ManifestInput {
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
}

function canonicalPayload(m: Omit<SignedManifest, 'algorithm' | 'signatureB64' | 'publicKeyJwk'>): string {
  return JSON.stringify({
    jobId: m.jobId,
    jobSealId: m.jobSealId,
    ticketNo: m.ticketNo,
    reportVersion: m.reportVersion,
    deviceReportedAt: m.deviceReportedAt,
    serverReceiptAt: m.serverReceiptAt ?? null,
    gps: m.gps,
    gpsStatus: m.gpsStatus,
    photoHashes: m.photoHashes,
    videoHashes: m.videoHashes,
    voiceHash: m.voiceHash ?? null,
    pdfHash: m.pdfHash,
    auditHeadHash: m.auditHeadHash,
    auditEventCount: m.auditEventCount,
    sendInfo: m.sendInfo ?? null,
    nonce: m.nonce ?? null,
    keyFingerprint: m.keyFingerprint ?? null,
    nonClaimNotice: m.nonClaimNotice,
  });
}

export async function signReportManifest(input: ManifestInput): Promise<SignedManifest> {
  const { privateKey, publicKeyJwk, keyFingerprint } = await getOrCreateSigningKey();
  const base: Omit<SignedManifest, 'algorithm' | 'signatureB64' | 'publicKeyJwk'> = {
    ...input,
    nonce: randomNonceHex(),
    keyFingerprint,
    nonClaimNotice: NON_CLAIM_NOTICE,
  };
  const payloadBytes = new TextEncoder().encode(canonicalPayload(base));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, payloadBytes);
  return {
    ...base,
    algorithm: 'ECDSA-P256-SHA256',
    signatureB64: b64Encode(sig),
    publicKeyJwk,
  };
}

export async function verifyReportManifest(manifest: SignedManifest): Promise<boolean> {
  try {
    const pubKey = await crypto.subtle.importKey(
      'jwk',
      manifest.publicKeyJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const { algorithm: _alg, signatureB64, publicKeyJwk: _jwk, ...base } = manifest;
    void _alg;
    void _jwk;
    const payloadBytes = new TextEncoder().encode(canonicalPayload(base));
    const sigBytes = b64Decode(signatureB64);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, sigBytes, payloadBytes);
  } catch {
    return false;
  }
}
