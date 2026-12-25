export const M_PER_FT = 0.3048;
export const M_PER_IN = 0.0254;
export const M3_PER_YD3 = 0.764554857984;
export const M3_PER_FT3 = 0.028316846592;
export const M2_PER_FT2 = 0.09290304;
export const T_PER_SHORT_TON = 0.90718474;

export const ftToM = (ft: number) => ft * M_PER_FT;
export const inToM = (inch: number) => inch * M_PER_IN;
export const mToFt = (m: number) => m / M_PER_FT;
export const m3ToYd3 = (m3: number) => m3 / M3_PER_YD3;
export const yd3ToM3 = (yd3: number) => yd3 * M3_PER_YD3;
export const m2ToFt2 = (m2: number) => m2 / M2_PER_FT2;
export const ft2ToM2 = (ft2: number) => ft2 * M2_PER_FT2;
export const tonnesToShortTons = (t: number) => t / T_PER_SHORT_TON;
export const shortTonsToTonnes = (st: number) => st * T_PER_SHORT_TON;

export function round(n: number, dp = 2): number {
  if (!Number.isFinite(n)) return NaN;
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
}

export function parseNum(s: string): number {
  if (typeof s !== 'string') return NaN;
  const t = s.trim().replace(/\s/g, '').replace(',', '.');
  if (t === '' || !/^-?\d*\.?\d+$/.test(t)) return NaN;
  return Number(t);
}
