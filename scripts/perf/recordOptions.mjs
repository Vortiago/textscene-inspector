import { parseArgs } from 'node:util';
import { pixelSize } from '../visual/preview/pixelSize.mjs';
import { cameraGesture } from './cameraGestures.mjs';
import { jobFlags, jobWidth, recordingMode } from './jobRecording.mjs';
import { renderThreadFlag, renderThreadOption, renderThreadParams } from './renderThread.mjs';

// Two seconds at 60 Hz, the same target as the Performance panel.
const DEFAULT_FRAMES = 120;
// A tick at the edge of a 30-frame window can change the estimate by about 3 percent.
const MIN_FRAMES = 30;

export function recordOptions(argv) {
  const [fixture, ...args] = argv;
  if (!fixture || fixture.startsWith('--')) throw new Error('expected a fixture of fixtures.ts first');
  if (!args.length) return { fixture };
  const { values } = parseArgs({
    args,
    options: {
      ...jobFlags,
      ...renderThreadFlag,
      allocations: { type: 'boolean' },
      uploads: { type: 'boolean' },
      cpu: { type: 'boolean' },
      'cpu-frames': { type: 'boolean' },
      frames: { type: 'string' },
      from: { type: 'string' },
      viewport: { type: 'string' },
      'pixel-ratio': { type: 'string' },
      angle: { type: 'string' },
      draws: { type: 'boolean' },
      gesture: { type: 'string' },
      'play-shaders': { type: 'boolean' },
      'in-game': { type: 'boolean' },
      out: { type: 'string' },
    },
  });
  if (values.out === '') throw new Error('--out needs a report path');
  const mode = recordingMode(values);
  const width = jobWidth(values);
  if (values.jobs && !values.uploads) throw new Error('--jobs requires --uploads');
  const profile = values.frames !== undefined && !values.allocations && !values.uploads;
  if (values.cpu && !values.uploads && !profile) throw new Error('--cpu needs --uploads or --frames');
  if (values.gesture !== undefined) {
    if (values['in-game']) throw new Error('--gesture needs the editor camera, unavailable with --in-game');
    if ((!values.allocations && !profile) || values.uploads)
      throw new Error('--gesture needs --allocations or --frames');
    cameraGesture(values.gesture);
  }
  const replay = replayOptions(values, fixture);
  if (!profile && Object.keys(replay).length)
    throw new Error(
      '--from, --viewport, --pixel-ratio, --angle, --cpu-frames and --draws need a --frames profile'
    );
  if (values['in-game'] && (!profile || values['play-shaders']))
    throw new Error('--in-game needs a --frames profile and already plays shaders');
  if (values['play-shaders'] && !values.allocations && !profile)
    throw new Error('--play-shaders needs --allocations or --frames');
  const renderThread = renderThreadOption(values['render-thread']);
  if (renderThread && !values.allocations && !values.uploads && !profile)
    throw new Error('--render-thread needs --allocations, --uploads or --frames');
  const drawnOn = renderThreadParams(renderThread);
  if (values.uploads) {
    if (values.allocations || values.frames !== undefined)
      throw new Error('--uploads records the load separately from --allocations and --frames');
    return {
      fixture,
      uploads: true,
      cpu: values.cpu,
      ...drawnOn,
      out: values.out,
      ...(values.jobs && { mode, width }),
    };
  }
  if (!values.allocations && !profile) throw new Error('expected --allocations, --frames or --uploads');
  const frames = Number(values.frames ?? DEFAULT_FRAMES);
  if (!Number.isSafeInteger(frames) || frames < MIN_FRAMES)
    throw new Error(`--frames needs an integer of at least ${MIN_FRAMES}`);
  return {
    fixture,
    ...(profile ? { profile: true, inGame: Boolean(values['in-game']) } : { allocations: true }),
    frames,
    ...replay,
    // DevTools samples the page's thread. The worker still records CPU durations with --cpu-frames.
    ...(values.cpu && { cpu: true, renderThread: 'page' }),
    gesture: values.gesture,
    ...(values['play-shaders'] && { playShaders: true }),
    ...drawnOn,
    out: values.out,
  };
}

function replayOptions(
  { viewport, 'pixel-ratio': ratio, angle, draws, from, 'cpu-frames': cpuFrames },
  fixture
) {
  const options = {};
  if (from !== undefined) {
    if (!from.trim() || from === fixture) throw new Error('--from needs a different opening fixture');
    options.from = from;
  }
  if (viewport !== undefined) options.viewport = pixelSize('--viewport', viewport);
  if (ratio !== undefined) {
    const scale = Number(ratio);
    if (!Number.isFinite(scale) || scale <= 0) throw new Error('--pixel-ratio needs a positive number');
    options.deviceScaleFactor = scale;
  }
  if (angle !== undefined) {
    if (angle !== 'vulkan' && angle !== 'gl-egl') throw new Error('--angle needs vulkan or gl-egl');
    options.angle = angle;
  }
  if (draws) options.draws = true;
  if (cpuFrames) options.cpuFrames = true;
  return options;
}
