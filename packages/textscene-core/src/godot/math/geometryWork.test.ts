import { describe, expect, it } from 'vitest';
import { GeometryWork, spendGeometryWork } from './geometryWork.js';

const spending = (steps: number) => () => {
  spendGeometryWork(steps);
  return 'done';
};

const LIMITS = { oneRun: 10, allRuns: 20 };

/** What each run gives, where the runs spend these steps from one budget. */
const resultsOf = (...steps: number[]) => {
  const work = new GeometryWork(LIMITS);
  return steps.map((count) => work.tryRun(spending(count)));
};

describe('GeometryWork', () => {
  it.each([
    ['all the steps of one run', 10, 'done'],
    ['a step more', 11, null],
  ])('decides a run that takes %s', (_name, steps, result) => {
    expect(resultsOf(steps)).toEqual([result]);
  });

  it('refuses a run that takes more steps than the runs before it left', () => {
    expect(resultsOf(8, 8, 5)).toEqual(['done', 'done', null]);
  });

  it('counts a refused run as one that takes the steps of one run', () => {
    expect(resultsOf(1000, 10)).toEqual([null, 'done']);
  });

  it('lets the next runs share a reserve once the steps of all runs are spent', () => {
    const work = new GeometryWork(LIMITS);
    const results = (...steps: number[]) => steps.map((count) => work.tryRun(spending(count)));
    expect(results(10, 10, 1)).toEqual(['done', 'done', null]);
    work.reserve(5);
    expect(results(3, 2, 1)).toEqual(['done', 'done', null]);
  });

  it('ends the last reserve with a new one', () => {
    const work = new GeometryWork({ oneRun: 10, allRuns: 0 });
    work.reserve(8);
    work.reserve(2);
    expect(work.tryRun(spending(3))).toBeNull();
  });

  it('keeps the limit of one run within a larger reserve', () => {
    const work = new GeometryWork({ oneRun: 10, allRuns: 0 });
    work.reserve(100);
    expect(work.tryRun(spending(11))).toBeNull();
  });

  it('passes on an error of the run itself', () => {
    const fail = () => {
      throw new Error('expected a point');
    };
    expect(() => new GeometryWork(LIMITS).tryRun(fail)).toThrow('expected a point');
  });
});

describe('spendGeometryWork', () => {
  it('counts nothing outside a run', () => {
    expect(spending(1e12)).not.toThrow();
  });

  it('counts nothing once a run has ended', () => {
    new GeometryWork(LIMITS).tryRun(spending(1));
    expect(spending(1e12)).not.toThrow();
  });

  it('counts nothing once a run is refused', () => {
    new GeometryWork(LIMITS).tryRun(spending(11));
    expect(spending(1e12)).not.toThrow();
  });
});
