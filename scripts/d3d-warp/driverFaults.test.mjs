import { describe, expect, it } from 'vitest';
import { driverFaults } from './driverFaults.mjs';

describe('driverFaults', () => {
  it('reports the shader error and context loss once each in console order', () => {
    const lines = [
      'error: WebGLProgram: Shader Error 0 - VALIDATE_STATUS false',
      'warning: WebGL: CONTEXT_LOST_WEBGL: loseContext: context lost',
      'error: THREE.WebGLRenderer: Context Lost.',
      'pageerror: draw failed',
      'not drawn: no canvas',
    ];
    expect(driverFaults(lines)).toEqual(lines);
  });

  it('keeps a lost context, which a GPU process crash leaves', () => {
    expect(driverFaults(['THREE.WebGLRenderer: Context Lost.'])).toEqual([
      'THREE.WebGLRenderer: Context Lost.',
    ]);
  });

  it('keeps a gradient read inside a loop, which ANGLE rejects on D3D11 hardware', () => {
    const line = 'C:\\fakepath(554,12-121): warning X3595: gradient instruction used in a loop';
    expect(driverFaults([line])).toEqual([line]);
  });

  it('keeps a context the browser refuses to create', () => {
    const line = 'THREE.WebGLRenderer: A WebGL context could not be created. Reason: GL_VENDOR = Disabled';
    expect(driverFaults([line])).toEqual([line]);
  });

  it('keeps a program that binds more samplers than D3D11 has units', () => {
    const line = 'THREE.WebGLTextures: Trying to use 17 texture units while this GPU supports only 16';
    expect(driverFaults([line])).toEqual([line]);
  });

  it('passes a loop the compiler unrolls, which draws as written', () => {
    expect(driverFaults(['(12,3): warning X3557: loop only executes for 0 iteration(s)'])).toEqual([]);
  });
});
