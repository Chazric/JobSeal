import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ record: vi.fn(), finish: vi.fn() }));
vi.mock('@capacitor/core', async (orig) => ({ ...(await orig<typeof import('@capacitor/core')>()), registerPlugin: () => native }));

import { recordVideoNative } from '../data/media';

describe('iPhone video recording', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
    native.record.mockResolvedValue({ webPath: 'capacitor://localhost/_capacitor_file_/x.mov', format: 'mov' });
  });

  it('hands over the recorded file unchanged and clears the temporary clip', async () => {
    native.finish.mockResolvedValue({ kept: false });
    let got: File | undefined;
    expect(await recordVideoNative(async (f) => { got = f; return true; })).toBe('saved');
    expect(got?.type).toBe('video/quicktime');
    expect(got?.size).toBe(3);
    expect(native.finish).toHaveBeenCalledWith({ keepInPhotos: false });
  });

  it('puts the recording in Photos when it cannot be saved', async () => {
    native.finish.mockResolvedValue({ kept: true });
    expect(await recordVideoNative(async () => false)).toBe('kept');
    expect(native.finish).toHaveBeenCalledWith({ keepInPhotos: true });
  });

  it('saves nothing when the user cancels', async () => {
    native.record.mockResolvedValue({ cancelled: true });
    const save = vi.fn();
    expect(await recordVideoNative(save)).toBe('cancelled');
    expect(save).not.toHaveBeenCalled();
  });

  it('reports a denied camera', async () => {
    native.record.mockRejectedValue(Object.assign(new Error('x'), { code: 'camera_denied' }));
    await expect(recordVideoNative(async () => true)).rejects.toThrow('camera_denied');
  });
});
