import { describe, expect, it } from 'vitest';
import { ciLikeRun, firstAllowedCore } from './ciLikeRun.mjs';

describe('ciLikeRun', () => {
  it('pins the gate to the core it is given', () => {
    const run = ciLikeRun(['pnpm', 'test:visual', '--scene', 'box'], {}, '2');
    expect([run.command, ...run.args]).toEqual([
      'taskset',
      '-c',
      '2',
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
    const run = ciLikeRun(['pnpm', 'test:e2e:web'], env, '0');
    expect(run.env).toMatchObject({ HOME: '/root' });
    expect(run.env).not.toHaveProperty('CHROMIUM_WEBGL_RENDERER');
    expect(run.env).not.toHaveProperty('CHROMIUM_WEBGL_RENDERER_FIRST');
  });

  it("turns off the container Chromium wrapper's edits to the launch", () => {
    expect(ciLikeRun(['pnpm', 'test:visual'], {}, '0').env).toEqual({
      CHROMIUM_KEEP_GL_SWITCHES: '1',
      CHROMIUM_LAZY_SOURCE_POSITIONS: '1',
      CHROMIUM_LATE_FRAME_SINK: '1',
      CHROMIUM_NO_DEV_SHM: '1',
      CHROMIUM_KEEP_XSLT: '1',
      CHROMIUM_HEADLESS_SHELL: 'playwright',
      CHROMIUM_FULL_AS_SHIPPED: '1',
    });
  });

  it('refuses an empty command', () => {
    expect(() => ciLikeRun([], {}, '0')).toThrow(
      'expected a gate command, such as `pnpm test:visual`, got none'
    );
  });
});

describe('firstAllowedCore', () => {
  it('reads the first core of the allowed list', () => {
    expect(firstAllowedCore('Name:\tnode\nCpus_allowed_list:\t2-3,6\n')).toBe('2');
  });

  it('reads a single allowed core', () => {
    expect(firstAllowedCore('Cpus_allowed_list:\t5\n')).toBe('5');
  });

  it('falls back to core 0 when the status has no allowed list', () => {
    expect(firstAllowedCore('')).toBe('0');
  });
});
