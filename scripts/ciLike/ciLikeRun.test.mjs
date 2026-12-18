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
    const run = ciLikeRun(['pnpm', 'test:e2e:web'], env);
    expect(run.env).toMatchObject({ HOME: '/root' });
    expect(run.env).not.toHaveProperty('CHROMIUM_WEBGL_RENDERER');
    expect(run.env).not.toHaveProperty('CHROMIUM_WEBGL_RENDERER_FIRST');
  });

  it("turns off the container Chromium wrapper's edits to the launch", () => {
    expect(ciLikeRun(['pnpm', 'test:visual'], {}).env).toEqual({
      CHROMIUM_KEEP_GL_SWITCHES: '1',
      CHROMIUM_LAZY_SOURCE_POSITIONS: '1',
      CHROMIUM_LATE_FRAME_SINK: '1',
      CHROMIUM_NO_DEV_SHM: '1',
      CHROMIUM_HEADLESS_SHELL: 'playwright',
    });
  });

  it('refuses an empty command', () => {
    expect(() => ciLikeRun([], {})).toThrow('expected a gate command, such as `pnpm test:visual`, got none');
  });
});
