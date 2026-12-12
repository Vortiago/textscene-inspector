import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';

/** A context whose every call answers an empty object: three's program only hands the answers back. */
const anyCallContext = new Proxy({}, { get: () => () => ({}) });

const renderer = { getContext: () => anyCallContext, debug: { checkShaderErrors: false } };

interface AcquiredProgram {
  cacheKey: string;
  usedTimes: number;
}

const RAW_SOURCE = {
  isRawShaderMaterial: true,
  glslVersion: '300 es',
  shaderType: 'BoundNodeMaterial',
  shaderName: 'Floor',
  defines: {},
  index0AttributeName: undefined,
  vertexShader: 'void main() {}',
  fragmentShader: 'void main() {}',
};

function patchedPrograms() {
  const programs = new WebGLPrograms(
    renderer as never,
    null as never,
    null as never,
    {} as never,
    { releaseStatesOfProgram: () => {} } as never,
    null as never
  );
  return {
    acquire: (parameters: object, key: string) =>
      programs.acquireProgram(parameters as never, key) as unknown as AcquiredProgram,
    release: (program: AcquiredProgram) => programs.releaseProgram(program as never),
  };
}

// The handler builds after three keys the material, so one raw source arrives under several keys.
describe("three's programs of one raw source (patches/three@0.187.0.patch)", () => {
  it('shares one program between two keys of the same raw source', () => {
    const { acquire } = patchedPrograms();
    const first = acquire(RAW_SOURCE, 'receiveShadow=true');
    const second = acquire(RAW_SOURCE, 'receiveShadow=false');
    expect(second).toBe(first);
    expect(first.usedTimes).toBe(2);
  });

  it('compiles a program for each raw source that differs', () => {
    const { acquire } = patchedPrograms();
    const first = acquire(RAW_SOURCE, 'a');
    expect(acquire({ ...RAW_SOURCE, fragmentShader: 'void main() { }' }, 'b')).not.toBe(first);
  });

  it('compiles the source again once its last user releases it (edge case)', () => {
    const { acquire, release } = patchedPrograms();
    const first = acquire(RAW_SOURCE, 'a');
    release(first);
    expect(acquire(RAW_SOURCE, 'b')).not.toBe(first);
  });

  it('carries the same sharing in the build the app imports', () => {
    const build = createRequire(import.meta.url)
      .resolve('three')
      .replace(/three\.cjs$/, 'three.module.js');
    expect(readFileSync(build, 'utf8')).toContain('programsBySource.get( sourceKey )');
  });
});
