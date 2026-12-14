import { batchTimes } from './batchTimes.mjs';
import { CPU_INTERVAL_US, startTaskProfile } from './taskProfile.mjs';

/** Use the renderer's frame boundaries. The browser can still be drawing while GPU queries drain. */
export async function profileFrameCpu(page, record) {
  const finish = await startTaskProfile(page);
  let recording;
  try {
    recording = await record();
    const times = recording.cpuFrames;
    if (
      !Array.isArray(times?.startMs) ||
      !Array.isArray(times?.durationMs) ||
      times.startMs.length !== recording.frames ||
      times.durationMs.length !== recording.frames
    )
      throw new Error('Expected CPU times for every recorded frame');
  } catch (error) {
    await finish().catch(() => {});
    throw error;
  }
  const { cpuFrames, ...report } = recording;
  const ranges = cpuFrames.startMs.map((startTime, i) => ({ startTime, duration: cpuFrames.durationMs[i] }));
  const { cpuWindow, longTasks } = await finish(ranges);
  const cpuProfile = { intervalUs: CPU_INTERVAL_US, window: cpuWindow, frames: longTasks };
  return { ...report, cpuProfile };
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
