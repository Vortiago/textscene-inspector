import { batchTimes } from './batchTimes.mjs';
import { CPU_INTERVAL_US, startTaskProfile } from './taskProfile.mjs';

/** @canonical Check CPU start times and durations for each frame of a recorded view */
export function checkedCpuFrames({ frames, cpuFrames }) {
  const { startMs, durationMs } = cpuFrames ?? {};
  const validTimes = (values) =>
    Array.isArray(values) && values.length === frames && values.every((t) => Number.isFinite(t) && t >= 0);
  if (!validTimes(startMs) || !validTimes(durationMs))
    throw new Error('Expected CPU times for every recorded frame');
  for (let i = 1; i < frames; i++) {
    if (startMs[i] - startMs[i - 1] < durationMs[i - 1]) throw new Error('Overlapping CPU frames');
  }
  return cpuFrames;
}

/** Use the renderer's frame boundaries. The browser can still be drawing while GPU queries drain. */
export async function profileFrameCpu(page, record, keepTimes = false) {
  const finish = await startTaskProfile(page);
  let recording;
  try {
    recording = await record();
    checkedCpuFrames(recording);
  } catch (error) {
    await finish().catch(() => {});
    throw error;
  }
  const { cpuFrames, ...report } = recording;
  const ranges = cpuFrames.startMs.map((startTime, i) => ({ startTime, duration: cpuFrames.durationMs[i] }));
  const { cpuWindow, longTasks } = await finish(ranges);
  const cpuProfile = { intervalUs: CPU_INTERVAL_US, window: cpuWindow, frames: longTasks };
  return { ...report, ...(keepTimes && { cpuFrames }), cpuProfile };
}

/** Keep the call sites from every frame in the report. Print the busiest ones across the run. */
export function formatFrameCpu({ frames }) {
  const { medianMs, p90Ms } = batchTimes(frames.map((frame) => frame.duration));
  const sites = new Map();
  let ticks = 0;
  for (const { cpu } of frames) {
    ticks += cpu.samples;
    for (const site of cpu.sites) {
      const key = JSON.stringify([site.name, site.source]);
      const row = sites.get(key) ?? { name: site.name, source: site.source, self: 0, total: 0 };
      row.self += site.self;
      row.total += site.total;
      sites.set(key, row);
    }
  }
  const top = [...sites.values()].sort((a, b) => b.self - a.self || b.total - a.total).slice(0, 12);
  return [
    `CPU frame median ${medianMs.toFixed(2)} ms, p90 ${p90Ms.toFixed(2)} ms, ${ticks} samples`,
    '  Self / stack samples   Function and source',
    ...top.map((s) => `  ${s.self} / ${s.total}   ${s.name} (${s.source})`),
  ].join('\n');
}
