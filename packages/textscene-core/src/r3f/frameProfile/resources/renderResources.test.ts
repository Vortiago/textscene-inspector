import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { cpuOnlyRenderer, manualClock } from '../frameProfile.testkit.js';
import { RenderResources } from './renderResources.js';

describe('RenderResources', () => {
  it('records the programs and attachments of the same view', () => {
    const renderer = cpuOnlyRenderer();
    const { now, advance } = manualClock();
    const gl = renderer.getContext();
    renderer.initRenderTarget = vi.fn();
    gl.compileShader = () => advance(1);
    gl.linkProgram = () => advance(3);
    const session = new RenderResources(renderer, now);
    const program = { id: 2, name: 'Water', program: {}, vertexShader: {}, fragmentShader: {} };
    gl.compileShader(program.vertexShader);
    gl.compileShader(program.fragmentShader);
    gl.linkProgram(program.program);
    renderer.info.programs!.push(program as THREE.WebGLProgram);
    const target = new THREE.WebGLRenderTarget(4, 8);
    renderer.initRenderTarget(target);
    const frame = session.snapshot();
    target.dispose();
    renderer.info.programs!.pop();
    expect(session.snapshot()).toEqual({ targets: [], targetBytes: 0, programBuilds: [] });
    session.stop();
    expect(frame).toMatchObject({
      targetBytes: 256,
      programBuilds: [{ name: 'Water', id: 2, compileMs: 2, linkMs: 3, readyByMs: null }],
    });
  });

  it('lets a renderer error through and still releases all methods', () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    const fail = () => {
      throw new Error('no storage');
    };
    renderer.initRenderTarget = fail;
    const compile = vi.fn();
    gl.compileShader = compile;
    const session = new RenderResources(renderer, () => 0);
    expect(() => renderer.initRenderTarget(new THREE.WebGLRenderTarget())).toThrow('no storage');
    expect(session.snapshot().targets).toHaveLength(0);
    session.stop();
    expect(renderer.initRenderTarget).toBe(fail);
    expect(gl.compileShader).toBe(compile);
  });

  it('can stop twice when no methods were available', () => {
    const session = new RenderResources(cpuOnlyRenderer(), () => 0);
    expect(session.snapshot()).toEqual({ targets: [], targetBytes: 0, programBuilds: [] });
    session.stop();
    session.stop();
  });
});
