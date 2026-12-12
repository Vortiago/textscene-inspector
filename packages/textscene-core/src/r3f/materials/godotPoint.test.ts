import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { canvasPointSize } from './godotPoint';

type ProgramShader = Pick<
  Parameters<THREE.Material['onBeforeCompile']>[0],
  'vertexShader' | 'fragmentShader' | 'uniforms'
>;

describe('canvasPointSize', () => {
  // `canvas.glsl:268`: one viewport pixel, which the 2D view draws as one CSS pixel.
  it('draws a 2D canvas point as many framebuffer pixels as the canvas pixel ratio', () => {
    const { injection, userData } = canvasPointSize(2);
    const material = new THREE.MeshBasicMaterial({ userData });
    const shader: ProgramShader = { ...THREE.ShaderLib.basic, uniforms: {} };
    injection.onBeforeCompile.call(material, shader);
    expect(shader.uniforms.godotPointSize!.value).toBe(2);
  });
});
