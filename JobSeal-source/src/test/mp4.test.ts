import { readFileSync } from 'node:fs';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import { toMp4 } from '../data/mp4';

const file = readFileSync(new URL('./fixtures/phone.mov', import.meta.url));
const mov = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

describe('sending a video', () => {
  it('turns an iPhone MOV into an MP4 with picture and sound, leaving the original alone', async () => {
    const before = new Uint8Array(mov.slice(0));
    const out = await toMp4(mov, 'IMG_1.MOV', 'video/quicktime');
    expect([out.fileName, out.mime]).toEqual(['IMG_1.mp4', 'video/mp4']);
    const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(out.data) });
    expect((await input.getFormat()).name).toBe('MP4');
    expect(await input.getPrimaryVideoTrack()).toBeTruthy();
    expect(await input.getPrimaryAudioTrack()).toBeTruthy();
    expect(await input.computeDuration()).toBeCloseTo(1, 0);
    expect(new Uint8Array(mov)).toEqual(before);
  });

  it('sends the original when it cannot be repackaged', async () => {
    const junk = new TextEncoder().encode('not a video').buffer as ArrayBuffer;
    expect(await toMp4(junk, 'a.mov', 'video/quicktime')).toEqual({ data: junk, fileName: 'a.mov', mime: 'video/quicktime' });
  });
});
