import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as logger from '@textscene/utils/logger';
import type { SurfaceShaderSource } from './surfaceShader';
import { GODOT_DEFAULT_SOURCE, MISSING_TEXTURE_SOURCE } from './surfaceShader';
import { SpatialShaderSlot } from './SpatialShaderSlot';
import { drawOrderOf } from '../../shaders/pipeline/drawOrder';
import type { OpaqueDrawKey } from '../../godot/rendering/drawSort';

const stub = vi.hoisted(() => ({
  refused: new Set<unknown>(),
  outcome: new Map<unknown, 'arriving' | 'missing' | 'settled'>(),
}));

vi.mock('./spatialSurface', () => ({
  surfaceShaderOf: (source: unknown) => ({
    code: '',
    file: '',
    source,
    textures: {},
    parametersWith: () => ({}),
  }),
  spatialSurfaceOf: (_gl: unknown, shader: { source: unknown }) => {
    if (stub.refused.has(shader.source)) return { refusal: 'refused' };
    const material = new THREE.MeshBasicMaterial({ name: 'translated' });
    material.userData.source = shader.source;
    return {
      spatial: { material, parameters: new Map(), pointDraw: null },
      samplers: { source: shader.source },
    };
  },
  disposeSpatial: () => {},
  drawnMaterialsOf: ({ material }: { material: unknown }) => [material],
  setParameterValues: () => {},
  boundSamplerTextures: () => [],
  withGodotSurface: () => {},
  drawPoints: () => null,
}));

vi.mock('../../shaders/nodesHandler.js', () => ({ installNodesHandler: () => {} }));

vi.mock('../shaderTextures/shaderTextures', () => ({
  useShaderTextures: (shader: { samplers: { source: unknown } } | null) => [
    {},
    null,
    { byKey: new Map(), outcome: (shader && stub.outcome.get(shader.samplers.source)) ?? 'settled' },
  ],
}));

const USER_SHADER: SurfaceShaderSource = {
  shader: { code: 'shader_type spatial;', file: 'res://user.gdshader', parameters: {}, textures: {} },
  renderPriority: 0,
};

const RANKED: OpaqueDrawKey = { priority: 3, shaderRank: 2, materialRank: 5 };
const PAINT: SurfaceShaderSource = {
  baseMaterial: { materialClass: 'StandardMaterial3D', address: null, properties: {}, resources: {} },
};

async function drawnMaterial(
  source: SurfaceShaderSource,
  drawOrder?: OpaqueDrawKey
): Promise<THREE.Material> {
  const renderer = await ReactThreeTestRenderer.create(
    <mesh>
      <boxGeometry />
      <SpatialShaderSlot source={source} drawOrder={drawOrder} />
    </mesh>
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return (renderer.scene.children[0]!.instance as THREE.Mesh).material as THREE.Material;
}

const sourceOf = (material: THREE.Material) => material.userData.source as SurfaceShaderSource | undefined;

describe('SpatialShaderSlot fallbacks', () => {
  beforeEach(() => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    stub.refused.clear();
    stub.outcome.clear();
  });

  it('draws the translated material of its source', async () => {
    expect(sourceOf(await drawnMaterial(PAINT))).toBe(PAINT);
  });

  it("draws Godot's default material for a shader the translator refuses", async () => {
    stub.refused.add(USER_SHADER);

    expect(sourceOf(await drawnMaterial(USER_SHADER))).toBe(GODOT_DEFAULT_SOURCE);
  });

  it("sorts the default material of a refused shader by the default's own key", async () => {
    stub.refused.add(USER_SHADER);

    expect(drawOrderOf(await drawnMaterial(USER_SHADER, RANKED))).toEqual({
      priority: 0,
      shaderRank: 0,
      materialRank: 0,
    });
  });

  it('draws nothing when the default material itself is refused', async () => {
    stub.refused.add(GODOT_DEFAULT_SOURCE);

    expect((await drawnMaterial(GODOT_DEFAULT_SOURCE)).visible).toBe(false);
  });

  it('draws nothing while a material Godot generates waits for its textures', async () => {
    stub.outcome.set(PAINT, 'arriving');

    expect((await drawnMaterial(PAINT)).visible).toBe(false);
  });

  it('draws the magenta placeholder for a texture that never draws', async () => {
    stub.outcome.set(PAINT, 'missing');

    expect(sourceOf(await drawnMaterial(PAINT))).toBe(MISSING_TEXTURE_SOURCE);
  });

  it('gives the placeholder magenta albedo', () => {
    expect(
      'baseMaterial' in MISSING_TEXTURE_SOURCE && MISSING_TEXTURE_SOURCE.baseMaterial.properties
    ).toEqual({
      albedo_color: 'Color(1, 0, 1, 1)',
    });
  });
});
