import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyOrthoFrame, orthoFrameForSize } from './viewportRender/viewportFraming';
import { storedReal as f } from '../godot/math/real';
import { vertexSnapInjection, writeVertexGrid } from './vertexSnap';
import { World2DCamera } from './world2D/world2DCamera';

function snappingShader() {
  const shader = {
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    uniforms: {} as Record<string, THREE.IUniform>,
  };
  vertexSnapInjection(true)!.onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader);
  return shader;
}

/** The pixel that `shader` gives the point `x`, `y` of the world, y up, in the floats of a GPU. */
function pixelOf({ uniforms }: ReturnType<typeof snappingShader>, x: number, y: number) {
  const m = (uniforms.uWorldToGrid!.value as THREE.Matrix3).elements;
  const row = (at: number) => f(f(f(f(m[at]!) * f(x)) + f(f(m[at + 3]!) * f(y))) + f(m[at + 6]!));
  return [row(0), row(1)];
}

const targetOf = (width: number, height: number) =>
  ({ getRenderTarget: () => ({ width, height }) }) as unknown as THREE.WebGLRenderer;

describe('vertexSnapInjection', () => {
  it('leaves the program alone where the viewport does not snap', () => {
    expect(vertexSnapInjection(false)).toBeUndefined();
  });

  it('rounds the vertex once it is projected (canvas.glsl:289)', () => {
    const { vertexShader } = snappingShader();
    expect(vertexShader).toMatch(
      /#include <project_vertex>[^}]*gl_Position\.xy = snappedToGrid\( transformed \)/
    );
    expect(vertexShader).toContain('floor( gridVertexOf( local ) + 0.5 )');
  });

  it('measures the vertex from the canvas origin, not in the view, whose origin is far off', () => {
    const { vertexShader } = snappingShader();
    expect(vertexShader).toContain('uWorldToGrid * vec3( ( modelMatrix * vec4( local, 1.0 ) ).xy, 1.0 )');
  });

  it('moves the UV down and right by 1e-5, as v runs up here (canvas.glsl:293)', () => {
    const { vertexShader } = snappingShader();
    expect(vertexShader).toMatch(
      /#include <uv_vertex>\s*#ifdef USE_MAP\s*vMapUv \+= vec2\( 0\.00001, -0\.00001 \)/
    );
  });

  it('cuts at a clip plane from the snapped vertex, as a scissor cuts the pixels', () => {
    const { vertexShader } = snappingShader();
    const moved = vertexShader.indexOf('mvPosition.xy += ( floor(');
    expect(moved).toBeGreaterThan(0);
    expect(vertexShader.indexOf('#include <clipping_planes_vertex>')).toBeGreaterThan(moved);
  });
});

describe('writeVertexGrid', () => {
  /** A camera whose view centre is the centre of a canvas of 1152 by 648. */
  function canvasCamera() {
    const camera = new World2DCamera();
    applyOrthoFrame(camera, orthoFrameForSize({ x: 1152, y: 648 }));
    camera.position.set(576, -324, 10);
    return camera;
  }

  it('maps a point of the canvas to its target pixel, y down, with a half kept exact', () => {
    const shader = snappingShader();
    writeVertexGrid(targetOf(2304, 1296), canvasCamera());
    expect(pixelOf(shader, 0.25, -0.25)).toEqual([0.5, 0.5]);
  });

  it('keeps a point just below a half apart from it, as Godot does near its canvas origin', () => {
    const shader = snappingShader();
    writeVertexGrid(targetOf(1152, 648), canvasCamera());
    expect(pixelOf(shader, 24.499998, -1)[0]).toBeLessThan(24.5);
  });

  it('follows a turned camera', () => {
    const shader = snappingShader();
    const camera = canvasCamera();
    camera.rotation.z = Math.PI / 2;
    writeVertexGrid(targetOf(1152, 648), camera);
    const [x, y] = pixelOf(shader, 576, -334);
    expect([x, y]).toEqual([expect.closeTo(566, 3), expect.closeTo(324, 3)]);
  });
});
