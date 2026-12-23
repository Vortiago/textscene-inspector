import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from './repoRoot.mjs';
import { sourceServer } from './sourceServer.mjs';

describe('sourceServer', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, 'production'])('leaves a NODE_ENV of %s to a build its caller starts', async (mode) => {
    vi.stubEnv('NODE_ENV', mode);
    const server = await sourceServer();
    try {
      expect(process.env.NODE_ENV).toBe(mode);
    } finally {
      await server.close();
    }
  });

  it('loads TypeScript under a supplied root', async () => {
    const server = await sourceServer(join(REPO_ROOT, 'packages', 'textscene-core'));
    try {
      const math = await server.ssrLoadModule('/src/godot/math/math.ts');
      expect(math.degToRad(180)).toBeCloseTo(Math.PI);
    } finally {
      await server.close();
    }
  });

  it('uses the repository root when no checkout is given', async () => {
    const server = await sourceServer();
    try {
      expect(resolve(server.config.root)).toBe(REPO_ROOT);
    } finally {
      await server.close();
    }
  });

  it('rejects a missing module in the selected checkout', async () => {
    const server = await sourceServer(join(REPO_ROOT, 'scripts'));
    try {
      await expect(server.ssrLoadModule('/missing-input.ts')).rejects.toThrow(/missing-input/);
    } finally {
      await server.close();
    }
  });
});
