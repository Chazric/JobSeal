import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ open: vi.fn(async () => {}), writeFile: vi.fn(async (o: { path: string }) => ({ uri: `file:///cache/${encodeURIComponent(o.path)}` })) }));
vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>();
  return { ...real, registerPlugin: () => native, Capacitor: { ...real.Capacitor, getPlatform: () => 'ios', isNativePlatform: () => true } };
});
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: native }));

import type { ReportRecord } from '../core/types';
import { db } from '../data/db';
import { createJob } from '../data/repo';
import { fromBase64, openReport } from '../data/share';

it('opens the saved PDF unchanged in the iPhone viewer', async () => {
  const job = await createJob('dump_truck');
  const pdf = new TextEncoder().encode('%PDF-1.4 test').buffer as ArrayBuffer;
  await db.reportData.put({ id: 'r1', pdf });
  await openReport({ id: 'r1', jobId: job.id, version: 1, fileName: 'r.pdf' } as ReportRecord, 'en');

  const written = native.writeFile.mock.calls[0]![0] as unknown as { path: string; data: string };
  expect(written.path).toMatch(/\.pdf$/);
  expect(new TextDecoder().decode(fromBase64(written.data))).toBe('%PDF-1.4 test');
  expect(native.open).toHaveBeenCalledWith({ uri: `file:///cache/${encodeURIComponent(written.path)}` });
});

it('reports an error when the PDF is missing', async () => {
  await expect(openReport({ id: 'none', jobId: 'x' } as ReportRecord, 'en')).rejects.toThrow('missing');
});
