import { describe, expect, it } from 'vitest';
import { randomOptions } from './options.mjs';

describe('randomOptions', () => {
  it('keeps the default counts and reduction', () => {
    expect(randomOptions([])).toMatchObject({ count: 1000, functions: 250, skipReduction: false });
  });

  it('allows seed zero and no extra programs', () => {
    expect(
      randomOptions(['--seed=0', '--count=0', '--functions=0', '--report=r.json', '--no-reduce'])
    ).toEqual({ seed: 0, count: 0, functions: 0, report: 'r.json', skipReduction: true });
  });

  it.each(['seed=abc', 'count=', 'functions=1.5', 'count=-3', 'seed=Infinity', 'count=1e30'])(
    'rejects an invalid --%s before starting the engines',
    (option) => {
      const [key, text] = option.split('=');
      expect(() => randomOptions([`--${option}`])).toThrow(`--${key}, got ${JSON.stringify(text)}`);
    }
  );

  it('requires a path when a report was requested', () => {
    expect(() => randomOptions(['--report='])).toThrow(
      'expected a file path after --report, got an empty string'
    );
  });
});
