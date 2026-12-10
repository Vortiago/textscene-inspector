/**
 * A CSG `material` reaches the same slot as an ExtResource `.tres` or an inline `[sub_resource]`,
 * since the node holds only a `Ref<Material>`. Every CSG golden fixture declares its material
 * inline, so this test alone gates the external arrival.
 */
import { parseTresFile } from '../../../parser/parsedResource';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
// CsgPrimitive builds the solid from the registered builder, so the node type under
// test has to have its slice wired.
import './csgbox3d/index.r3f';
import { parseCSGBox3D } from './csgbox3d/parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnExternalResource, TscnInternalResource, TscnNode } from '../../../parser/types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { albedoHex, drawsGodotDefaultMaterial } from '../testing/surfaceUniforms';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const CSGBox3D = registeredComponent('CSGBox3D');

const ALBEDO_PATH = 'res://textures/albedo.png';

const EXTERNALS: readonly TscnExternalResource[] = [
  { id: '1_blue', path: 'res://blue_material.tres', type: 'Material' },
  { id: '2_tex', path: ALBEDO_PATH, type: 'Texture2D' },
];

const INTERNALS: readonly TscnInternalResource[] = [
  { id: 'Mat_inline', type: 'StandardMaterial3D', data: { albedo_color: 'Color(0, 1, 0, 1)' } },
  {
    id: 'Mat_textured',
    type: 'StandardMaterial3D',
    data: { albedo_texture: 'ExtResource("2_tex")' },
  },
];

function makeNode(material: string | undefined): TscnNode {
  const properties = parseCSGBox3D(
    { type: 'node', attributes: { type: 'CSGBox3D', name: 'Box' } },
    material ? { material } : {}
  );
  return { rawProperties: {}, name: 'Box', type: 'CSGBox3D', children: [], properties };
}

/** A `.tres` StandardMaterial3D whose albedo is pure blue. */
const BLUE_TRES =
  '[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nalbedo_color = Color(0, 0, 1, 1)\n';

function fakeLoader(tresText?: string) {
  const fake = createFakeResourceLoader();
  if (tresText) fake.resources.seed('res://blue_material.tres', parseTresFile(tresText));
  const albedo = new THREE.Texture();
  albedo.needsUpdate = false;
  fake.textures.seed(ALBEDO_PATH, albedo);
  return fake;
}

function scene(fake: ReturnType<typeof createFakeResourceLoader>, material: string | undefined) {
  return (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={INTERNALS} externalResources={EXTERNALS}>
        <CSGBox3D node={makeNode(material)} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

async function render(material: string | undefined, tresText?: string) {
  const renderer = await ReactThreeTestRenderer.create(scene(fakeLoader(tresText), material));
  await settleLoads();
  return renderer;
}

function materialOf(renderer: Awaited<ReturnType<typeof render>>) {
  return findMesh(renderer.scene).material as THREE.Material;
}

describe('<CsgPrimitive> material resolution', () => {
  it('loads a StandardMaterial3D from an ExtResource .tres', async () => {
    const renderer = await render('ExtResource("1_blue")', BLUE_TRES);
    expect(albedoHex(materialOf(renderer))).toBe('0000ff');
  });

  it('draws the new material when the node’s material changes and its shape does not', async () => {
    const fake = fakeLoader(BLUE_TRES);
    const renderer = await ReactThreeTestRenderer.create(scene(fake, 'SubResource("Mat_inline")'));
    await settleLoads();
    await renderer.update(scene(fake, 'ExtResource("1_blue")'));
    await settleLoads();
    expect(albedoHex(materialOf(renderer))).toBe('0000ff');
  });

  it("draws an inline material's texture slots, as a mesh surface does", async () => {
    const material = materialOf(await render('SubResource("Mat_textured")'));
    expect(material.visible).toBe(true);
    expect(albedoHex(material)).toBe('ffffff');
  });

  it('still parses an inline SubResource material', async () => {
    const renderer = await render('SubResource("Mat_inline")');
    expect(albedoHex(materialOf(renderer))).toBe('00ff00');
  });

  it('draws nothing while the .tres has not loaded', async () => {
    const renderer = await render('ExtResource("1_blue")');
    expect(materialOf(renderer).visible).toBe(false);
  });

  it('keeps the default material when the ExtResource is not a Material', async () => {
    // `material` is a `Ref<Material>`; a Texture2D does not load into it, so the write is dropped.
    const renderer = await render('ExtResource("2_tex")');
    expect(drawsGodotDefaultMaterial(materialOf(renderer))).toBe(true);
  });

  it('falls back to Godot’s default material shader when no material is declared', async () => {
    const renderer = await render(undefined);
    expect(drawsGodotDefaultMaterial(materialOf(renderer))).toBe(true);
  });
});
