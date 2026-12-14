import { describe, expect, it, vi } from 'vitest';
import { CPU_INTERVAL_US, samplesDuringTasks, startTaskProfile } from './taskProfile.mjs';

const node = (id, functionName, children) => ({
  id,
  callFrame: { functionName, url: '', lineNumber: 0, columnNumber: 0 },
  children,
});

function profile() {
  return {
    startTime: 1000000,
    endTime: 1300000,
    nodes: [node(1, 'draw', [2, 4]), node(2, 'parse', [3]), node(3, 'parse'), node(4, 'upload')],
    samples: [1, 2, 3, 4, 4],
    timeDeltas: [10000, 10000, 1000, 59000, 60000],
  };
}

const label = ({ functionName }) => ({ name: functionName, source: 'browser' });
const tasks = [
  { startTime: 15, duration: 60 },
  { startTime: 75, duration: 60 },
];

describe('CPU samples during long tasks', () => {
  it('assigns adjacent frames and late samples to the right interval, including the left edge only', () => {
    const unordered = { ...profile(), timeDeltas: [10000, 10000, -1000, 1000, 10000] };
    const frames = [
      { startTime: 10, duration: 10 },
      { startTime: 20, duration: 10 },
    ];
    expect(samplesDuringTasks(unordered, 1000000, frames, label).map((r) => r.samples)).toEqual([2, 2]);
    expect(samplesDuringTasks(unordered, 1000000, frames.toReversed(), label).map((r) => r.samples)).toEqual([
      2, 2,
    ]);
    expect(samplesDuringTasks(unordered, 1000000, [], label)).toEqual([]);
  });

  it.each(['Profiler.start', 'Profiler.stop', 'Performance.getMetrics'])(
    'detaches when %s rejects',
    async (bad) => {
      const session = {
        send: vi.fn(async (command) => {
          if (command === bad) throw new Error(bad);
          return { profile: profile() };
        }),
        detach: vi.fn(),
      };
      const page = { context: () => ({ newCDPSession: async () => session }) };
      const attempt = async () => (await startTaskProfile(page))(tasks);
      await expect(attempt()).rejects.toThrow(bad);
      expect(session.detach).toHaveBeenCalledOnce();
    }
  );

  it('aligns ticks to navigation and counts both ends of a call without double-counting recursion', () => {
    const [first, second] = samplesDuringTasks(profile(), 1005000, tasks, label);
    expect(first).toEqual({
      samples: 2,
      sites: [
        { name: 'parse', source: 'browser', self: 2, total: 2 },
        { name: 'draw', source: 'browser', self: 0, total: 2 },
      ],
    });
    expect(second.samples).toBe(1);
    expect(second.sites[0]).toMatchObject({ name: 'upload', self: 1, total: 1 });
  });

  it('keeps an unsampled task when a new renderer starts recording after navigation', () => {
    const windows = samplesDuringTasks(profile(), 900000, tasks, label);
    expect(windows[0]).toEqual({ samples: 0, sites: [] });
    expect(windows[1].samples).toBe(3);
  });

  it('rejects incomplete profiles and invalid clocks instead of reporting an idle page', () => {
    for (const navigation of [NaN, Infinity, 1500000])
      expect(() => samplesDuringTasks(profile(), navigation, tasks, label)).toThrow(/Navigation/);
    const missing = { ...profile(), timeDeltas: [123] };
    expect(() => samplesDuringTasks(missing, 1005000, tasks, label)).toThrow(/timed CPU/);
    const unknown = { ...profile(), samples: [1, 2, 8, 4, 4] };
    expect(() => samplesDuringTasks(unknown, 1005000, tasks, label)).toThrow(/unknown call frame/);
  });

  it('uses the navigated page clock and records the coverage of a renderer change', async () => {
    const send = vi.fn(async (command) => {
      if (command === 'Profiler.stop') return { profile: profile() };
      if (command === 'Performance.getMetrics') return { metrics: [{ name: 'NavigationStart', value: 0.9 }] };
    });
    const session = { send, detach: vi.fn() };
    const page = { context: () => ({ newCDPSession: async () => session }), url: () => 'http://localhost/' };
    const stop = await startTaskProfile(page);
    expect(send).toHaveBeenCalledWith('Profiler.setSamplingInterval', { interval: CPU_INTERVAL_US });
    expect(send).toHaveBeenLastCalledWith('Profiler.start');
    const { cpuWindow, longTasks } = await stop(tasks);
    expect(session.detach).toHaveBeenCalledOnce();
    expect(cpuWindow).toEqual({ startTime: 100, endTime: 400 });
    expect(longTasks[1]).toMatchObject({ startTime: 75, duration: 60, cpu: { samples: 3 } });
    expect(longTasks[1].cpu.sites[0].name).toBe('parse');
  });
});
