import { M3_PER_YD3 } from './units';

export interface Material {
  id: string;
  densityTPerM3: number;
}

/** Typical loose bulk densities (tonnes per m³). Estimates only — scale tickets govern. */
export const MATERIALS: Material[] = [
  { id: 'gravel', densityTPerM3: 1.66 },
  { id: 'crushed_stone', densityTPerM3: 1.6 },
  { id: 'sand', densityTPerM3: 1.6 },
  { id: 'fill_dirt', densityTPerM3: 1.42 },
  { id: 'topsoil', densityTPerM3: 1.3 },
  { id: 'asphalt_millings', densityTPerM3: 1.42 },
  { id: 'concrete_rubble', densityTPerM3: 1.4 },
  { id: 'mulch', densityTPerM3: 0.35 },
];

export const DUMPSTER_SIZES_YD3 = [10, 15, 20, 30, 40];

function assertNonNeg(...vals: number[]) {
  for (const v of vals) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError('Values must be non-negative numbers');
  }
}

/** Volume (m³) of a rectangular area of given length/width/depth in metres. */
export function rectVolumeM3(lengthM: number, widthM: number, depthM: number): number {
  assertNonNeg(lengthM, widthM, depthM);
  return lengthM * widthM * depthM;
}

/** Volume (m³) of a circular area of given diameter/depth in metres. */
export function circleVolumeM3(diameterM: number, depthM: number): number {
  assertNonNeg(diameterM, depthM);
  return Math.PI * (diameterM / 2) ** 2 * depthM;
}

export function weightTonnes(volumeM3: number, densityTPerM3: number): number {
  assertNonNeg(volumeM3, densityTPerM3);
  return volumeM3 * densityTPerM3;
}

export function volumeFromWeightM3(tonnes: number, densityTPerM3: number): number {
  assertNonNeg(tonnes, densityTPerM3);
  if (densityTPerM3 === 0) throw new RangeError('Density must be greater than zero');
  return tonnes / densityTPerM3;
}

/** Area (m²) a volume will cover at the given depth. */
export function coverageM2(volumeM3: number, depthM: number): number {
  assertNonNeg(volumeM3, depthM);
  if (depthM === 0) throw new RangeError('Depth must be greater than zero');
  return volumeM3 / depthM;
}

/** Number of loads needed, limited by both volume and legal payload. */
export function loadsNeeded(
  totalM3: number,
  truckCapacityM3: number,
  densityTPerM3?: number,
  payloadTonnes?: number,
): { loads: number; limitedBy: 'volume' | 'weight' } {
  assertNonNeg(totalM3, truckCapacityM3);
  if (truckCapacityM3 === 0) throw new RangeError('Truck capacity must be greater than zero');
  let perLoadM3 = truckCapacityM3;
  let limitedBy: 'volume' | 'weight' = 'volume';
  if (densityTPerM3 && payloadTonnes && densityTPerM3 > 0 && payloadTonnes > 0) {
    const byWeight = payloadTonnes / densityTPerM3;
    if (byWeight < perLoadM3) {
      perLoadM3 = byWeight;
      limitedBy = 'weight';
    }
  }
  const loads = totalM3 === 0 ? 0 : Math.ceil(totalM3 / perLoadM3 - 1e-9);
  return { loads, limitedBy };
}

/** Dumpster fill: percent of container used and the smallest standard size that fits. */
export function dumpsterFill(debrisM3: number, containerYd3: number) {
  assertNonNeg(debrisM3, containerYd3);
  if (containerYd3 === 0) throw new RangeError('Container size must be greater than zero');
  const debrisYd3 = debrisM3 / M3_PER_YD3;
  const percent = (debrisYd3 / containerYd3) * 100;
  const recommended = DUMPSTER_SIZES_YD3.find((s) => s >= debrisYd3) ?? null;
  return { debrisYd3, percent, overfilled: percent > 100, recommendedYd3: recommended };
}
