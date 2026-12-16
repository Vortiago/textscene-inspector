import { describe, expect, it, vi } from 'vitest';
import { rendererMemory } from './rendererMemory.mjs';

function browser(processInfo) {
  const send = vi.fn(async () => ({ processInfo }));
  const detach = vi.fn();
  const session = vi.fn(async () => ({ send, detach }));
  const page = { context: () => ({ browser: () => ({ newBrowserCDPSession: session }) }) };
  return { send, detach, page, frame: { page: () => page }, session };
}

describe('isolated renderer peak memory', () => {
  it.each(['page', 'frame'])('reads the highest individual renderer high-water via %s', async (key) => {
    const context = browser([
      { type: 'browser', id: 100 },
      { type: 'GPU', id: 101 },
      { type: 'renderer', id: 102 },
      { type: 'renderer', id: 103 },
      { type: 'renderer', id: 103 },
    ]);
    const read = vi.fn(
      async (path) => 'VmRSS: 1888 kB\nVmHWM:\t' + (path.includes('102') ? 2000 : 2700) + ' kB\n'
    );
    expect(await rendererMemory(context[key], { read, platform: 'linux' })).toEqual({
      rendererCount: 2,
      peakRendererRssBytes: 2700 * 1024,
    });
    expect(read.mock.calls).toEqual([
      ['/proc/102/status', 'utf8'],
      ['/proc/103/status', 'utf8'],
    ]);
    expect(context.send).toHaveBeenCalledWith('SystemInfo.getProcessInfo');
    expect(context.detach).toHaveBeenCalledOnce();
  });

  it.each([0, -5, 0.5, '12', '../status', Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid renderer id %j',
    async (id) => {
      const context = browser([{ type: 'renderer', id }]);
      const read = vi.fn();
      expect(await rendererMemory(context.page, { read, platform: 'linux' })).toBeNull();
      expect(read).not.toHaveBeenCalled();
      expect(context.detach).toHaveBeenCalledOnce();
    }
  );

  it.each(['VmRSS: 5 kB', 'VmHWM: 0 kB', 'VmHWM: 5 B', 'VmHWM: -5 kB', 'VmHWM: 9999999999999999 kB'])(
    'does not infer missing or invalid peaks from %s',
    async (text) => {
      const context = browser([{ type: 'renderer', id: 1 }]);
      expect(await rendererMemory(context.page, { read: async () => text, platform: 'linux' })).toBeNull();
    }
  );

  it('keeps memory unknown when unavailable and always detaches after connecting', async () => {
    const context = browser([]);
    const read = vi.fn();
    expect(await rendererMemory(context.page, { read, platform: 'win32' })).toBeNull();
    expect(context.session).not.toHaveBeenCalled();
    expect(await rendererMemory(context.frame, { read, platform: 'linux' })).toBeNull();
    context.send.mockRejectedValueOnce(new Error('no process info'));
    expect(await rendererMemory(context.page, { read, platform: 'linux' })).toBeNull();
    expect(context.detach).toHaveBeenCalledTimes(2);
    expect(read).not.toHaveBeenCalled();
    const gone = browser([{ type: 'renderer', id: 2 }]);
    read.mockRejectedValueOnce(new Error('process exited'));
    expect(await rendererMemory(gone.page, { read, platform: 'linux' })).toBeNull();
  });
});
