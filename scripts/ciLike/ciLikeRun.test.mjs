import { describe, expect, it } from 'vitest';
import { ciLikeRun } from './ciLikeRun.mjs';

describe('ciLikeRun', () => {
  it('pins the gate to the first core', () => {
    const run = ciLikeRun(['pnpm', 'test:visual', '--scene', 'box'], {});
    expect([run.command, ...run.args]).toEqual([
      'taskset',
      '-c',
      '0',
      'pnpm',
      'test:visual',
      '--scene',
      'box',
    ]);
  });

  it("drops the container's fast SwiftShader, which CI does not have", () => {
    const env = {
      CHROMIUM_WEBGL_RENDERER: 'swiftshader-llvm-fast',
      CHROMIUM_WEBGL_RENDERER_FIRST: 'none',
      HOME: '/root',
    };
    expect(ciLikeRun(['pnpm', 'test:e2e:web'], env).env).toEqual({ HOME: '/root' });
  });

  it('refuses an empty command', () => {
    expect(() => ciLikeRun([], {})).toThrow('expected a gate command, such as `pnpm test:visual`, got none');
  });
});
