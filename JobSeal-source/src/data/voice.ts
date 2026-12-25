export interface VoiceCaptureResult {
  transcript: string;
  durationSec: number;
  audio?: ArrayBuffer;
  mime?: string;
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecCtor = new () => SpeechRecLike;

function getSpeechCtor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecCtor; webkitSpeechRecognition?: SpeechRecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function supportsSpeechRecognition(): boolean {
  return getSpeechCtor() !== null;
}

export function supportsAudioRecording(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';
}

export interface VoiceRecorderSession {
  stop: () => Promise<VoiceCaptureResult>;
}

/**
 * Starts a 15-second (configurable) microphone + on-device speech recognition session.
 * Automatically stops when `maxSeconds` elapses and invokes `onDone`.
 */
export async function startVoiceCapture(opts: {
  lang?: string;
  maxSeconds?: number;
  onTick?: (elapsedSec: number, remainingSec: number) => void;
  onTranscript?: (text: string) => void;
  onDone?: (res: VoiceCaptureResult) => void;
}): Promise<VoiceRecorderSession> {
  const maxSec = opts.maxSeconds ?? 15;
  const startedAt = Date.now();
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  const chunks: BlobPart[] = [];
  let mime = 'audio/webm';
  let finalText = '';
  let interimText = '';
  let stopped = false;

  if (supportsAudioRecording()) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      mime = recorder.mimeType || preferred || 'audio/webm';
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.start(250);
    } catch {
      /* continue with speech-only or manual typing */
    }
  }

  const Ctor = getSpeechCtor();
  let rec: SpeechRecLike | null = null;
  if (Ctor) {
    try {
      rec = new Ctor();
      rec.lang = opts.lang === 'fr' ? 'fr-FR' : opts.lang === 'es' ? 'es-ES' : 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let fin = '';
        let intr = '';
        for (let i = 0; i < ev.results.length; i++) {
          const r = ev.results[i];
          const txt = r[0]?.transcript ?? '';
          if (r.isFinal) fin += `${txt} `;
          else intr += txt;
        }
        finalText = fin.trim();
        interimText = intr.trim();
        opts.onTranscript?.([finalText, interimText].filter(Boolean).join(' ').trim());
      };
      rec.onerror = () => undefined;
      rec.start();
    } catch {
      rec = null;
    }
  }

  const stop = async (): Promise<VoiceCaptureResult> => {
    if (stopped) {
      return {
        transcript: [finalText, interimText].filter(Boolean).join(' ').trim(),
        durationSec: Math.min(maxSec, Math.max(1, Math.round((Date.now() - startedAt) / 1000))),
      };
    }
    stopped = true;
    clearInterval(timer);
    try {
      rec?.stop();
    } catch {
      /* ignore */
    }

    let audio: ArrayBuffer | undefined;
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder!.onstop = () => resolve();
        try {
          recorder!.stop();
        } catch {
          resolve();
        }
      });
    }
    if (chunks.length > 0) {
      const blob = new Blob(chunks, { type: mime });
      audio = await blob.arrayBuffer();
    }
    stream?.getTracks().forEach((tr) => tr.stop());

    const result: VoiceCaptureResult = {
      transcript: [finalText, interimText].filter(Boolean).join(' ').trim(),
      durationSec: Math.min(maxSec, Math.max(1, Math.round((Date.now() - startedAt) / 1000))),
      audio,
      mime,
    };
    opts.onDone?.(result);
    return result;
  };

  const timer = window.setInterval(() => {
    const elapsed = Math.min(maxSec, Math.floor((Date.now() - startedAt) / 1000));
    const remaining = Math.max(0, maxSec - elapsed);
    opts.onTick?.(elapsed, remaining);
    if (remaining <= 0) {
      void stop();
    }
  }, 250);

  return { stop };
}
