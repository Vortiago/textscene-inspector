import { profileLabels } from './profileLabels.mjs';

export const CPU_INTERVAL_US = 1000;

// PerformanceEntry timestamps start at navigation. DevTools reports profile ticks in monotonic microseconds.
export function samplesDuringTasks(
  { nodes, startTime, endTime, samples, timeDeltas },
  navigationStart,
  tasks,
  labelOf
) {
  if (
    !Number.isFinite(navigationStart) ||
    !Number.isFinite(startTime) ||
    !(startTime < endTime) ||
    navigationStart > endTime
  )
    throw new Error(
      `Navigation tick ${navigationStart} and CPU recording [${startTime}, ${endTime}] do not overlap`
    );
  if (!samples?.length || samples.length !== timeDeltas?.length)
    throw new Error('Expected a timed CPU profile with samples');
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parents = new Map();
  for (const node of nodes) for (const child of node.children ?? []) parents.set(child, node.id);
  const labels = new Map();
  const windows = tasks.map(({ startTime, duration }) => ({
    start: startTime * 1000,
    end: (startTime + duration) * 1000,
    ticks: 0,
    sites: new Map(),
  }));
  // Frame and long-task ranges usually arrive in time order. A late sample can have a negative delta.
  const ordered = windows.every((w, i) => !i || w.start >= windows[i - 1].end);
  let next = 0;
  let time = startTime - navigationStart;
  for (let i = 0; i < samples.length; i++) {
    time += timeDeltas[i];
    let task;
    if (ordered) {
      while (next && time < windows[next - 1].end) next--;
      while (next < windows.length && time >= windows[next].end) next++;
      if (windows[next]?.start <= time) task = windows[next];
    } else task = windows.find((w) => w.start <= time && time < w.end);
    if (!task) continue;
    task.ticks++;
    // Count one appearance per stack, including recursive callers.
    const seen = new Set();
    for (let id = samples[i]; id !== undefined; id = parents.get(id)) {
      const node = byId.get(id);
      if (!node) throw new Error('CPU sample references an unknown call frame');
      if (!labels.has(id)) labels.set(id, labelOf(node.callFrame));
      const label = labels.get(id);
      const key = JSON.stringify(label);
      if (seen.has(key)) continue;
      seen.add(key);
      const site = task.sites.get(key) ?? { ...label, self: 0, total: 0 };
      site.total++;
      if (id === samples[i]) site.self++;
      task.sites.set(key, site);
    }
  }
  return windows.map(({ ticks, sites }) => ({
    samples: ticks,
    sites: [...sites.values()].sort((a, b) => b.self - a.self || b.total - a.total),
  }));
}

export async function startTaskProfile(page) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Performance.enable');
    await session.send('Profiler.enable');
    await session.send('Profiler.setSamplingInterval', { interval: CPU_INTERVAL_US });
    await session.send('Profiler.start');
  } catch (error) {
    await session.detach();
    throw error;
  }
  return async (tasks) => {
    let profile, metrics;
    try {
      ({ profile } = await session.send('Profiler.stop'));
      if (!tasks) return;
      ({ metrics } = await session.send('Performance.getMetrics'));
    } finally {
      await session.detach();
    }
    const start = metrics.find((m) => m.name === 'NavigationStart')?.value * 1e6;
    const urls = profile.nodes.map((node) => node.callFrame.url);
    const labelOf = await profileLabels(urls, page.url());
    const cpu = samplesDuringTasks(profile, start, tasks, labelOf);
    const cpuWindow = {
      startTime: (profile.startTime - start) / 1000,
      endTime: (profile.endTime - start) / 1000,
    };
    return { longTasks: tasks.map((task, i) => ({ ...task, cpu: cpu[i] })), cpuWindow };
  };
}
