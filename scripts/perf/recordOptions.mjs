import { parseArgs } from 'node:util';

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
  // The same window as a Performance panel recording.
  const frames = Number(values.frames ?? 120);
  if (!Number.isSafeInteger(frames) || frames < 1) throw new Error('--frames needs a positive integer');
  if (values.out === '') throw new Error('--out needs a report path');
  return { fixture, allocations: true, frames, out: values.out };
}
