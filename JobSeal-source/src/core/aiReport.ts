import type { Job, StructuredReport } from './types';

function uniq(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = item.trim().replace(/^[,\s;:-]+|[,\s;:-]+$/g, '');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/** Normalizes spacing and punctuation without adding or inventing any technical facts. */
export function normalizeTranscript(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

const MEASUREMENT_RE =
  /\b\d+(?:[./-]\d+)?\s*(?:-?\s*)?(?:psi|bar|kpa|pa|inch(?:es)?|in\b|ft|feet|foot|mm|cm|m\b|yd|volts?|v\b|amps?|a\b|watts?|w\b|kw|ohms?|hz|btu|cfm|gpm|gal|gallons?|liters?|l\b|lbs?|kg|tons?|°f|°c|deg(?:rees)?\s*[fc]?|%|minutes?|mins?|hours?|hrs?)\b/gi;

const MATERIAL_RE =
  /\b(?:\d+(?:[./-]\d+)?(?:-|\s+)?(?:inch|in|mm|ft|gauge|awg)\s+)?(?:copper|pvc|cpvc|pex|galvanized|brass|steel|cast iron|abs|stainless|rubber|silicone|teflon|vinyl|aluminum|concrete|asphalt|gravel|sand|mulch)?\s*(?:elbow|coupling|tee|valve|pipe|tubing|fitting|flange|gasket|o-ring|seal|sealant|tape|solder|flux|breaker|fuse|wire|cable|conduit|outlet|switch|relay|capacitor|contactor|belt|filter|hose|clamp|bolt|screw|anchor|bracket|shingle|flashing|insulation|refrigerant|r-?410a|r-?32|freon|thermocouple|igniter|nozzle|cartridge|trap|p-trap|cleanout)\b/gi;

const EQUIPMENT_RE =
  /\b(?:water heater|tankless heater|boiler|furnace|heat pump|ac unit|air conditioner|condenser|evaporator|compressor|air handler|thermostat|electrical panel|subpanel|breaker box|generator|transfer switch|sump pump|well pump|sewage pump|backflow preventer|pressure regulator|prv|expansion tank|garbage disposal|main line|drain line|sewer line|gas line|supply line|manifold|ductwork|exhaust fan|roof vent|meter base|disconnect box)\b/gi;

const TEST_RESULT_RE =
  /(?:tested[^.,;]*|pressure\s+test[^.,;]*|leak\s+test[^.,;]*|no\s+leaks?[^.,;]*|zero\s+leaks?[^.,;]*|passed[^.,;]*|failed[^.,;]*|verified[^.,;]*|confirmed[^.,;]*|operating\s+normally[^.,;]*|operational[^.,;]*|holding\s+at\s+\d+[^.,;]*|continuity\s+(?:ok|good|confirmed|failed)[^.,;]*|voltage\s+(?:ok|good|normal|verified)[^.,;]*)/gi;

/**
 * Deterministic, 100% offline structured report formatter.
 * Strictly extracts only facts present in the technician's transcript and job record.
 * Never fabricates customer names, addresses, measurements, or test results.
 */
export function formatStructuredReportOffline(
  rawTranscript: string,
  job?: Partial<Pick<Job, 'customerName' | 'siteAddress' | 'material' | 'sendInfo'>>,
): StructuredReport {
  const workPerformed = normalizeTranscript(rawTranscript);
  const measurements = uniq(Array.from(workPerformed.matchAll(MEASUREMENT_RE), (m) => m[0]));
  const materialsFromVoice = Array.from(workPerformed.matchAll(MATERIAL_RE), (m) => m[0]);
  const materialsUsed = uniq([
    ...materialsFromVoice,
    ...(job?.material ? [job.material] : []),
  ]);
  const equipment = uniq(Array.from(workPerformed.matchAll(EQUIPMENT_RE), (m) => m[0]));
  const inspectionResults = uniq(Array.from(workPerformed.matchAll(TEST_RESULT_RE), (m) => m[0]));

  const flaggedItems: string[] = [];
  if (!workPerformed) flaggedItems.push('Work description is empty — dictate or type what work was performed.');
  if (!job?.customerName?.trim()) flaggedItems.push('Customer name not provided — confirm before sending.');
  if (!job?.siteAddress?.trim()) flaggedItems.push('Jobsite address not provided — confirm before sending.');
  if (workPerformed && inspectionResults.length === 0) {
    flaggedItems.push('No inspection or test result detected — confirm if testing was performed.');
  }
  if (!job?.sendInfo?.recipientName?.trim() && !job?.sendInfo?.recipientEmail?.trim() && !job?.sendInfo?.recipientPhone?.trim()) {
    flaggedItems.push('Send-to recipient info not provided — add where this proof is being sent.');
  }

  return {
    workPerformed,
    materialsUsed,
    equipment,
    measurements,
    inspectionResults,
    additionalNotes: '',
    flaggedItems,
    generatedBy: 'local-offline',
    generatedAt: Date.now(),
  };
}

const AI_URL = (import.meta.env?.VITE_AI_REPORT_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Uses cloud AI formatting when online & configured; falls back seamlessly to offline extraction. */
export async function formatStructuredReport(
  rawTranscript: string,
  job?: Partial<Pick<Job, 'customerName' | 'siteAddress' | 'material' | 'sendInfo'>>,
): Promise<StructuredReport> {
  const local = formatStructuredReportOffline(rawTranscript, job);
  const online = typeof navigator === 'undefined' ? false : navigator.onLine !== false;
  if (!online || !AI_URL || !rawTranscript.trim()) return local;

  try {
    const res = await fetch(`${AI_URL}/api/ai/format-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: rawTranscript,
        rules: 'Do not invent customer names, addresses, measurements, materials, or test results.',
      }),
    });
    if (!res.ok) return local;
    const data = (await res.json()) as Partial<StructuredReport>;
    return {
      workPerformed: data.workPerformed?.trim() || local.workPerformed,
      materialsUsed: data.materialsUsed?.length ? uniq(data.materialsUsed) : local.materialsUsed,
      equipment: data.equipment?.length ? uniq(data.equipment) : local.equipment,
      measurements: data.measurements?.length ? uniq(data.measurements) : local.measurements,
      inspectionResults: data.inspectionResults?.length ? uniq(data.inspectionResults) : local.inspectionResults,
      additionalNotes: data.additionalNotes ?? local.additionalNotes,
      flaggedItems: uniq([...(data.flaggedItems ?? []), ...local.flaggedItems]),
      generatedBy: 'ai',
      generatedAt: Date.now(),
    };
  } catch {
    return local;
  }
}
