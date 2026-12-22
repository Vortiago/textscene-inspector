import { beforeEach, describe, expect, it } from 'vitest';
import * as paint from './paint.mjs';
import fallback, {
  Constructed,
  StaticOnly,
  Subclassed,
  Thrown,
  asBody,
  asCallback,
  calledTwice,
  callsAnother,
  constant,
  direct,
  fromSpreadTable,
  fromTable,
  inBeforeEach,
  inConcurrentCases,
  inFailedCase,
  inLoopValue,
  inSkippedCase,
  inTableRow,
  nestedComponent,
  neverCalled,
  throughCall,
  throughHelper,
  throwing,
  wrapped,
} from './paint.mjs';

const ROWS = [1, 2, 3];

it('calls directly', () => expect(direct()).toBe(1));

it.each([
  [inTableRow, 1],
  [inTableRow, 1],
  [inTableRow, 1],
])('calls a table row', (fn, value) => expect(fn()).toBe(value));

for (const { fn } of [{ fn: inLoopValue }, { fn: inLoopValue }]) it('calls a loop value', () => fn());

it.each(ROWS)('runs a row %s', () => fromTable());
it.each([...ROWS, 4])('runs a spread row %s', () => fromSpreadTable());

const helper = () => throughHelper();
it('calls through a helper', () => helper());
it('calls through a helper again', () => helper());

describe('with a value each case makes afresh', () => {
  let value;
  beforeEach(() => {
    value = inBeforeEach();
  });
  it('reads it', () => expect(value).toBe(1));
  it('reads it again', () => expect(value).toBe(1));
});

it('hands over a callback', () => [1].map(asCallback));
it('is a case body', asBody);
it('reads a namespace', () => paint.throughNamespace());
it('imports in the case', async () => {
  const { throughDynamicImport } = await import('./paint.mjs');
  throughDynamicImport();
});
it.fails('fails after the call', () => expect(inFailedCase()).toBe(2));
it.concurrent('waits', () => inConcurrentCases());
it.concurrent('waits too', () => inConcurrentCases());
it('calls twice', () => calledTwice() + calledTwice());
it('calls through call', () => throughCall.call(undefined));
it.skip('is skipped', () => inSkippedCase());
it('names an export and calls none', () => expect(neverCalled).toBeTypeOf('function'));
it('calls an export that calls another', () => callsAnother());
it('constructs', () => expect(new Constructed()).toBeInstanceOf(Constructed));
it('constructs a subclass', () => {
  class Fake extends Subclassed {}
  expect(new Fake()).toBeInstanceOf(Fake);
});
it('calls a static method that reads a private field', () => expect(StaticOnly.make()).toBe(2));
it('checks the class of an error', () => expect(() => throwing()).toThrow(Thrown));
it('calls a wrapped function', () => wrapped.type());
it('renders a component inside a component object', () => nestedComponent.type.render());
it('reads a constant', () => expect(constant).toBe(3));
it('calls the default export', () => fallback());
