import { db } from './db';
import { fmtNum } from '../core/format';
import type { Lang } from '../core/types';
import { parseNum, round } from '../core/units';

export interface CalcLine {
  label: string;
  qty: string;
  each: string;
}

export interface CustomCalc {
  id: string;
  name: string;
  unit: string;
  lines: CalcLine[];
}

const KEY = 'customCalcs';

export const emptyLine = (): CalcLine => ({ label: '', qty: '', each: '' });

export const isBlankCalc = (c: CustomCalc) => ![c.name, c.unit, ...c.lines.flatMap((l) => [l.label, l.qty, l.each])].some((s) => s.trim());

/** Amount × each. A blank "each" counts as 1, so a line can be a plain number. NaN when not usable. */
export function lineTotal(l: CalcLine): number {
  const qty = parseNum(l.qty);
  const each = l.each.trim() ? parseNum(l.each) : 1;
  return qty >= 0 && each >= 0 ? round(qty * each) : NaN;
}

/** Sum of the lines with numbers in them. NaN if there are none, or if any line has a number that can't be read. */
export function calcTotal(c: CustomCalc): number {
  const filled = c.lines.filter((l) => l.qty.trim() || l.each.trim());
  return filled.length ? round(filled.reduce((sum, l) => sum + lineTotal(l), 0)) : NaN;
}

/** "12 hours", or money as "$12.50" ("12,50 $" in French). */
export function fmtWithUnit(n: number, unit: string, lang: Lang): string {
  const u = unit.trim();
  if (!/^\p{Sc}$/u.test(u)) return `${fmtNum(n, lang)} ${u}`.trim();
  const money = fmtNum(n, lang, 2, 2);
  return lang === 'fr' ? `${money} ${u}` : `${u}${money}`;
}

export async function getCustomCalcs(): Promise<CustomCalc[]> {
  return ((await db.kv.get(KEY))?.value as CustomCalc[] | undefined) ?? [];
}

export async function saveCustomCalcs(calcs: CustomCalc[]): Promise<void> {
  await db.kv.put({ key: KEY, value: calcs.filter((c) => !isBlankCalc(c)) });
}
