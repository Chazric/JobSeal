export interface SendableVideo {
  data: ArrayBuffer;
  fileName: string;
  mime: string;
}

/**
 * An MP4 copy for sending. Picture and sound are copied, not re-compressed, and the saved original is never touched.
 * Falls back to the original file when it cannot be repackaged without losing something.
 */
export async function toMp4(data: ArrayBuffer, fileName: string, mime: string): Promise<SendableVideo> {
  const original = { data, fileName, mime };
  if (mime === 'video/mp4') return original;
  try {
    const { ALL_FORMATS, BufferSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } = await import('mediabunny');
    const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(data) });
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({ input, output });
    if (!conversion.isValid || conversion.discardedTracks.length > 0) return original;
    await conversion.execute();
    if (!target.buffer) return original;
    return { data: target.buffer, fileName: `${fileName.replace(/\.[^.]+$/, '')}.mp4`, mime: 'video/mp4' };
  } catch {
    return original;
  }
}
