import { parseArgs } from 'node:util';
import { cameraGesture } from './cameraGestures.mjs';
import { jobFlags, jobWidth, recordingMode } from './jobRecording.mjs';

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
      allocations: { type: 'boolean' },
      uploads: { type: 'boolean' },
      cpu: { type: 'boolean' },
      frames: { type: 'string' },
      gesture: { type: 'string' },
      'play-shaders': { type: 'boolean' },
      'in-game': { type: 'boolean' },
      'render-thread': { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (values.out === '') throw new Error('--out needs a report path');
  const mode = recordingMode(values);
  const width = jobWidth(values);
  if (values.jobs && !values.uploads) throw new Error('--jobs requires --uploads');
  if (values.cpu && !values.uploads) throw new Error('--cpu needs --uploads');
  if (values.gesture !== undefined) {
    if (!values.allocations || values.uploads) throw new Error('--gesture needs --allocations');
    cameraGesture(values.gesture);
  }
  const profile = values.frames !== undefined && !values.allocations && !values.uploads;
  if (values['in-game'] && (!profile || values['play-shaders']))
    throw new Error('--in-game needs a --frames profile and already plays shaders');
  if (values['play-shaders'] && !values.allocations && !profile)
    throw new Error('--play-shaders needs --allocations or --frames');
  if (values['render-thread'] !== undefined) {
    if (!values.allocations && !values.uploads && !profile)
      throw new Error('--render-thread needs --allocations, --uploads or --frames');
    if (values['render-thread'] !== 'page')
      throw new Error(`expected --render-thread page, got ${values['render-thread']}`);
  }
  const drawnOn = values['render-thread'] ? { renderThread: 'page' } : {};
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
    gesture: values.gesture,
    ...(values['play-shaders'] && { playShaders: true }),
    ...drawnOn,
    out: values.out,
  };
}
