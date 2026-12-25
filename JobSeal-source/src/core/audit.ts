import type { AuditEvent } from './types';
import { sha256 } from './hash';

export const GENESIS = '0'.repeat(64);

function payload(e: Omit<AuditEvent, 'hash' | 'seq'>): string {
  return JSON.stringify([e.jobId, e.at, e.type, e.detail, e.prevHash]);
}

export async function makeEvent(
  jobId: string,
  type: string,
  detail: string,
  prevHash: string,
  at = Date.now(),
): Promise<AuditEvent> {
  const base = { jobId, at, type, detail, prevHash };
  return { ...base, hash: await sha256(payload(base)) };
}

/** Returns index of first broken event, or -1 when the chain is intact. */
export async function verifyChain(events: AuditEvent[]): Promise<number> {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.prevHash !== prev) return i;
    if ((await sha256(payload(e))) !== e.hash) return i;
    prev = e.hash;
  }
  return -1;
}
