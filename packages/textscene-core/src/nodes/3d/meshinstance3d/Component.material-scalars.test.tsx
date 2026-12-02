/**
 * StandardMaterial3D scalar properties on the rendered material: colour,
 * metallic, roughness, opacity, emission, transparency, blend_mode and
 * cull_mode.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import type { TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { subResource } from '../../../testing/subResource';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const MeshInstance3D = registeredComponent('MeshInstance3D');

function makeNode(properties: Partial<MeshInstance3DProperties> = {}): TscnNode {
  const props: MeshInstance3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: properties.name ?? 'M',
    surfaceMaterialOverrides: properties.surfaceMaterialOverrides ?? new Map(),
    mesh: properties.mesh ?? 'SubResource("Box_1")',
    materialOverride: properties.materialOverride,
    ...properties,
  };
  return { rawProperties: {}, name: props.name, type: 'MeshInstance3D', children: [], properties: props };
}

async function renderWithMaterial(matData: Record<string, string | undefined>, matId = 'Mat') {
  const node = makeNode({ materialOverride: `SubResource("${matId}")` });
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider
      internalResources={[
        subResource('BoxMesh', 'Box_1', { size: 'Vector3(1, 1, 1)' }),
        subResource('StandardMaterial3D', matId, matData),
      ]}
    >
      <MeshInstance3D node={node} />
    </SceneResourcesProvider>
  );
  return findMesh(renderer.scene).material as THREE.MeshStandardMaterial;
}

describe('StandardMaterial3D scalars (assertions 18–31)', () => {
  it('#18 albedo_color RGB → material.color matches (sRGB → linear, WI-HALL-2)', async () => {
    const mat = await renderWithMaterial({ albedo_color: 'Color(0.5, 0.25, 0.75, 1)' });
    // Godot stores colours in sRGB, converted to linear so three's sRGB output does not
    // encode them twice: 0.5 → ~0.214, 0.25 → ~0.0508, 0.75 → ~0.523.
    expect(mat.color.r).toBeCloseTo(0.21404, 4);
    expect(mat.color.g).toBeCloseTo(0.05088, 4);
    expect(mat.color.b).toBeCloseTo(0.52252, 4);
  });

  it('#19 albedo_color alpha < 1 (ALPHA mode) → opacity matches AND transparent=true', async () => {
    // Godot: alpha < 1 is only transparent when transparency != DISABLED.
    const mat = await renderWithMaterial({ transparency: '1', albedo_color: 'Color(1, 1, 1, 0.4)' });
    expect(mat.opacity).toBeCloseTo(0.4, 4);
    expect(mat.transparent).toBe(true);
  });

  it('#19b albedo_color alpha < 1 with transparency DISABLED → opaque (Godot ignores alpha)', async () => {
    const mat = await renderWithMaterial({ albedo_color: 'Color(1, 1, 1, 0.4)' });
    expect(mat.transparent).toBe(false);
  });

  it('#20 metallic=0 → material.metalness === 0', async () => {
    const mat = await renderWithMaterial({ metallic: '0' });
    expect(mat.metalness).toBe(0);
  });

  it('#21 metallic=1 → material.metalness === 1', async () => {
    const mat = await renderWithMaterial({ metallic: '1' });
    expect(mat.metalness).toBe(1);
  });

  it('#22 metallic=0.5 → material.metalness === 0.5', async () => {
    const mat = await renderWithMaterial({ metallic: '0.5' });
    expect(mat.metalness).toBe(0.5);
  });

  it('#23 roughness=0 → material.roughness === 0', async () => {
    const mat = await renderWithMaterial({ roughness: '0' });
    expect(mat.roughness).toBe(0);
  });

  it('#24 roughness=1 → material.roughness === 1', async () => {
    const mat = await renderWithMaterial({ roughness: '1' });
    expect(mat.roughness).toBe(1);
  });

  it('#25 albedo_color alpha < 1 (ALPHA mode) → opacity matches AND transparent=true', async () => {
    const mat = await renderWithMaterial({ transparency: '1', albedo_color: 'Color(1, 1, 1, 0.2)' });
    expect(mat.opacity).toBeCloseTo(0.2, 4);
    expect(mat.transparent).toBe(true);
  });

  it('#26 emission_enabled=false → material.emissiveIntensity === 0', async () => {
    const mat = await renderWithMaterial({
      emission_enabled: 'false',
      emission: 'Color(1, 0, 0, 1)',
      emission_energy_multiplier: '5',
    });
    expect(mat.emissiveIntensity).toBe(0);
  });

  it('#27 emission_enabled=true + emission color → material.emissive matches', async () => {
    const mat = await renderWithMaterial({
      emission_enabled: 'true',
      emission: 'Color(1, 0, 0, 1)',
    });
    // Pure red emission → emissive.r ≈ 1, .g ≈ 0, .b ≈ 0.
    expect(mat.emissive.r).toBeCloseTo(1, 2);
    expect(mat.emissive.g).toBeCloseTo(0, 2);
    expect(mat.emissive.b).toBeCloseTo(0, 2);
  });

  it('#28 emission_energy_multiplier → material.emissiveIntensity matches', async () => {
    const mat = await renderWithMaterial({
      emission_enabled: 'true',
      emission: 'Color(1, 1, 1, 1)',
      emission_energy_multiplier: '3',
    });
    expect(mat.emissiveIntensity).toBeCloseTo(3, 4);
  });

  it('#29 transparency=1 (ALPHA mode) → material.transparent === true', async () => {
    // Even without alpha < 1 on the color, Godot's `transparency` flag forces transparent.
    const mat = await renderWithMaterial({
      albedo_color: 'Color(1, 1, 1, 1)',
      transparency: '1',
    });
    expect(mat.transparent).toBe(true);
  });

  it("#30 blend_mode=ADD → Godot's ADD factors", async () => {
    const mat = await renderWithMaterial({
      albedo_color: 'Color(1, 1, 1, 1)',
      blend_mode: '1', // Godot: 1 = ADD
    });
    expect(mat).toMatchObject({
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.SrcAlphaFactor,
      blendDstAlpha: THREE.OneFactor,
    });
  });

  it('#31 cull_mode=DISABLED → material.side === THREE.DoubleSide', async () => {
    const mat = await renderWithMaterial({
      albedo_color: 'Color(1, 1, 1, 1)',
      cull_mode: '2', // Godot CULL_DISABLED = 2
    });
    expect(mat.side).toBe(THREE.DoubleSide);
  });
});
