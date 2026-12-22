import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countedExport, endCase, startCase } from './countedExport.mjs';

const ID = 'paint.ts#mix';

/** The recorder keeps a call outside a case for the file, so each test here records inside one. */
let meta;

beforeEach(() => {
  meta = {};
  startCase(meta);
});

afterEach(() => {
  endCase(meta);
});

describe('countedExport', () => {
  it('records a call once and keeps its result', () => {
    const mix = countedExport(ID, (a, b) => a + b);

    expect(mix(1, 2) + mix(3, 4)).toBe(10);
    expect(meta.calledExports).toEqual([ID]);
  });

  it('builds a subclass of the counted class', () => {
    const Mixer = countedExport(ID, class {});
    class Fake extends Mixer {}

    expect(Object.getPrototypeOf(new Fake())).toBe(Fake.prototype);
    expect(meta.calledExports).toEqual([ID]);
  });

  it('gives a frozen method as it is, which a proxy must', () => {
    const mix = () => 1;

    expect(countedExport(ID, Object.freeze({ mix })).mix).toBe(mix);
  });

  it('records a call of the function inside nested component objects', () => {
    const inner = { $$typeof: Symbol.for('react.forward_ref'), render: () => 1 };
    const Row = countedExport(ID, { $$typeof: Symbol.for('react.memo'), type: inner });

    Row.type.render();

    expect(meta.calledExports).toEqual([ID]);
  });

  it('gives a constant as it is', () => {
    expect(countedExport(ID, 3)).toBe(3);
  });
});

describe('startCase', () => {
  it('starts a case with no call', () => {
    expect(meta.calledExports).toEqual([]);
  });

  it('credits a call to each of two cases that run at once', () => {
    const second = {};
    startCase(second);
    countedExport(ID, () => 1)();
    endCase(second);

    expect([meta.calledExports, second.calledExports]).toEqual([[ID], [ID]]);
  });
});

describe('endCase', () => {
  it('ends the credit of a case', () => {
    const ended = {};
    startCase(ended);
    endCase(ended);
    countedExport(ID, () => 1)();

    expect(ended.calledExports).toEqual([]);
  });

  it('leaves a case that never started alone', () => {
    expect(endCase({})).toBe(false);
  });
});
