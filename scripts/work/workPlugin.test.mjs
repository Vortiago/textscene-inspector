import { describe, expect, it } from 'vitest';
import { workPlugin } from './workPlugin.mjs';

describe('workPlugin', () => {
  it('carries a version, so a cached file is linted again when a work rule changes', () => {
    expect(workPlugin.meta).toEqual({ name: 'work', version: expect.stringMatching(/^[0-9a-f]{12}$/) });
  });
});
