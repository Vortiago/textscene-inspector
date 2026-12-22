import { beforeAll, expect, it } from 'vitest';
import { calledBeforeCases } from './primer.mjs';

let value;
beforeAll(() => {
  value = calledBeforeCases();
});

it.each([1, 2, 3])('reads what the call returned, %s', () => expect(value).toBe(1));
