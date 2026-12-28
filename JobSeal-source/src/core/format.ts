import type { GpsFix, Lang } from './types';

export function ticketNumber(prefix: string, counter: number, at: Date): string {
  const yy = String(at.getFullYear()).slice(2);
  const mm = String(at.getMonth() + 1).padStart(2, '0');
  const dd = String(at.getDate()).padStart(2, '0');
  const p = (prefix || 'DP').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'DP';
  return `${p}-${yy}${mm}${dd}-${String(counter).padStart(4, '0')}`;
}

const LOCALE: Record<Lang, string> = { en: 'en-US', fr: 'fr-FR', es: 'es-ES' };

export function fmtDateTime(ms: number | undefined, lang: Lang): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(LOCALE[lang], {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

export function fmtTzOffset(ms: number): string {
  const off = -new Date(ms).getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `UTC${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

export function fmtGps(g: GpsFix | null): string {
  if (!g) return '—';
  return `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)} (±${Math.round(g.accuracyM)} m)`;
}

export function fmtNum(n: number, lang: Lang, dp = 2, minDp = 0): string {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString(LOCALE[lang], { maximumFractionDigits: dp, minimumFractionDigits: minDp });
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function shortHash(h: string): string {
  return h ? `${h.slice(0, 12)}…${h.slice(-6)}` : '—';
}
