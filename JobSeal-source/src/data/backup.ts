import { db, TABLES } from './db';
import { correctFalseReceipts } from './sync';
import { fromBase64, toBase64 } from './share';

const FORMAT = 'jobseal-backup';
const BINARY: Record<string, string[]> = { photoData: ['original', 'preview'], reportData: ['pdf'], videoData: ['original'], voiceData: ['audio'] };

export async function exportBackup(): Promise<ArrayBuffer> {
  const tables: Record<string, unknown[]> = {};
  for (const name of TABLES) {
    const rows = (await db.table(name).toArray()) as Record<string, unknown>[];
    const bin = BINARY[name] ?? [];
    tables[name] = rows.map((r) => {
      const copy = { ...r };
      for (const f of bin) copy[f] = toBase64(r[f] as ArrayBuffer);
      return copy;
    });
  }
  const json = JSON.stringify({ format: FORMAT, version: 1, exportedAt: Date.now(), tables });
  return new TextEncoder().encode(json).buffer as ArrayBuffer;
}

export async function importBackup(data: ArrayBuffer): Promise<number> {
  const parsed = JSON.parse(new TextDecoder().decode(data));
  if (parsed?.format !== FORMAT || parsed.version !== 1 || typeof parsed.tables !== 'object') {
    throw new Error('Not a JobSeal backup file');
  }
  let count = 0;
  await db.transaction('rw', TABLES.map((n) => db.table(n)), async () => {
    for (const name of TABLES) {
      const rows = (parsed.tables[name] ?? []) as Record<string, unknown>[];
      if (!Array.isArray(rows)) continue;
      const bin = BINARY[name] ?? [];
      // Older backups left out video and voice files; never overwrite a good copy with an empty one.
      const restored = rows.filter((r) => bin.every((f) => typeof r[f] === 'string')).map((r) => {
        const copy = { ...r };
        for (const f of bin) copy[f] = fromBase64(r[f] as string);
        return copy;
      });
      if (name === 'audit') {
        const existing = new Set((await db.audit.toArray()).map((e) => e.hash));
        const fresh = restored.filter((r) => !existing.has(r.hash as string));
        await db.audit.bulkAdd(fresh.map((r) => { const copy = { ...r }; delete copy.seq; return copy; }) as never[]);
      } else if (name === 'kv') {
        if (!(await db.kv.get('settings'))) await db.kv.bulkPut(restored as never[]);
        const calcs = restored.find((r) => r.key === 'customCalcs');
        if (calcs && !(await db.kv.get('customCalcs'))) await db.kv.put(calcs as never);
      } else {
        await db.table(name).bulkPut(restored);
      }
      if (name === 'jobs') count = restored.length;
    }
  });
  await correctFalseReceipts();
  return count;
}
