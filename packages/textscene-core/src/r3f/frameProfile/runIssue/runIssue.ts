import type { DrawStats, FrameRecording, FrameTimings, GpuSpread, StepStats } from '../frameStats.js';
import type { RecordedDevice } from '../recordedDevice.js';

const NEW_ISSUE_URL = 'https://github.com/Vortiago/textscene-inspector/issues/new';

/** GitHub answers a longer new-issue URL with an error page, so a run's draws shrink to fit. */
export const MAX_ISSUE_URL_LENGTH = 8000;

/** A time whose GPU result has not arrived, as the Performance panel shows it. */
const PENDING = '–';

/** A new-issue link of the project's repository, filled in with `recordings` as tables. */
export function runIssueUrl(recordings: readonly FrameRecording[]): string {
  const title = runTitle(recordings[0]!);
  const draws = recordings.map((recording) => recording.draws?.length ?? 0);
  let url = issueUrl(title, runBody(recordings, draws));
  while (url.length > MAX_ISSUE_URL_LENGTH && draws.some((count) => count > 0)) {
    const longest = draws.indexOf(Math.max(...draws));
    draws[longest] = Math.floor(draws[longest]! * 0.8);
    url = issueUrl(title, runBody(recordings, draws));
  }
  return url;
}

function issueUrl(title: string, body: string): string {
  return `${NEW_ISSUE_URL}?${new URLSearchParams({ title, body })}`;
}

function runTitle({ device, fps }: FrameRecording): string {
  return `Performance run: ${device.gpu ?? 'unnamed GPU'}, ${fps.toFixed(1)} FPS`;
}

/** Each recording's section, with the first `drawsShown[i]` draws of recording `i`. */
function runBody(recordings: readonly FrameRecording[], drawsShown: readonly number[]): string {
  return recordings
    .map((recording, index) => viewSection(recording, index + 1, drawsShown[index]!))
    .join('\n');
}

function viewSection(recording: FrameRecording, view: number, drawsShown: number): string {
  const { device, timings } = recording;
  const { width, height, pixelRatio } = device.canvas;
  const lines = [
    `## View ${view}: ${recording.fps.toFixed(1)} FPS`,
    '',
    `- Page: ${device.url}`,
    `- GPU: ${device.gpu ?? 'unnamed'}, ${width}×${height} at pixel ratio ${pixelRatio}`,
    `- ${ms(recording.frameMs)} ms a frame over ${recording.frames} frames, CPU ${ms(recording.cpuMs)} ms`,
    `- ${gpuTotalText(timings, recording.gpuSpread)}`,
    `- ${storedDepthText(device)}`,
    `- ${count(recording.drawCallsPerFrame)} draws, ${count(timings.uploadsPerFrame)} texture uploads a frame`,
    '',
    ...stepTable(timings.steps),
  ];
  if (recording.draws) {
    lines.push('', `A second recording of ${recording.frames} frames timed each draw.`, '');
    lines.push(...drawTable(recording.draws, drawsShown));
  }
  return `${lines.join('\n')}\n`;
}

function stepTable(steps: readonly StepStats[]): string[] {
  return [
    '| Step | CPU ms | GPU ms | Draws | Runs |',
    '|---|--:|--:|--:|--:|',
    ...steps.map(
      (step) =>
        `| ${step.step} | ${ms(step.cpuMs)} | ${gpuMs(step.gpuMs)} | ${count(step.drawCallsPerFrame)} | ${count(step.runsPerFrame)} |`
    ),
  ];
}

/** The first `shown` of `draws`, slowest first, and a count of the rest. */
function drawTable(draws: readonly DrawStats[], shown: number): string[] {
  const rows = draws.slice(0, shown).map((draw) => {
    const spread = draw.gpuSpread;
    const median = spread ? ms(spread.medianMs) : PENDING;
    const high = spread ? ms(spread.highMs) : PENDING;
    return `| ${draw.step} | ${draw.object} | ${draw.material} | ${gpuMs(draw.gpuMs)} | ${median} | ${high} | ${count(draw.callsPerFrame)} |`;
  });
  const leftOut = draws.length - rows.length;
  return [
    '| Draw step | Object | Material | GPU ms | Median | 90th | Calls |',
    '|---|---|---|--:|--:|--:|--:|',
    ...rows,
    ...(leftOut > 0 ? ['', `${leftOut} faster draws left out.`] : []),
  ];
}

function gpuTotalText({ hasGpuTimer, gpuMs: total }: FrameTimings, spread: GpuSpread | null): string {
  if (!hasGpuTimer) return 'GPU n/a: this browser offers no GPU timer';
  return `GPU ${gpuMs(total)} ms${spreadText(spread)}`;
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
  return ` (median ${ms(spread.medianMs)}, 10th ${ms(spread.lowMs)}, 90th ${ms(spread.highMs)})`;
}

function ms(value: number): string {
  return value.toFixed(2);
}

function gpuMs(value: number | null): string {
  return value === null ? PENDING : ms(value);
}

/** A per-frame count, with one decimal only where the frames differ. */
function count(perFrame: number): string {
  return String(Number(perFrame.toFixed(1)));
}
