import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './media';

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

/** Shares a file via the OS share sheet. Resolves true if the share completed. */
export async function shareFile(data: ArrayBuffer, fileName: string, mime: string, title: string): Promise<boolean> {
  if (isNative()) {
    // Videos are large, so they cross to the native side in pieces. Base64 pieces must be a multiple of 3 bytes.
    const piece = 3 * 1024 * 1024;
    const path = fileName;
    const directory = Directory.Cache;
    const { uri } = await Filesystem.writeFile({ path, data: toBase64(data.slice(0, piece)), directory });
    for (let at = piece; at < data.byteLength; at += piece) {
      await Filesystem.appendFile({ path, data: toBase64(data.slice(at, at + piece)), directory });
    }
    try {
      await Share.share({ title, files: [uri], dialogTitle: title });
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
