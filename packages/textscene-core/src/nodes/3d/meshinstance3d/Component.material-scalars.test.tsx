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
import { albedoRgb, shaderTextOf, uniformLanes, uniformScalar } from '../testing/surfaceUniforms';
import { withProject } from '../../../r3f/testing/ProjectFixture';
import { settleLoads } from '../../../r3f/testing/settleLoads';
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
  await settleLoads();
  return findMesh(renderer.scene).material as THREE.Material;
}

describe('StandardMaterial3D scalars (assertions 18–31)', () => {
  it('#18 albedo_color RGB → albedo matches (sRGB → linear, WI-HALL-2)', async () => {
    const mat = await renderWithMaterial({ albedo_color: 'Color(0.5, 0.25, 0.75, 1)' });
    // Godot stores colours in sRGB, converted to linear so three's sRGB output does not
    // encode them twice: 0.5 → ~0.214, 0.25 → ~0.0508, 0.75 → ~0.523.
    const [r, g, b] = albedoRgb(mat);
    expect(r).toBeCloseTo(0.21404, 4);
    expect(g).toBeCloseTo(0.05088, 4);
    expect(b).toBeCloseTo(0.52252, 4);
  });

  it('#19 albedo_color alpha < 1 (ALPHA mode) → albedo alpha matches AND transparent=true', async () => {
    // Godot: alpha < 1 is only transparent when transparency != DISABLED.
    const mat = await renderWithMaterial({ transparency: '1', albedo_color: 'Color(1, 1, 1, 0.4)' });
    expect(uniformLanes(mat, 'albedo')[3]).toBeCloseTo(0.4, 4);
    expect(mat.transparent).toBe(true);
  });

  it('#19b albedo_color alpha < 1 with transparency DISABLED → opaque (Godot ignores alpha)', async () => {
    const mat = await renderWithMaterial({ albedo_color: 'Color(1, 1, 1, 0.4)' });
    expect(mat.transparent).toBe(false);
  });

  it('#20 metallic=0 → metallic === 0', async () => {
    const mat = await renderWithMaterial({ metallic: '0' });
    expect(uniformScalar(mat, 'metallic')).toBe(0);
  });

  it('#21 metallic=1 → metallic === 1', async () => {
    const mat = await renderWithMaterial({ metallic: '1' });
    expect(uniformScalar(mat, 'metallic')).toBe(1);
  });

  it('#22 metallic=0.5 → metallic === 0.5', async () => {
    const mat = await renderWithMaterial({ metallic: '0.5' });
    expect(uniformScalar(mat, 'metallic')).toBe(0.5);
  });

  it('#23 roughness=0 → roughness === 0', async () => {
    const mat = await renderWithMaterial({ roughness: '0' });
    expect(uniformScalar(mat, 'roughness')).toBe(0);
  });

  it('#24 roughness=1 → roughness === 1', async () => {
    const mat = await renderWithMaterial({ roughness: '1' });
    expect(uniformScalar(mat, 'roughness')).toBe(1);
  });

  it('#25 albedo_color alpha < 1 (ALPHA mode) → albedo alpha matches AND transparent=true', async () => {
    const mat = await renderWithMaterial({ transparency: '1', albedo_color: 'Color(1, 1, 1, 0.2)' });
    expect(uniformLanes(mat, 'albedo')[3]).toBeCloseTo(0.2, 4);
    expect(mat.transparent).toBe(true);
  });

  it('#26 emission_enabled=false → the shader writes no emission', async () => {
    const mat = await renderWithMaterial({
      emission_enabled: 'false',
      emission: 'Color(1, 0, 0, 1)',
      emission_energy_multiplier: '5',
    });
    expect(shaderTextOf(mat)).not.toContain('EMISSION');
  });

  it('#27 emission_enabled=true + emission color → emission matches', async () => {
    const mat = await renderWithMaterial({
      emission_enabled: 'true',
      emission: 'Color(1, 0, 0, 1)',
    });
    // Pure red emission → r ≈ 1, g ≈ 0, b ≈ 0.
    const [r, g, b] = uniformLanes(mat, 'emission');
    expect(r).toBeCloseTo(1, 2);
    expect(g).toBeCloseTo(0, 2);
    expect(b).toBeCloseTo(0, 2);
  });

  it('#28 emission_energy_multiplier → emission_energy matches', async () => {
    const mat = await renderWithMaterial({
      emission_enabled: 'true',
      emission: 'Color(1, 1, 1, 1)',
      emission_energy_multiplier: '3',
    });
    expect(uniformScalar(mat, 'emission_energy')).toBeCloseTo(3, 4);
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

it('refreshes the physical emission uniform after an intensity or multiplier edit', async () => {
  const Project = withProject('[rendering]\nlights_and_shadows/use_physical_light_units=true\n');
  const node = makeNode({ materialOverride: 'SubResource("Mat")' });
  const surface = (nits: number, multiplier: number) => (
    <Project>
      <SceneResourcesProvider
        internalResources={[
          subResource('BoxMesh', 'Box_1', {}),
          subResource('StandardMaterial3D', 'Mat', {
            emission_enabled: 'true',
            emission_intensity: String(nits),
            emission_energy_multiplier: String(multiplier),
          }),
        ]}
      >
        <MeshInstance3D node={node} />
      </SceneResourcesProvider>
    </Project>
  );
  const renderer = await ReactThreeTestRenderer.create(surface(40, 2));
  const energy = async () => {
    await settleLoads();
    return uniformScalar(findMesh(renderer.scene).material as THREE.Material, 'emission_energy');
  };
  expect(await energy()).toBe(80);
  await renderer.update(surface(0, 2));
  expect(await energy()).toBe(0);
  await renderer.update(surface(40, 3));
  expect(await energy()).toBe(120);
  await renderer.unmount();
});
