import { Linter } from 'eslint';
import tsparser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import { gpuWaitPlugin } from './gpuWait.mjs';

const linter = new Linter({ configType: 'flat' });
const CONFIG = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tsparser },
    plugins: { gpu: gpuWaitPlugin },
    rules: { 'gpu/no-wait': 'error' },
  },
];

/** The message ids the rule reports on `lines`, joined as one module. */
const reportedOn = (...lines) =>
  linter.verify(lines.join('\n'), CONFIG, 'sample.ts').map((message) => message.messageId ?? message.message);

describe('the per-frame GPU wait rule', () => {
  it('finds waits in cached renderer helpers without including unrelated methods', () => {
    expect(
      reportedOn(
        "import { perObject } from '@textscene/utils/perObject';",
        'class State {',
        '  draw(gl) { gl.finish(); }',
        '  inspect(gl) { gl.getError(); }',
        '}',
        'const cache = perObject(() => new State());',
        'useFrame(() => { const state = cache(gl); state.draw(gl); });'
      )
    ).toEqual(['gpuWait']);
  });

  it('catches a synchronous target read even through the renderer wrapper', () => {
    expect(
      reportedOn(
        'function capture(gl) { gl.readRenderTargetPixels(target, 0, 0, w, h, pixels); }',
        'useFrame(({gl}) => capture(gl));'
      )
    ).toEqual(['gpuWait']);
    expect(
      reportedOn("useFrame(({gl}) => gl['readRenderTargetPixels'](target, 0, 0, w, h, pixels));")
    ).toEqual(['gpuWait']);
  });

  it('allows asynchronous and explicitly requested reads outside the render loop', () => {
    expect(
      reportedOn(
        'useFrame(({gl}) => void gl.readRenderTargetPixelsAsync(target, 0, 0, w, h, pixels));',
        'function snapshot(gl) { gl.readRenderTargetPixels(target, 0, 0, w, h, pixels); }'
      )
    ).toEqual([]);
  });

  it('does not treat a dynamic key as a literal method name', () => {
    expect(reportedOn('useFrame(({gl}) => gl[readPixels](target));')).toEqual([]);
  });

  it('refuses a getParameter in a function tagged @perFrame', () => {
    expect(reportedOn('/** @perFrame */', 'function f(gl) { return gl.getParameter(gl.RENDERER); }')).toEqual(
      ['gpuWait']
    );
  });

  it('refuses a readPixels in a function a per-frame function calls', () => {
    expect(
      reportedOn(
        'function read(gl) { gl.readPixels(0, 0, 1, 1, 0, 0, null); }',
        '/** @perFrame */',
        'function f(gl) { read(gl); }'
      )
    ).toEqual(['gpuWait']);
  });

  it('refuses a getError in a useFrame callback', () => {
    expect(reportedOn('useFrame(({ gl }) => gl.getContext().getError());')).toEqual(['gpuWait']);
  });

  it('leaves a function that runs once alone', () => {
    expect(reportedOn('function f(gl) { return gl.getParameter(gl.RENDERER); }')).toEqual([]);
  });

  it('reports a wait in a callback built inside a per-frame function once, at its own root (edge case)', () => {
    expect(
      reportedOn(
        '/** @perFrame */',
        'function f(gl) { useFrame(() => gl.getError()); return () => gl.finish(); }'
      )
    ).toEqual(['gpuWait']);
  });

  it('accepts a per-frame call that queues work without waiting', () => {
    expect(reportedOn('/** @perFrame */', 'function f(gl) { gl.drawArrays(4, 0, 3); }')).toEqual([]);
  });
});
