import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { manualClock } from '../frameProfile.testkit.js';
import { ProgramBuilds } from './programBuilds.js';

const COMPLETE = 0x91b1;

function fixture() {
  const { advance, now } = manualClock();
  let ready = false;
  const gl = {
    LINK_STATUS: 0x8b82,
    ACTIVE_UNIFORMS: 0x8b86,
    compileShader: vi.fn(() => {
      advance(1);
    }),
    linkProgram: vi.fn(() => {
      advance(3);
    }),
    getProgramInfoLog: vi.fn(() => {
      advance(5);
      return 'linked';
    }),
    getProgramParameter: vi.fn(() => {
      advance(2);
      return ready;
    }),
  } as unknown as WebGL2RenderingContext;
  const original = { ...gl };
  const builds = new ProgramBuilds(gl, now);
  const programs: NonNullable<THREE.WebGLRenderer['info']['programs']> = [];
  function link() {
    const program = {};
    const vertexShader = {};
    const fragmentShader = {};
    gl.compileShader(vertexShader);
    gl.compileShader(fragmentShader);
    gl.linkProgram(program);
    programs.push({
      program,
      vertexShader,
      fragmentShader,
      name: 'Sun',
      id: programs.length,
    } as THREE.WebGLProgram);
    return program;
  }
  return {
    gl,
    original,
    advance,
    builds,
    programs,
    link,
    finish: () => {
      ready = true;
    },
  };
}

describe('ProgramBuilds', () => {
  it('times both compiles, the link and the first result check once', () => {
    const { gl, original, builds, programs, link } = fixture();
    const program = link();
    expect(gl.getProgramInfoLog(program)).toBe('linked');
    gl.getProgramParameter(program, gl.LINK_STATUS);
    const snapshot = builds.snapshot(programs);

    expect(snapshot).toEqual([
      { id: 0, name: 'Sun', compileMs: 2, linkMs: 3, firstQueryMs: 5, readyByMs: 10 },
    ]);
    expect(builds.snapshot(programs)).toEqual(snapshot);
    expect(original.compileShader).toHaveBeenCalledTimes(2);
    expect(original.linkProgram).toHaveBeenCalledOnce();
    expect(original.getProgramInfoLog).toHaveBeenCalledOnce();
    expect(original.getProgramParameter).toHaveBeenCalledOnce();
  });

  it('waits for a successful completion poll without adding its own queries', () => {
    const { gl, original, advance, builds, programs, link, finish } = fixture();
    const program = link();
    expect(gl.getProgramParameter(program, COMPLETE)).toBe(false);
    expect(builds.snapshot(programs)[0]).toMatchObject({ readyByMs: null, firstQueryMs: null });
    advance(20);
    finish();
    expect(gl.getProgramParameter(program, COMPLETE)).toBe(true);

    expect(builds.snapshot(programs)[0]).toMatchObject({ readyByMs: 29, firstQueryMs: 2 });
    expect(original.getProgramParameter).toHaveBeenCalledTimes(2);
  });

  it('ignores reads of a program that predates the profiler', () => {
    const { gl, builds, programs } = fixture();
    const program = {};
    programs.push({ program } as THREE.WebGLProgram);
    gl.getProgramParameter(program, gl.LINK_STATUS);

    expect(builds.snapshot(programs)).toEqual([]);
  });

  it('keeps same-named programs distinct and drops a released program', () => {
    const { builds, programs, link } = fixture();
    link();
    link();
    expect(builds.snapshot(programs).map((row) => row.id)).toEqual([0, 1]);
    programs.shift();

    expect(builds.snapshot(programs).map((row) => row.id)).toEqual([1]);
  });

  it('restores the methods it owns and leaves a later wrapper installed', () => {
    const { gl, original, builds } = fixture();
    const wrapper = vi.fn();
    gl.linkProgram = wrapper;
    builds.stop();

    expect(gl.compileShader).toBe(original.compileShader);
    expect(gl.getProgramParameter).toBe(original.getProgramParameter);
    expect(gl.getProgramInfoLog).toBe(original.getProgramInfoLog);
    expect(gl.linkProgram).toBe(wrapper);
  });
});
