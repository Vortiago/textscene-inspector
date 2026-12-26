import * as THREE from 'three';
import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { treeOf } from '../../language/parsedTree.testkit.js';
import { isPassMesh } from '../../pipeline/passReplay.js';
import { GODOT_SAMPLING } from '../../uniforms/samplerState.js';
import { bindParameters } from '../../uniforms/transpiledUniform.js';
import { passMesh } from './passMesh.js';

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

  it('selects a new program when a bound volume changes from RGBA to a single channel', () => {
    const parameters = bindParameters(treeOf('uniform sampler3D volume;'), {
      usesLinearColors: false,
      sampling: GODOT_SAMPLING,
    });
    const volume = parameters.get('volume')!;
    volume.set(new THREE.Data3DTexture());
    const { material } = passMesh(vec4(1) as unknown as Node, [volume]);
    const rgba = material.customProgramCacheKey();
    const red = new THREE.Data3DTexture();
    red.format = THREE.RedFormat;
    volume.set(red);
    expect(material.customProgramCacheKey()).not.toBe(rgba);
  });
});
