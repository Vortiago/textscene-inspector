import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  FRAMEBUFFER_ROWS_UNIFORM,
  installFramebufferRowsUniform,
  writeFramebufferRows,
} from './framebufferRows';
import { installedFramebufferRows } from './framebufferRows.testkit';
import { LIT_SHADERS } from '../testing/litShaders';

afterEach(() => {
  for (const shader of Object.values(THREE.ShaderLib)) delete shader.uniforms[FRAMEBUFFER_ROWS_UNIFORM];
  delete (THREE.UniformsLib.lights as Record<string, THREE.IUniform>)[FRAMEBUFFER_ROWS_UNIFORM];
});

/** The part of a renderer the height reads. */
function rendererDrawingInto(
  target: THREE.WebGLRenderTarget | null,
  canvasHeight = 756
): THREE.WebGLRenderer {
  return {
    getRenderTarget: () => target,
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(955, canvasHeight),
  } as unknown as THREE.WebGLRenderer;
}

/** A camera whose clip y is turned, as `renderInGodotRows` turns it, or upright. */
function cameraDrawing(rows: 'godot' | 'upright'): THREE.Camera {
  const camera = new THREE.PerspectiveCamera();
  if (rows === 'godot') camera.projectionMatrix.elements[5] = -camera.projectionMatrix.elements[5]!;
  return camera;
}

/** Godot's row from the top at GL row `glRow`, as the soft shadow filter counts it. */
const rowFromTop = (rows: Float32Array, glRow: number) => rows[0]! + rows[1]! * glRow;

describe('writeFramebufferRows', () => {
  it('counts the canvas’s rows back from its drawing buffer’s height for an upright render', () => {
    writeFramebufferRows(rendererDrawingInto(null), cameraDrawing('upright'));
    expect(rowFromTop(installedFramebufferRows(), 6)).toBe(750);
  });

  it('counts a render target’s rows back from its own height for an upright render', () => {
    writeFramebufferRows(rendererDrawingInto(new THREE.WebGLRenderTarget(64, 32)), cameraDrawing('upright'));
    expect(rowFromTop(installedFramebufferRows(), 6)).toBe(26);
  });

  it("takes GL's row as it stands in a render of Godot's rows", () => {
    writeFramebufferRows(rendererDrawingInto(new THREE.WebGLRenderTarget(64, 32)), cameraDrawing('godot'));
    expect(rowFromTop(installedFramebufferRows(), 6)).toBe(6);
  });

  it('shares one buffer through a material’s uniform clone (edge case)', () => {
    const height = installedFramebufferRows();
    const cloned = THREE.UniformsUtils.clone({ height: { value: height } });
    expect(cloned.height!.value).toBe(height);
  });

  it('writes the buffer an earlier evaluation gave the lit materials (error case)', async () => {
    const height = installedFramebufferRows();
    vi.resetModules();
    const reloaded = await import('./framebufferRows');
    reloaded.writeFramebufferRows(rendererDrawingInto(null, 300), cameraDrawing('upright'));
    expect(height[0]).toBe(300);
  });
});

describe('installFramebufferRowsUniform', () => {
  it('gives every lit built-in material and three’s light uniforms the one buffer', () => {
    installFramebufferRowsUniform();
    const height = THREE.ShaderLib.standard.uniforms[FRAMEBUFFER_ROWS_UNIFORM]!.value;
    expect(height).toBeInstanceOf(Float32Array);
    for (const name of LIT_SHADERS) {
      expect(THREE.ShaderLib[name]!.uniforms[FRAMEBUFFER_ROWS_UNIFORM]!.value).toBe(height);
    }
    const merged = THREE.UniformsUtils.merge([THREE.UniformsLib.lights]);
    expect(merged[FRAMEBUFFER_ROWS_UNIFORM]!.value).toBe(height);
  });

  it('leaves an unlit material alone (edge case)', () => {
    installFramebufferRowsUniform();
    expect(THREE.ShaderLib.basic.uniforms[FRAMEBUFFER_ROWS_UNIFORM]).toBeUndefined();
  });
});
