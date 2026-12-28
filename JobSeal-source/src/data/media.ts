import { Capacitor, registerPlugin } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Geolocation } from '@capacitor/geolocation';
import type { GpsFix, GpsStatus } from '../core/types';

export const isNative = () => Capacitor.isNativePlatform();
export const isIos = () => Capacitor.getPlatform() === 'ios';

export interface RawImage {
  bytes: ArrayBuffer;
  mime: string;
  fileName: string;
}

export class MediaError extends Error {}

/** Opens the native camera. Returns null when the user cancels. */
export async function captureNative(): Promise<RawImage | null> {
  try {
    const perm = await Camera.checkPermissions();
    if (perm.camera === 'denied') throw new MediaError('camera_denied');
    if (perm.camera !== 'granted') {
      const req = await Camera.requestPermissions({ permissions: ['camera'] });
      if (req.camera === 'denied') throw new MediaError('camera_denied');
    }
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Uri,
      quality: 92,
      correctOrientation: true,
      saveToGallery: false,
    });
    if (!photo.webPath) return null;
    const res = await fetch(photo.webPath);
    const bytes = await res.arrayBuffer();
    const fmt = photo.format || 'jpeg';
    return { bytes, mime: `image/${fmt === 'jpg' ? 'jpeg' : fmt}`, fileName: `camera_${Date.now()}.${fmt}` };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (e instanceof MediaError) throw e;
    if (/cancel/i.test(msg)) return null;
    if (/denied|permission/i.test(msg)) throw new MediaError('camera_denied');
    throw e;
  }
}

export async function readFile(file: File): Promise<RawImage> {
  return { bytes: await file.arrayBuffer(), mime: file.type || 'image/jpeg', fileName: file.name || 'import.jpg' };
}

export async function getGps(): Promise<{ gps: GpsFix | null; status: GpsStatus }> {
  try {
    if (isNative()) {
      let perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted') perm = await Geolocation.requestPermissions({ permissions: ['location'] });
      if (perm.location === 'denied') return { gps: null, status: 'denied' };
    }
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }).catch((e) => {
      if ((e as { code?: number })?.code === 1) throw e;
      return Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 });
    });
    return {
      gps: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy, fixAt: pos.timestamp },
      status: 'ok',
    };
  } catch (e) {
    const err = e as { code?: number; message?: string };
    if (err?.code === 1 || /denied|permission/i.test(err?.message ?? '')) return { gps: null, status: 'denied' };
    return { gps: null, status: 'unavailable' };
  }
}

async function decode(blob: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

/** Creates an orientation-corrected JPEG preview (max 1600 px) for display and reports. */
export async function makePreview(raw: RawImage, maxSide = 1600) {
  const img = await decode(new Blob([raw.bytes], { type: raw.mime }));
  try {
    const scale = Math.min(1, maxSide / Math.max(img.w, img.h));
    const w = Math.max(1, Math.round(img.w * scale));
    const h = Math.max(1, Math.round(img.h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img.src, 0, 0, w, h);
    const blob = await new Promise<Blob>((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.82),
    );
    return { preview: await blob.arrayBuffer(), width: img.w, height: img.h };
  } finally {
    img.close();
  }
}

/** Bigger files can make the phone run out of memory while they are fingerprinted. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export async function readVideo(file: File): Promise<RawImage & { durationSec: number }> {
  if (file.size > MAX_VIDEO_BYTES) throw new MediaError('video_too_large');
  const url = URL.createObjectURL(file);
  const durationSec = await new Promise<number>((resolve) => {
    const v = document.createElement('video');
    const done = (sec: number) => {
      clearTimeout(timer);
      resolve(Number.isFinite(sec) ? Math.round(sec) : 0);
    };
    const timer = setTimeout(() => done(0), 5000);
    v.preload = 'metadata';
    v.onloadedmetadata = () => done(v.duration);
    v.onerror = () => done(0);
    v.src = url;
  });
  URL.revokeObjectURL(url);
  return { bytes: await file.arrayBuffer(), mime: file.type || 'video/mp4', fileName: file.name || `video_${Date.now()}.mp4`, durationSec };
}

interface JobSealVideoPlugin {
  record(): Promise<{ cancelled?: boolean; webPath?: string; format?: string }>;
  finish(o: { keepInPhotos: boolean }): Promise<{ kept: boolean }>;
  shrink(o: { uri: string; maxBytes: number }): Promise<{ uri?: string }>;
}

const NativeVideo = registerPlugin<JobSealVideoPlugin>('JobSealVideo');

export const hasNativeVideo = isIos;

/** Email adds about a third to an attachment, and Gmail stops at 25 MB. */
export const EMAIL_VIDEO_LIMIT = 16 * 1024 * 1024;

/** The file to send: a smaller copy when the video is too big for email and iPhone can make one, else the same file. */
export async function fitForEmail(uri: string, bytes: number): Promise<string> {
  if (bytes <= EMAIL_VIDEO_LIMIT || !hasNativeVideo()) return uri;
  try {
    return (await NativeVideo.shrink({ uri, maxBytes: EMAIL_VIDEO_LIMIT })).uri ?? uri;
  } catch {
    return uri;
  }
}

/**
 * Records HD video on iPhone and hands it to `save`. If `save` fails, the recording goes to Photos so it is not lost.
 * Resolves to 'kept' in that case.
 */
export async function recordVideoNative(save: (file: File) => Promise<boolean>): Promise<'saved' | 'cancelled' | 'kept' | 'failed'> {
  let clip: Awaited<ReturnType<JobSealVideoPlugin['record']>>;
  try {
    clip = await NativeVideo.record();
  } catch (e) {
    if ((e as { code?: string }).code === 'camera_denied') throw new MediaError('camera_denied');
    throw e;
  }
  if (clip.cancelled || !clip.webPath) return 'cancelled';
  let saved = false;
  try {
    const blob = await (await fetch(clip.webPath)).blob();
    const mime = clip.format === 'mp4' ? 'video/mp4' : 'video/quicktime';
    saved = await save(new File([blob], `video_${Date.now()}.${clip.format ?? 'mov'}`, { type: mime }));
  } catch {
    saved = false;
  }
  const { kept } = await NativeVideo.finish({ keepInPhotos: !saved });
  return saved ? 'saved' : kept ? 'kept' : 'failed';
}
