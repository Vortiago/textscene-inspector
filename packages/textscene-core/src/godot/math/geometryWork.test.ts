import { describe, expect, it } from 'vitest';
import { GeometryWork, spendGeometryWork } from './geometryWork.js';

const spending = (steps: number) => () => {
  spendGeometryWork(steps);
  return 'done';
};

describe('GeometryWork', () => {
  it.each([
    ['all the steps of the run', 10, 'done'],
    ['a step more', 11, null],
  ])('gives the result of a run that takes %s', (_name, steps, result) => {
    expect(new GeometryWork(100).tryRun(10, spending(steps))).toBe(result);
  });

  it('refuses a run that takes more steps than the runs before it left', () => {
    const work = new GeometryWork(15);
    expect([8, 8, 7].map((steps) => work.tryRun(10, spending(steps)))).toEqual(['done', null, null]);
  });

  it('takes no more than the limit of the run from the rest for a refused run', () => {
    const work = new GeometryWork(20);
    work.tryRun(10, spending(1000));
    expect(work.tryRun(10, spending(10))).toBe('done');
  });

  it('passes on an error of the run itself', () => {
    const fail = () => {
      throw new Error('expected a point');
    };
    expect(() => new GeometryWork(10).tryRun(10, fail)).toThrow('expected a point');
  });
});

describe('spendGeometryWork', () => {
  it('counts nothing outside a run', () => {
    expect(spending(1e12)).not.toThrow();
  });

  it('counts nothing once a run has ended', () => {
    new GeometryWork(1).tryRun(1, spending(1));
    expect(spending(1e12)).not.toThrow();
  });

  it('counts nothing once a run is refused', () => {
    new GeometryWork(1).tryRun(1, spending(2));
    expect(spending(1e12)).not.toThrow();
  });
});
