import { parseArgs } from 'node:util';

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
      allocations: { type: 'boolean' },
      frames: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (!values.allocations) throw new Error('expected --allocations with --frames or --out');
  const frames = Number(values.frames ?? DEFAULT_FRAMES);
  if (!Number.isSafeInteger(frames) || frames < MIN_FRAMES)
    throw new Error(`--frames needs an integer of at least ${MIN_FRAMES}`);
  if (values.out === '') throw new Error('--out needs a report path');
  return { fixture, allocations: true, frames, out: values.out };
}
