import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ shrink: vi.fn(), platform: 'ios' }));
vi.mock('@capacitor/core', async (orig) => {
  const real = await orig<typeof import('@capacitor/core')>();
  return { ...real, registerPlugin: () => native, Capacitor: { ...real.Capacitor, getPlatform: () => native.platform } };
});

import { EMAIL_VIDEO_LIMIT, fitForEmail } from '../data/media';

const big = EMAIL_VIDEO_LIMIT + 1;

describe('fitting a video into email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.platform = 'ios';
  });

  it('leaves room for the size email adds, under the 25 MB Gmail limit', () => {
    expect(EMAIL_VIDEO_LIMIT * 1.37).toBeLessThan(25_000_000);
  });

  it('sends small videos as they are', async () => {
    expect(await fitForEmail('file:///a.mp4', EMAIL_VIDEO_LIMIT)).toBe('file:///a.mp4');
    expect(native.shrink).not.toHaveBeenCalled();
  });

  it('sends the smaller copy of a big video', async () => {
    native.shrink.mockResolvedValue({ uri: 'file:///small/a.mp4' });
    expect(await fitForEmail('file:///a.mp4', big)).toBe('file:///small/a.mp4');
    expect(native.shrink).toHaveBeenCalledWith({ uri: 'file:///a.mp4', maxBytes: EMAIL_VIDEO_LIMIT });
  });

  it('sends the full video when no smaller copy fits, fails, or is not on iPhone', async () => {
    native.shrink.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('x'));
    expect(await fitForEmail('file:///a.mp4', big)).toBe('file:///a.mp4');
    expect(await fitForEmail('file:///a.mp4', big)).toBe('file:///a.mp4');
    native.platform = 'android';
    expect(await fitForEmail('file:///a.mp4', big)).toBe('file:///a.mp4');
    expect(native.shrink).toHaveBeenCalledTimes(2);
  });
});
