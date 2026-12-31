import * as THREE from 'three';
import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { treeOf } from '../../language/parsedTree.testkit.js';
import { isPassMesh } from '../../pipeline/passReplay.js';
import { GODOT_SAMPLING } from '../../uniforms/samplerState.js';
import { bindParameters } from '../../uniforms/transpiledUniform.js';
import { depthRampMesh, passMesh, passPoints } from './passMesh.js';

describe('passMesh', () => {
  it('draws a replayable triangle from vertex IDs without binding any attributes', () => {
    const mesh = passMesh(vec4(1) as unknown as Node);
    const { vertex } = generatedMaterialProgram(mesh.material);
    expect(isPassMesh(mesh)).toBe(true);
    expect(vertex).toMatch(/\bgl_VertexID\b/);
    expect(vertex).not.toMatch(/\bin\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+\w+\s*;/);
  });

  it('covers the target regardless of the camera or its existing depth', () => {
    const mesh = passMesh(vec4(0) as unknown as Node);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.material.depthTest).toBe(false);
    expect(mesh.material.depthWrite).toBe(false);
  });
});

it('lets the rasteriser write depth at each sample on every draw of the ramp', () => {
  const mesh = depthRampMesh(0.7, 0.9);
  const { vertex, fragment } = generatedMaterialProgram(mesh.material);
  expect(mesh.frustumCulled).toBe(false);
  expect(mesh.material.depthTest).toBe(true);
  expect(mesh.material.depthWrite).toBe(true);
  expect(mesh.material.depthFunc).toBe(THREE.AlwaysDepth);
  expect(vertex).toMatch(/\bgl_VertexID\b/);
  // A fragment depth would replace the slope with one value for every sample of the pixel.
  expect(fragment).not.toMatch(/\bgl_FragDepth\s*=/);
});

describe('passPoints', () => {
  it('draws a dispatch without a position buffer or a depth test', () => {
    const points = passPoints(vec4(1) as unknown as Node, vec4(0) as unknown as Node);
    expect(points).toBeInstanceOf(THREE.Points);
    expect(points.geometry.getAttribute('position')).toBeUndefined();
    expect(points.geometry.boundingSphere?.radius).toBe(Infinity);
    expect(points.frustumCulled).toBe(false);
    expect(points.material.depthTest).toBe(false);
    expect(points.material.depthWrite).toBe(false);
  });

  it('rejects a point draw for replay even with the triangle geometry', () => {
    const colour = vec4(0) as unknown as Node;
    const triangle = passMesh(colour);
    const points = passPoints(vec4(1) as unknown as Node, colour);
    points.geometry = triangle.geometry;
    expect(isPassMesh(triangle)).toBe(true);
    expect(isPassMesh(points)).toBe(false);
  });
});

it.each(['triangle', 'points'])(
  'selects a new program for %s when a bound volume changes from RGBA to a single channel',
  (shape) => {
    const parameters = bindParameters(treeOf('uniform sampler3D volume;'), {
      usesLinearColors: false,
      sampling: GODOT_SAMPLING,
    });
    const volume = parameters.get('volume')!;
    volume.set(new THREE.Data3DTexture());
    const colour = vec4(1) as unknown as Node;
    const { material } =
      shape === 'triangle'
        ? passMesh(colour, [volume])
        : passPoints(vec4(0) as unknown as Node, colour, [volume]);
    const rgba = material.customProgramCacheKey();
    const red = new THREE.Data3DTexture();
    red.format = THREE.RedFormat;
    volume.set(red);
    expect(material.customProgramCacheKey()).not.toBe(rgba);
  }
);
