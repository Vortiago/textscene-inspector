import type { DrawStats, FrameRecording, GpuSpread, RecordingStall, StepStats } from '../frameStats.js';
import type { RecordedDevice } from '../recordedDevice.js';
import {
  formatBytes,
  formatCount,
  formatPositionalShadows,
  formatShadowPasses,
  formatShadowDraws,
  formatSceneWork,
  formatGpuShare,
  formatPendingMs,
  formatMs,
  PENDING,
} from '../formatTimes.js';
import type { FunctionProfile } from '../functionTimes/sampleFunctions.js';
import type { Run } from './recordRun.js';
import { maxOf } from '../../../godot/math/extremes.js';

const NEW_ISSUE_URL = 'https://github.com/Vortiago/textscene-inspector/issues/new';

/** GitHub answers a longer new-issue URL with an error page, so a run's draws and functions shrink to fit. */
const MAX_ISSUE_URL_LENGTH = 8000;

/** The most functions an issue lists, by own time: the ones left out take the least. */
const FUNCTIONS_SHOWN = 20;

/** A new-issue link of the project's repository, filled in with `run` as tables. */
export function runIssueUrl({ views, functions }: Run): string {
  const title = runTitle(views);
  const urlShowing = (drawsShown: number, functionsShown: number) =>
    issueUrl(title, `${viewsSection(views, drawsShown)}\n${functionsSection(functions, functionsShown)}`);
  // The functions fill the room the views leave without draws, and the draws fill the rest.
  const functionsShown = mostThatFit((shown) => urlShowing(0, shown), FUNCTIONS_SHOWN);
  const mostDraws = maxOf(views.map((view) => view.draws?.length ?? 0));
  const drawsShown = mostThatFit((shown) => urlShowing(shown, functionsShown), mostDraws);
  const url = urlShowing(drawsShown, functionsShown);
  if (url.length > MAX_ISSUE_URL_LENGTH) {
    throw new Error(
      `expected an issue link of at most ${MAX_ISSUE_URL_LENGTH} characters, got ${url.length}`
    );
  }
  return url;
}

/** The most rows a table shows while the URL fits, by a binary search from 0 to `most`. */
function mostThatFit(urlShowing: (shown: number) => string, most: number): number {
  let fits = 0;
  let tooMany = most + 1;
  while (tooMany - fits > 1) {
    const middle = Math.floor((fits + tooMany) / 2);
    if (urlShowing(middle).length <= MAX_ISSUE_URL_LENGTH) fits = middle;
    else tooMany = middle;
  }
  return fits;
}

function issueUrl(title: string, body: string): string {
  return `${NEW_ISSUE_URL}?${new URLSearchParams({ title, body })}`;
}

function runTitle(views: readonly FrameRecording[]): string {
  const { device, fps } = views[0]!;
  const partial = views.some((view) => view.stall || view.drawCoverage?.stall) ? ', partial' : '';
  return `Performance run: ${device.gpu ?? 'unnamed GPU'}, ${fps.toFixed(1)} FPS${partial}`;
}

/** Each recording's section, with at most `drawsShown` of its draws. */
function viewsSection(recordings: readonly FrameRecording[], drawsShown: number): string {
  return recordings.map((recording, index) => viewSection(recording, index + 1, drawsShown)).join('\n');
}

/** On dungeon.tscn Chrome put 64 % of script samples in `needsUpdate`, a 0.2 ms DevTools profile 0.4 %. */
const SAMPLER_LIMIT =
  'A sample can land in another function than the one that spent the time: check a top row against the step table.';

/** The function times, with at most `shown` functions. */
function functionsSection(profile: FunctionProfile, shown: number): string {
  if ('unavailableReason' in profile)
    return `## Functions\n\nNo function times: ${profile.unavailableReason}.\n`;
  const { intervalMs, samples, idleSamples, functions } = profile;
  const idlePercent = samples > 0 ? Math.round((100 * idleSamples) / samples) : 0;
  const rows = functions
    .slice(0, shown)
    .map(
      (time) =>
        `| ${formatMs(time.selfMs)} | ${formatMs(time.totalMs)} | ${tableCell(time.name)} | ${tableCell(time.source)} |`
    );
  return [
    '## Functions',
    '',
    `${samples} samples, one every ${intervalMs} ms, ${idlePercent} % of them outside any script.`,
    `CPU ms per frame over the frames above, the ${rows.length} longest by own time.`,
    SAMPLER_LIMIT,
    '',
    '| Own ms | Total ms | Function | Source |',
    '|--:|--:|---|---|',
    ...rows,
    '',
  ].join('\n');
}

function viewSection(recording: FrameRecording, view: number, drawsShown: number): string {
  const { device, timings } = recording;
  const sceneWork = formatSceneWork(timings);
  const shadows = formatPositionalShadows(timings);
  const casters = formatShadowDraws(timings);
  const atlases = formatShadowPasses(timings);
  const { width, height, pixelRatio } = device.canvas;
  const lines = [
    `## View ${view}: ${recording.fps.toFixed(1)} FPS`,
    '',
    `- Page: ${device.url}`,
    ...qualityLines(device),
    `- GPU: ${device.gpu ?? 'unnamed'}, ${width}×${height} at pixel ratio ${pixelRatio}`,
    `- ${formatMs(recording.frameMs)} ms a frame over ${recording.frames} frames, CPU ${formatMs(recording.cpuMs)} ms`,
    ...(recording.stall ? [`- Partial: ${stallText(recording.stall)}`] : []),
    `- ${gpuTotalText(timings, recording.gpuSpread)}`,
    `- ${storedDepthText(device)}`,
    `- ${formatCount(recording.drawCallsPerFrame)} draws, ${formatCount(timings.uploadsPerFrame)} texture uploads a frame (${formatCount(timings.uploadedTexelsPerFrame)} texels)`,
    `- ${formatCount(timings.uniformBufferUploadsPerFrame)} uniform buffer uploads a frame (${formatBytes(timings.uniformBufferBytesPerFrame)})`,
    `- ${formatCount(timings.particleStepsPerFrame)} GPU particle steps, ${formatCount(timings.particleReadbacksPerFrame)} pose readbacks a frame`,
    ...(sceneWork ? ['- ' + sceneWork + ' a frame'] : []),
    ...(shadows ? ['- ' + shadows + ' a frame'] : []),
    ...(casters ? ['- ' + casters + ' a frame'] : []),
    ...(atlases ? ['- ' + atlases + ' a frame'] : []),
    `- ${recording.programs} programs`,
    '',
    ...stepTable(timings.steps),
  ];
  if (recording.draws) lines.push('', ...drawsPart(recording, recording.draws, drawsShown));
  else if (recording.noDrawsReason) lines.push('', `No draw times: ${recording.noDrawsReason}.`);
  return `${lines.join('\n')}\n`;
}

function stallText({ recordedFrames, expectedFrames, reason }: RecordingStall): string {
  return `${recordedFrames} of ${expectedFrames} frames, as the recording ended early: ${reason}`;
}

function stepTable(steps: readonly StepStats[]): string[] {
  return [
    '| Step | CPU ms | GPU ms | Draws | Runs | Triangles | Lines | Points |',
    '|---|--:|--:|--:|--:|--:|--:|--:|',
    ...steps.map(
      (step) =>
        `| ${step.step} | ${formatMs(step.cpuMs)} | ${formatPendingMs(step.gpuMs)} | ${formatCount(step.drawCallsPerFrame)} | ${formatCount(step.runsPerFrame)} | ${formatCount(step.trianglesPerFrame)} | ${formatCount(step.linesPerFrame)} | ${formatCount(step.pointsPerFrame)} |`
    ),
  ];
}

function drawsPart(recording: FrameRecording, draws: readonly DrawStats[], shown: number): string[] {
  const stall = recording.drawCoverage?.stall;
  const frames = `A second recording of ${stall?.recordedFrames ?? recording.frames} frames`;
  const stallLine = stall ? [`The draw recording is partial: ${stallText(stall)}.`] : [];
  if (!(recording.drawCoverage ?? recording.timings).hasGpuTimer) {
    return [
      `${frames} counted draws, clears and blits, as this browser offers no GPU timer.`,
      ...stallLine,
      '',
      ...callTable(draws, shown),
    ];
  }
  const coverage = recording.drawCoverage ? ` (${gpuCounts(recording.drawCoverage)})` : '';
  return [
    `${frames} timed each draw, clear and blit${coverage}.`,
    ...stallLine,
    '',
    ...drawTable(draws, shown),
  ];
}

/** The first `shown` of `draws`, slowest first, and a count of the rest. */
function drawTable(draws: readonly DrawStats[], shown: number): string[] {
  const rows = draws.slice(0, shown).map((draw) => {
    const [median, high] = draw.gpuSpread
      ? [formatMs(draw.gpuSpread.medianMs), formatMs(draw.gpuSpread.highMs)]
      : [PENDING, PENDING];
    return `| ${draw.step} | ${tableCell(draw.object)} | ${tableCell(draw.material)} | ${formatPendingMs(draw.gpuMs)} | ${median} | ${high} | ${formatCount(draw.callsPerFrame)} |`;
  });
  return [
    '| Step | Object or call | Material or buffers | GPU ms | Median | 90th | Calls |',
    '|---|---|---|--:|--:|--:|--:|',
    ...rows,
    ...leftOutLine(draws.length - rows.length),
  ];
}

/** The first `shown` of `draws` by calls, most first, and a count of the rest. */
function callTable(draws: readonly DrawStats[], shown: number): string[] {
  const rows = [...draws]
    .sort((a, b) => b.callsPerFrame - a.callsPerFrame)
    .slice(0, shown)
    .map(
      (draw) =>
        `| ${draw.step} | ${tableCell(draw.object)} | ${tableCell(draw.material)} | ${formatCount(draw.callsPerFrame)} |`
    );
  return [
    '| Step | Object or call | Material or buffers | Calls |',
    '|---|---|---|--:|',
    ...rows,
    ...leftOutLine(draws.length - rows.length),
  ];
}

function leftOutLine(leftOut: number): string[] {
  return leftOut > 0 ? ['', `${leftOut} more rows left out.`] : [];
}

/** A name or path as one Markdown table cell: a `|` or a line break in it would end the row. */
function tableCell(name: string): string {
  return name.split('|').join('\\|').split(/\r?\n/).join(' ');
}

function gpuTotalText(timings: FrameRecording['timings'], spread: GpuSpread | null): string {
  const { hasGpuTimer, gpuMs, gpuBusyShare } = timings;
  if (!hasGpuTimer) return 'GPU n/a: this browser offers no GPU timer';
  const share = gpuBusyShare === null ? '' : `, ${formatGpuShare(gpuBusyShare)} of frame interval`;
  return `GPU ${formatPendingMs(gpuMs)} ms${spreadText(spread)}${share}, ${gpuCounts(timings)}`;
}

function gpuCounts({
  gpuSamples,
  gpuPending,
  gpuDropped,
}: NonNullable<FrameRecording['drawCoverage']>): string {
  const samples = gpuSamples === 1 ? '1 GPU sample' : `${gpuSamples} GPU samples`;
  return `${samples}, ${gpuPending} pending, ${gpuDropped} dropped`;
}

function storedDepthText({ storedDepthRead, features }: RecordedDevice): string {
  const { probeByte, floatLinear, floatRender, norm16 } = features;
  return (
    `Stored depth read: ${storedDepthRead}, probe byte ${probeByte ?? 'not measured'}, ` +
    `float linear ${yesNo(floatLinear)}, float render ${yesNo(floatRender)}, norm16 ${yesNo(norm16)}`
  );
}

function yesNo(isPresent: boolean): string {
  return isPresent ? 'yes' : 'no';
}

function spreadText(spread: GpuSpread | null): string {
  if (!spread) return '';
  return ` (median ${formatMs(spread.medianMs)}, 10th ${formatMs(spread.lowMs)}, 90th ${formatMs(spread.highMs)})`;
}

function qualityLines({ quality }: RecordedDevice): string[] {
  if (!quality) return [];
  const off = Object.entries(quality)
    .filter(([, value]) => value === false)
    .map(([key]) => key);
  return [`- Preview quality: ${quality.renderScale * 100}% scale, disabled: ${off.join(', ') || 'none'}`];
}
