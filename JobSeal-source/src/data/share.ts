import { registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { shareTitle } from '../core/share-title';
import type { Lang, ReportRecord, VideoMeta } from '../core/types';
import { db } from './db';
import { fitForEmail, isIos, isNative } from './media';

const NativePdf = registerPlugin<{ open(o: { uri: string }): Promise<void> }>('JobSealPdf');

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** Copies the recipient so it can be pasted into Mail; the share sheet cannot fill it in. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Saves a temporary copy and resolves to its location. */
async function writeTemp(data: ArrayBuffer, path: string): Promise<string> {
  // Videos are large, so they cross to the native side in pieces. Base64 pieces must be a multiple of 3 bytes.
  const piece = 3 * 1024 * 1024;
  const directory = Directory.Cache;
  const { uri } = await Filesystem.writeFile({ path, data: toBase64(data.slice(0, piece)), directory });
  for (let at = piece; at < data.byteLength; at += piece) {
    await Filesystem.appendFile({ path, data: toBase64(data.slice(at, at + piece)), directory });
  }
  return uri;
}

/** Shares a file via the OS share sheet. Resolves true if the share completed. */
export async function shareFile(data: ArrayBuffer, fileName: string, mime: string, title: string): Promise<boolean> {
  if (isNative()) {
    const uri = await writeTemp(data, fileName);
    const file = mime.startsWith('video/') ? await fitForEmail(uri, data.byteLength) : uri;
    try {
      await Share.share({ title, files: [file], dialogTitle: title });
      return true;
    } catch (e) {
      if (/cancel/i.test(String((e as Error)?.message ?? e))) return false;
      throw e;
    }
  }
  const file = new File([data], fileName, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ title, files: [file] });
      return true;
    } catch {
      return false;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

async function reportTitle(rec: ReportRecord, lang: Lang): Promise<{ subject: string; fileName: string }> {
  const job = await db.jobs.get(rec.jobId);
  if (!job) return { subject: rec.fileName, fileName: rec.fileName };
  const photos = await db.photos.where('jobId').equals(rec.jobId).count();
  return shareTitle(job, photos ? 'share_photo_report' : 'share_report', { lang, tag: `v${rec.version}`, ext: 'pdf' });
}

export async function shareReport(rec: ReportRecord, pdf: ArrayBuffer, lang: Lang): Promise<boolean> {
  const { subject, fileName } = await reportTitle(rec, lang);
  return shareFile(pdf, fileName, 'application/pdf', subject);
}

/** Opens a saved report to read or print. Android has no built-in viewer, so its share sheet offers the PDF apps. */
export async function openReport(rec: ReportRecord, lang: Lang): Promise<void> {
  const data = await db.reportData.get(rec.id);
  if (!data) throw new Error('missing');
  if (isIos()) {
    const { fileName } = await reportTitle(rec, lang);
    await NativePdf.open({ uri: await writeTemp(data.pdf, fileName) });
  } else if (isNative()) {
    await shareReport(rec, data.pdf, lang);
  } else {
    window.open(URL.createObjectURL(new Blob([data.pdf], { type: 'application/pdf' })), '_blank');
  }
}

/** Resolves to the name the video was sent under, or null if sharing was cancelled. */
export async function shareVideo(video: VideoMeta, copy: { data: ArrayBuffer; fileName: string; mime: string }, lang: Lang): Promise<string | null> {
  const job = await db.jobs.get(video.jobId);
  const at = new Date(video.capturedAt);
  const tag = [at.getHours(), at.getMinutes(), at.getSeconds()].map((n) => String(n).padStart(2, '0')).join('');
  const ext = /\.([a-z0-9]+)$/i.exec(copy.fileName)?.[1].toLowerCase() ?? 'mp4';
  const { subject, fileName } = job ? shareTitle(job, 'share_video', { lang, tag, ext }) : { subject: copy.fileName, fileName: copy.fileName };
  return (await shareFile(copy.data, fileName, copy.mime, subject)) ? fileName : null;
}
