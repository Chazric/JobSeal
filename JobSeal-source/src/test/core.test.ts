import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { sha256Js } from '../core/sha256';
import { sha256, newId } from '../core/hash';
import { makeEvent, verifyChain, GENESIS } from '../core/audit';
import { calcTotal, fmtWithUnit } from '../data/custom-calcs';
import { circleVolumeM3, coverageM2, dumpsterFill, loadsNeeded, rectVolumeM3, volumeFromWeightM3, weightTonnes } from '../core/calc';
import { ftToM, inToM, m3ToYd3, parseNum, round, tonnesToShortTons, yd3ToM3 } from '../core/units';
import { ticketNumber } from '../core/format';
import { STRINGS } from '../core/i18n';
import { TEMPLATES } from '../core/templates';
import { pdfSafe } from '../data/report';

describe('sha256', () => {
  it('matches known vectors', () => {
    const enc = new TextEncoder();
    expect(sha256Js(enc.encode(''))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Js(enc.encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('JS fallback matches node crypto for many sizes', () => {
    for (const n of [1, 55, 56, 63, 64, 65, 1000, 100_003]) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + n) & 0xff);
      expect(sha256Js(data)).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });
  it('async sha256 accepts strings and buffers', async () => {
    expect(await sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256(new TextEncoder().encode('abc').buffer)).toBe(await sha256('abc'));
  });
  it('newId is a v4 uuid', () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('audit chain', () => {
  it('verifies an intact chain and detects tampering', async () => {
    const a = await makeEvent('j', 'job_created', 'x', GENESIS, 1);
    const b = await makeEvent('j', 'photo_added', 'before abc', a.hash, 2);
    const c = await makeEvent('j', 'report_generated', 'v1', b.hash, 3);
    expect(await verifyChain([a, b, c])).toBe(-1);
    expect(await verifyChain([a, { ...b, detail: 'after abc' }, c])).toBe(1);
    expect(await verifyChain([a, c])).toBe(1);
    expect(await verifyChain([])).toBe(-1);
  });
});

describe('units', () => {
  it('converts', () => {
    expect(round(m3ToYd3(1), 4)).toBe(1.308);
    expect(round(yd3ToM3(1), 6)).toBe(0.764555);
    expect(ftToM(10)).toBeCloseTo(3.048);
    expect(inToM(12)).toBeCloseTo(0.3048);
    expect(round(tonnesToShortTons(1), 4)).toBe(1.1023);
  });
  it('parses localized numbers', () => {
    expect(parseNum('3,5')).toBe(3.5);
    expect(parseNum(' 12 ')).toBe(12);
    expect(parseNum('')).toBeNaN();
    expect(parseNum('abc')).toBeNaN();
    expect(parseNum('1.2.3')).toBeNaN();
  });
});

describe('custom calculators', () => {
  const calc = (...lines: [string, string][]) => ({ id: '1', name: 'Pool', unit: '$', lines: lines.map(([qty, each]) => ({ label: '', qty, each })) });
  it('adds amount × each, treating a blank each as 1', () => {
    expect(calcTotal(calc(['3', '12.50'], ['40', ''], ['', '']))).toBe(77.5);
    expect(calcTotal(calc(['0.1', '3'], ['0.2', '3']))).toBe(0.9);
  });
  it('writes money the usual way', () => {
    expect(fmtWithUnit(37.5, '$', 'en')).toBe('$37.50');
    expect(fmtWithUnit(37.5, '$', 'fr')).toBe('37,50 $');
    expect(fmtWithUnit(12, ' hours ', 'en')).toBe('12 hours');
  });
  it('gives no total rather than a wrong one', () => {
    expect(calcTotal(calc(['', '']))).toBeNaN();
    expect(calcTotal(calc(['3', '12'], ['abc', '5']))).toBeNaN();
    expect(calcTotal(calc(['3', '12'], ['', '5']))).toBeNaN();
  });
});

describe('calculators', () => {
  it('volume: 27 ft x 10 ft x 4 in = 3.33 yd3', () => {
    const v = rectVolumeM3(ftToM(27), ftToM(10), inToM(4));
    expect(round(m3ToYd3(v), 2)).toBe(3.33);
  });
  it('circle volume', () => {
    expect(circleVolumeM3(2, 1)).toBeCloseTo(Math.PI);
  });
  it('weight and back', () => {
    expect(weightTonnes(10, 1.6)).toBeCloseTo(16);
    expect(volumeFromWeightM3(16, 1.6)).toBeCloseTo(10);
    expect(() => volumeFromWeightM3(1, 0)).toThrow();
  });
  it('coverage', () => {
    expect(coverageM2(1, 0.05)).toBeCloseTo(20);
    expect(() => coverageM2(1, 0)).toThrow();
  });
  it('loads limited by volume or weight', () => {
    expect(loadsNeeded(30, 10)).toEqual({ loads: 3, limitedBy: 'volume' });
    expect(loadsNeeded(30.01, 10).loads).toBe(4);
    expect(loadsNeeded(30, 10, 1.66, 13)).toEqual({ loads: 4, limitedBy: 'weight' });
    expect(loadsNeeded(0, 10).loads).toBe(0);
  });
  it('dumpster fill + recommendation', () => {
    const r = dumpsterFill(yd3ToM3(18), 20);
    expect(round(r.percent, 1)).toBe(90);
    expect(r.overfilled).toBe(false);
    expect(r.recommendedYd3).toBe(20);
    expect(dumpsterFill(yd3ToM3(45), 40).recommendedYd3).toBeNull();
    expect(dumpsterFill(yd3ToM3(45), 40).overfilled).toBe(true);
  });
  it('rejects negatives', () => {
    expect(() => rectVolumeM3(-1, 1, 1)).toThrow(RangeError);
  });
});

describe('format + content', () => {
  it('ticket numbers', () => {
    expect(ticketNumber('dp', 7, new Date(2026, 9, 15))).toBe('DP-261015-0007');
    expect(ticketNumber('', 1, new Date(2026, 0, 2))).toBe('DP-260102-0001');
  });
  it('every string has en/fr/es', () => {
    for (const [k, row] of Object.entries(STRINGS)) {
      expect(row, k).toHaveLength(3);
      row.forEach((s) => expect(s.trim().length, k).toBeGreaterThan(0));
    }
  });
  it('templates have unique ids and translated checklists', () => {
    const ids = TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of TEMPLATES) {
      expect(new Set(t.checklist.map((c) => c.id)).size).toBe(t.checklist.length);
      t.checklist.forEach((c) => c.label.forEach((l) => expect(l.length).toBeGreaterThan(0)));
    }
  });
  it('pdfSafe keeps Latin-1 and maps punctuation', () => {
    expect(pdfSafe('Réf. l’allée — 3 m³ … ñ')).toBe("Réf. l'allée - 3 m³ ... ñ");
    expect(pdfSafe('漢')).toBe('?');
  });
});
