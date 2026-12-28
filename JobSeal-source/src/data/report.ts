import { jsPDF } from 'jspdf';
import type { Job, Lang, PhotoMeta, PhotoStage, Settings, Signature, VideoMeta } from '../core/types';
import { translate, type StrKey } from '../core/i18n';
import { getTemplate, jobTypeName, tl } from '../core/templates';
import { fmtBytes, fmtDateTime, fmtGps, fmtTzOffset } from '../core/format';
import { NON_CLAIM_NOTICE } from '../core/manifest';

export interface ReportInput {
  job: Job;
  photos: { meta: PhotoMeta; preview: ArrayBuffer }[];
  videos?: VideoMeta[];
  settings: Settings;
  lang: Lang;
  version: number;
  history: { hash: string; events: number };
  appLogo?: string;
}

const STAGES: PhotoStage[] = ['before', 'during', 'after', 'ticket', 'other'];
const NAVY: [number, number, number] = [6, 20, 61];
const BLUE: [number, number, number] = [30, 111, 255];
const GREY: [number, number, number] = [90, 98, 115];

/** jsPDF core fonts use WinAnsi; map common Unicode punctuation and drop the rest. */
export function pdfSafe(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u21C4/g, '<->')
    .replace(/[^\t\n\r\u0020-\u007E\u00A0-\u00FF]/g, '?');
}

function imgFormat(dataUrl: string): 'PNG' | 'JPEG' {
  return /^data:image\/png/i.test(dataUrl) ? 'PNG' : 'JPEG';
}

export function buildReportPdf(input: ReportInput): ArrayBuffer {
  const { job, settings, lang, version, history } = input;
  const t = (k: StrKey) => pdfSafe(translate(lang, k));
  const tpl = getTemplate(job.templateId);
  const doc = new jsPDF({ unit: 'pt', format: settings.units === 'metric' ? 'a4' : 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const now = Date.now();
  let y = 0;

  const ensure = (need: number) => {
    if (y + need > H - 50) {
      doc.addPage();
      y = M;
    }
  };
  const heading = (text: string) => {
    ensure(34);
    y += 8;
    doc.setFillColor(...BLUE);
    doc.rect(M, y, 4, 16, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...NAVY);
    doc.text(pdfSafe(text), M + 12, y + 12);
    y += 26;
  };
  const para = (text: string, size = 10, color = GREY) => {
    doc.setFont('helvetica', 'normal').setFontSize(size).setTextColor(...color);
    const lines = doc.splitTextToSize(pdfSafe(text), W - 2 * M) as string[];
    for (const ln of lines) {
      ensure(size + 4);
      doc.text(ln, M, y + size);
      y += size + 3;
    }
  };

  // Header band
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, W, 92, 'F');
  const logo = settings.companyLogo || input.appLogo;
  let textX = M;
  if (logo) {
    try {
      doc.addImage(logo, imgFormat(logo), M, 14, 64, 64);
      textX = M + 78;
    } catch {
      /* skip bad logo */
    }
  }
  doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(18);
  doc.text(pdfSafe(settings.companyName || 'JobSeal'), textX, 40);
  doc.setFont('helvetica', 'normal').setFontSize(10);
  const contact = [settings.companyPhone, settings.companyEmail].filter(Boolean).join('  |  ');
  if (contact) doc.text(pdfSafe(contact), textX, 58);
  doc.setFont('helvetica', 'bold').setFontSize(12);
  doc.text('JOBSEAL REPORT', W - M, 34, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  doc.text(`${job.jobSealId || `${t('ticket')} ${job.ticketNo}`}`, W - M, 50, { align: 'right' });
  doc.text(`${t('version')} ${version}`, W - M, 66, { align: 'right' });
  y = 112;

  // Details
  heading(t('job_details'));
  const qty = job.quantity ? `${job.quantity} ${job.quantityUnit}` : '';
  const jobGpsTxt = job.gps
    ? `${fmtGps(job.gps)} (device GPS)`
    : job.gpsStatus === 'denied'
      ? t('gps_denied')
      : '';
  const rows: [string, string][] = [
    ['JobSeal ID', job.jobSealId || job.ticketNo],
    [t('ticket'), job.ticketNo],
    [t('job_type'), jobTypeName(job, lang)],
    [t('customer'), job.customerName],
    [t('customer_ref'), job.customerRef],
    [t('site_address'), job.siteAddress],
    [t('worker'), job.worker],
    ['GPS (Device)', jobGpsTxt],
    [t('material'), job.material],
    [t('quantity'), qty],
    ['Device Captured', fmtDateTime(job.createdAt, lang)],
    [t('arrival'), fmtDateTime(job.arrivalAt, lang)],
    [t('completion'), fmtDateTime(job.completedAt, lang)],
    ['Server Receipt', job.serverReceiptAt ? fmtDateTime(job.serverReceiptAt, lang) : ''],
    ['PDF Generated', `${fmtDateTime(now, lang)} (${fmtTzOffset(now)})`],
  ];
  const labelW = 130;
  for (const [k, v] of rows) {
    if (!v || v === '—') continue;
    const lines = doc.splitTextToSize(pdfSafe(v), W - 2 * M - labelW) as string[];
    ensure(14 * lines.length + 4);
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...NAVY);
    doc.text(k, M, y + 10);
    doc.setFont('helvetica', 'normal').setTextColor(30, 30, 30);
    lines.forEach((ln, i) => doc.text(ln, M + labelW, y + 10 + i * 13));
    y += 13 * lines.length + 4;
    doc.setDrawColor(225, 229, 238).line(M, y, W - M, y);
    y += 3;
  }

  // Recipient / Send-To Info
  if (job.sendInfo && (job.sendInfo.recipientName || job.sendInfo.recipientEmail || job.sendInfo.recipientPhone || job.sendInfo.recipientCompany)) {
    heading('Recipient / Proof Delivery Info');
    const sendRows: [string, string][] = [
      ['Recipient', job.sendInfo.recipientName],
      ['Company', job.sendInfo.recipientCompany],
      ['Email', job.sendInfo.recipientEmail],
      ['Phone / SMS', job.sendInfo.recipientPhone],
      ['Reference #', job.sendInfo.referenceNo],
      ['Delivery Method', job.sendInfo.deliveryMethod.toUpperCase()],
      ['Routing Notes', job.sendInfo.deliveryNotes],
    ];
    for (const [k, v] of sendRows) {
      if (!v) continue;
      const lines = doc.splitTextToSize(pdfSafe(v), W - 2 * M - labelW) as string[];
      ensure(14 * lines.length + 4);
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...NAVY);
      doc.text(k, M, y + 10);
      doc.setFont('helvetica', 'normal').setTextColor(30, 30, 30);
      lines.forEach((ln, i) => doc.text(ln, M + labelW, y + 10 + i * 13));
      y += 13 * lines.length + 4;
      doc.setDrawColor(225, 229, 238).line(M, y, W - M, y);
      y += 3;
    }
  }

  // Structured Work Report (Voice / AI / Offline)
  if (job.structuredReport) {
    heading('Structured Field Report');
    const sr = job.structuredReport;
    if (sr.workPerformed) para(`Work Performed: ${sr.workPerformed}`, 10, [30, 30, 30]);
    if (sr.materialsUsed.length) para(`Materials Used: ${sr.materialsUsed.join(', ')}`, 10, [30, 30, 30]);
    if (sr.equipment.length) para(`Equipment Installed/Repaired: ${sr.equipment.join(', ')}`, 10, [30, 30, 30]);
    if (sr.measurements.length) para(`Measurements & Readings: ${sr.measurements.join(', ')}`, 10, [30, 30, 30]);
    if (sr.inspectionResults.length) para(`Inspection & Test Results: ${sr.inspectionResults.join('; ')}`, 10, [30, 30, 30]);
  }

  if (job.notes.trim() && job.notes.trim() !== job.structuredReport?.workPerformed?.trim()) {
    heading(t('notes'));
    para(job.notes, 10, [30, 30, 30]);
  }

  // Checklist
  heading(t('checklist'));
  for (const item of tpl.checklist) {
    const v = job.checklist[item.id];
    ensure(16);
    doc.setFont('courier', 'bold').setFontSize(10).setTextColor(...(v ? BLUE : GREY));
    doc.text(v ? '[X]' : '[ ]', M, y + 10);
    doc.setFont('helvetica', 'normal').setTextColor(30, 30, 30);
    doc.text(pdfSafe(tl(item.label, lang)), M + 28, y + 10);
    y += 15;
  }

  // Photos
  const colW = (W - 2 * M - 16) / 2;
  for (const stage of STAGES) {
    const items = input.photos.filter((p) => p.meta.stage === stage);
    if (!items.length) continue;
    const firstH = Math.max(...items.slice(0, 2).map((p) => Math.min(colW * (p.meta.height / Math.max(1, p.meta.width)), 220)));
    ensure(34 + firstH + 70);
    heading(`${t('photos')} - ${t(`stage_${stage}` as StrKey)} (${items.length})`);
    for (let i = 0; i < items.length; i += 2) {
      const pair = items.slice(i, i + 2);
      const heights = pair.map((p) => Math.min(colW * (p.meta.height / Math.max(1, p.meta.width)), 220));
      const imgH = Math.max(...heights);
      ensure(imgH + 70);
      pair.forEach((p, j) => {
        const x = M + j * (colW + 16);
        const ratio = p.meta.width / Math.max(1, p.meta.height);
        let w = colW, h = colW / ratio;
        if (h > imgH) { h = imgH; w = h * ratio; }
        doc.setDrawColor(210, 215, 225).rect(x, y, colW, imgH);
        doc.addImage(new Uint8Array(p.preview), 'JPEG', x + (colW - w) / 2, y + (imgH - h) / 2, w, h);
        let ty = y + imgH + 11;
        doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...NAVY);
        const src = p.meta.source === 'camera' ? t('source_camera') : t('source_import');
        doc.text(pdfSafe(`${fmtDateTime(p.meta.capturedAt, lang)} ${fmtTzOffset(p.meta.capturedAt)} | ${src}`), x, ty);
        ty += 10;
        doc.setFont('helvetica', 'normal').setTextColor(...GREY);
        const gpsTxt = p.meta.gps ? fmtGps(p.meta.gps) : p.meta.gpsStatus === 'denied' ? t('gps_denied') : t('gps_unavailable');
        doc.text(pdfSafe(`GPS: ${gpsTxt}`), x, ty);
        ty += 10;
        if (p.meta.caption) {
          doc.text(doc.splitTextToSize(pdfSafe(p.meta.caption), colW)[0] as string, x, ty);
          ty += 10;
        }
        doc.setFont('courier', 'normal').setFontSize(6.5);
        doc.text(`SHA-256 ${p.meta.sha256}`, x, ty);
      });
      y += imgH + 62;
    }
  }

  // Proof Videos
  const videos = input.videos ?? [];
  if (videos.length > 0) {
    heading(`Proof Video Evidence (${videos.length})`);
    for (const v of videos) {
      ensure(42);
      const uploaded = v.source === 'import';
      const vGps = uploaded ? 'not recorded (uploaded file)' : v.gps ? fmtGps(v.gps) : v.gpsStatus;
      para(
        `${v.fileName} (${v.durationSec}s, ${fmtBytes(v.bytes)}) | ${uploaded ? 'Uploaded from phone' : 'Captured'}: ${fmtDateTime(v.capturedAt, lang)} | GPS: ${vGps}`,
        9,
        [30, 30, 30],
      );
      doc.setFont('courier', 'normal').setFontSize(7).setTextColor(...GREY);
      doc.text(`SHA-256 ${v.sha256}`, M, y + 7);
      y += 14;
    }
  }

  // Signatures (Technician & Customer, or legacy single signature)
  const renderSig = (label: string, sig: Signature) => {
    ensure(34 + 150);
    heading(label);
    para(t('sign_ack'), 9);
    try {
      doc.addImage(sig.png, 'PNG', M, y + 4, 220, 80, undefined, 'FAST');
    } catch {
      /* ignore */
    }
    doc.setDrawColor(...GREY).line(M, y + 86, M + 240, y + 86);
    y += 98;
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(30, 30, 30);
    const roleTag = sig.role ? ` (${sig.role.toUpperCase()})` : '';
    const verTag = sig.reportVersion ? ` · Report v${sig.reportVersion}` : '';
    doc.text(pdfSafe(`${t('signed_by')}: ${sig.signerName}${roleTag}${verTag}`), M, y);
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...GREY);
    doc.text(pdfSafe(`${fmtDateTime(sig.signedAt, lang)} ${fmtTzOffset(sig.signedAt)}`), M, y + 12);
    doc.setFont('courier', 'normal').setFontSize(6.5);
    doc.text(`SHA-256 ${sig.sha256}`, M, y + 24);
    y += 34;
  };

  if (job.technicianSignature) renderSig('Technician Signature', job.technicianSignature);
  if (job.customerSignature) renderSig('Customer Approval & Signature', job.customerSignature);
  if (!job.technicianSignature && !job.customerSignature && job.signature) {
    renderSig(t('signature'), job.signature);
  }

  // Integrity & Verification Disclosure
  heading(t('integrity'));
  para(t('integrity_note'), 9);
  para(NON_CLAIM_NOTICE, 8, GREY);
  y += 4;
  doc.setFont('courier', 'normal').setFontSize(7).setTextColor(30, 30, 30);
  for (const p of input.photos) {
    ensure(11);
    doc.text(pdfSafe(`${p.meta.stage.padEnd(7)} ${p.meta.sha256}  ${p.meta.fileName}`).slice(0, 120), M, y + 8);
    y += 10;
  }
  for (const v of videos) {
    ensure(11);
    doc.text(pdfSafe(`video   ${v.sha256}  ${v.fileName}`).slice(0, 120), M, y + 8);
    y += 10;
  }
  ensure(24);
  y += 6;
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...NAVY);
  doc.text(`${t('history_head')} (${history.events})`, M, y + 8);
  doc.setFont('courier', 'normal').setFontSize(7).setTextColor(30, 30, 30);
  doc.text(history.hash, M, y + 18);
  y += 24;

  // Footer
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GREY);
    doc.text(pdfSafe(`${t('generated_by')} | ${job.ticketNo} v${version}`), M, H - 22);
    doc.text(`${t('page')} ${i} ${t('of')} ${pages}`, W - M, H - 22, { align: 'right' });
  }
  return doc.output('arraybuffer');
}
