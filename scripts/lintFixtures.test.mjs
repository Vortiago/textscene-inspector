import { expect, it, vi } from 'vitest';
import { sourceServer } from './sourceServer.mjs';

vi.mock('./sourceServer.mjs', () => ({ sourceServer: vi.fn() }));

it('preserves an unexpected source loader error and its stack while closing the server', async () => {
  const error = new TypeError('unexpected loader failure');
  const close = vi.fn();
  sourceServer.mockResolvedValue({ ssrLoadModule: vi.fn().mockRejectedValue(error), close });
  await expect(import('./lintFixtures.mjs')).rejects.toBe(error);
  expect(close).toHaveBeenCalledOnce();
});
