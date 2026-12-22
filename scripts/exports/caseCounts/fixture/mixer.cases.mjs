import { afterAll, expect, it, vi } from 'vitest';
import uncounted, { afterDefault, afterPaintMock, callsPaint } from './mixer.mjs';
import { direct } from './paint.mjs';

vi.mock('./paint.mjs', () => ({ direct: vi.fn(() => 'mocked') }));

afterAll(() => {
  throw new Error('this teardown fails after the cases ran');
});

it('mocks another counted module for the module under test', () => {
  expect(direct()).toBe('mocked');
  expect(callsPaint()).toBe('mocked');
  afterPaintMock();
});

it('calls a default export that the check does not count', () => {
  uncounted();
  afterDefault();
});
