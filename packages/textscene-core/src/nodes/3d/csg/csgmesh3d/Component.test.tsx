import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import type { TscnExternalResource, TscnInternalResource, TscnNode } from '../../../../parser/types';
import { parseTresFile } from '../../../../parser/parsedResource';
import { fixturesDir } from '../../../../parser/testing/parserKit';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { FONT_PATH, trueTypeFontFile } from '../../../../resources/meshes/textmesh/textMeshFont.testkit';
import { parseCSGMesh3D } from './parser';
// Imports the wired slice, not the bare component: CsgPrimitive builds the solid
// from the registered builder, so the registration is part of what is under test.
import { drawnMeshes, findMesh } from '../../testing/reactThreeTestInstance';
import './index.r3f';
import { albedoRgb } from '../../testing/surfaceUniforms';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import { registeredComponent } from '../../../../r3f/testing/registeredComponent';
import { NodePathProvider } from '../../../../r3f/contexts/NodePathContext';
import { useUndrawnMeshTypes } from '../../../../r3f/testing/undrawnStatus';
import { ViewStatusProvider } from '../../../../r3f/viewStatus/ViewStatusContext';

// happy-dom loads no font file, so each loads as the stand-in face.
vi.mock(
  '../../../../r3f/controls/native/text/sceneFontLoad',
  () => import('../../../../r3f/controls/native/testing/sceneFontLoadStub')
);

const CSGMesh3D = registeredComponent('CSGMesh3D');

const BOX_MESH: TscnInternalResource = {
  id: 'BoxMesh_csg',
  type: 'BoxMesh',
  data: { size: 'Vector3(1.5, 1, 1.5)' },
};

const CAPSULE_MESH: TscnInternalResource = {
  id: 'CapsuleMesh_csg',
  type: 'CapsuleMesh',
  data: { radius: '0.4', height: '1.6' },
};

function makeNode(overrides: Record<string, string> = {}, children: TscnNode[] = []): TscnNode {
  const properties = parseCSGMesh3D(
    { type: 'node', attributes: { type: 'CSGMesh3D', name: 'Mesh' } },
    overrides
  );
  return { rawProperties: {}, name: 'Mesh', type: 'CSGMesh3D', children, properties };
}

async function render(node: TscnNode, internalResources: TscnInternalResource[] = []) {
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={internalResources}>
      <CSGMesh3D node={node} />
    </SceneResourcesProvider>
  );
  await settleLoads();
  return renderer;
}

function geometryOf(renderer: Awaited<ReturnType<typeof render>>): THREE.BufferGeometry {
  return findMesh(renderer.scene).geometry;
}

describe('<CSGMesh3D>', () => {
  it('builds geometry from a BoxMesh sub-resource', async () => {
    const geom = geometryOf(await render(makeNode({ mesh: 'SubResource("BoxMesh_csg")' }), [BOX_MESH]));
    geom.computeBoundingBox();
    expect(geom.boundingBox!.max.x).toBeCloseTo(0.75, 5);
    expect(geom.boundingBox!.max.y).toBeCloseTo(0.5, 5);
  });

  it('builds geometry from a CapsuleMesh sub-resource', async () => {
    const geom = geometryOf(
      await render(makeNode({ mesh: 'SubResource("CapsuleMesh_csg")' }), [CAPSULE_MESH])
    );
    geom.computeBoundingBox();
    // Godot's `height` is the total, including both caps.
    expect(geom.boundingBox!.max.y).toBeCloseTo(0.8, 3);
    expect(geom.boundingBox!.max.x).toBeCloseTo(0.4, 3);
  });

  it('draws nothing at all, not a placeholder, when `mesh` is absent', async () => {
    // Godot builds an empty brush for a CSGMesh3D with no mesh (csg_shape.cpp:1126).
    // No mesh is a closer match to that than an empty one, and neither is a magenta box.
    const renderer = await render(makeNode());
    expect(drawnMeshes(renderer.scene)).toHaveLength(0);
    // The transform group survives, so children still land in the right place.
    expect(renderer.scene.findAllByType('Group').length).toBeGreaterThan(0);
  });

  it('does not throw when the mesh reference cannot be resolved', async () => {
    const renderer = await render(makeNode({ mesh: 'SubResource("Missing_1")' }));
    expect(drawnMeshes(renderer.scene)).toHaveLength(0);
  });

  it('applies the node’s own material, proving it goes through CsgPrimitive', async () => {
    // Not through MeshInstance3D's pipeline: Godot's CSGMesh3D has one material that
    // replaces the mesh's own, with no per-surface override concept.
    const material: TscnInternalResource = {
      id: 'StandardMaterial3D_csgmesh',
      type: 'StandardMaterial3D',
      data: { albedo_color: 'Color(0.3, 0.6, 0.8, 1)' },
    };
    const renderer = await render(
      makeNode({ mesh: 'SubResource("BoxMesh_csg")', material: 'SubResource("StandardMaterial3D_csgmesh")' }),
      [BOX_MESH, material]
    );
    const [r, , b] = albedoRgb(
      (renderer.scene.findByType('Mesh').instance as THREE.Mesh).material as THREE.Material
    );
    // sRGB to linear at parse time, so blue stays dominant but darker than 0.8.
    expect(b).toBeGreaterThan(r);
    expect(b).toBeLessThan(0.8);
  });

  it('positions the mesh at the node transform origin', async () => {
    const renderer = await render(
      makeNode({
        mesh: 'SubResource("BoxMesh_csg")',
        transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, -1.2, 0, 0)',
      }),
      [BOX_MESH]
    );
    expect((renderer.scene.findByType('Group').instance as THREE.Group).position.x).toBeCloseTo(-1.2, 5);
  });

  it('renders children inside the transform group', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SceneResourcesProvider internalResources={[BOX_MESH]}>
        <CSGMesh3D node={makeNode({ mesh: 'SubResource("BoxMesh_csg")' })}>
          <mesh name="injected-child" />
        </CSGMesh3D>
      </SceneResourcesProvider>
    );
    expect(renderer.scene.find((n) => (n.instance as THREE.Object3D).name === 'injected-child')).toBeTruthy();
  });

  it('draws a .tres ArrayMesh once it loads, one material slot per surface', async () => {
    const path = 'res://two-boxes.tres';
    const externalResources: TscnExternalResource[] = [{ id: '1', type: 'ArrayMesh', path }];
    const fake = createFakeResourceLoader();
    const tres = readFileSync(join(fixturesDir(), 'unit-csg-mesh-sources-two-boxes.tres'), 'utf8');
    const element = (
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider externalResources={externalResources}>
          <CSGMesh3D node={makeNode({ mesh: 'ExtResource("1")' })} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(element);
    expect(drawnMeshes(renderer.scene)).toHaveLength(0);

    await ReactThreeTestRenderer.act(async () => fake.resources._resolve(path, parseTresFile(tres)));
    const mesh = findMesh(renderer.scene);
    expect(mesh.geometry.groups).toHaveLength(2);
    expect(Array.isArray(mesh.material) && mesh.material.length).toBe(2);
  });
});

/** The mesh types the node's details name for a CSGMesh3D whose `mesh` is `resource`. */
async function undrawnTypesFor(resource: TscnInternalResource): Promise<readonly string[]> {
  let types: readonly string[] = [];
  function Types() {
    types = useUndrawnMeshTypes('Mesh');
    return null;
  }
  await ReactThreeTestRenderer.create(
    <ViewStatusProvider>
      <SceneResourcesProvider internalResources={[resource]}>
        <NodePathProvider path="Mesh">
          <CSGMesh3D node={makeNode({ mesh: `SubResource("${resource.id}")` })} />
        </NodePathProvider>
      </SceneResourcesProvider>
      <Types />
    </ViewStatusProvider>
  );
  return types;
}

describe('<CSGMesh3D> mesh type no slice builds', () => {
  it("names the type in the node's details", async () => {
    const future: TscnInternalResource = { id: 'FutureMesh_csg', type: 'FutureMesh', data: {} };
    expect(await undrawnTypesFor(future)).toEqual(['FutureMesh']);
  });

  it('names no type for a TextMesh with no font, which draws the bundled font', async () => {
    const text: TscnInternalResource = { id: 'TextMesh_csg', type: 'TextMesh', data: {} };
    expect(await undrawnTypesFor(text)).toEqual([]);
  });
});

describe('<CSGMesh3D> TextMesh', () => {
  const TEXT: TscnInternalResource = {
    id: 'TextMesh_csg',
    type: 'TextMesh',
    data: { text: '"H"', font: 'ExtResource("font")' },
  };
  const FONT: TscnExternalResource = { id: 'font', type: 'FontFile', path: FONT_PATH };

  async function renderText() {
    const fake = createFakeResourceLoader();
    let types: readonly string[] = [];
    function Types() {
      types = useUndrawnMeshTypes('Mesh');
      return null;
    }
    const renderer = await ReactThreeTestRenderer.create(
      <ViewStatusProvider>
        <ResourceLoaderProvider loader={fake.loader}>
          <SceneResourcesProvider internalResources={[TEXT]} externalResources={[FONT]}>
            <NodePathProvider path="Mesh">
              <CSGMesh3D node={makeNode({ mesh: 'SubResource("TextMesh_csg")' })} />
            </NodePathProvider>
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
        <Types />
      </ViewStatusProvider>
    );
    return { fake, renderer, undrawnTypes: () => types };
  }

  it('draws nothing, and names no type, while its font file loads', async () => {
    const { renderer, undrawnTypes } = await renderText();

    expect(drawnMeshes(renderer.scene)).toHaveLength(0);
    expect(undrawnTypes()).toEqual([]);
  });

  it('draws the glyphs once its font file and the metrics of the font have loaded', async () => {
    const { fake, renderer, undrawnTypes } = await renderText();

    await ReactThreeTestRenderer.act(async () => fake.fonts._resolve(FONT_PATH, trueTypeFontFile()));
    await vi.waitFor(async () => {
      await ReactThreeTestRenderer.act(async () => {});
      expect(drawnMeshes(renderer.scene)).toHaveLength(1);
    });

    expect(findMesh(renderer.scene).geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect(undrawnTypes()).toEqual([]);
  });

  it('names the type once its font file is there and has no readable outlines', async () => {
    const { fake, renderer, undrawnTypes } = await renderText();

    await ReactThreeTestRenderer.act(async () =>
      fake.fonts._resolve(FONT_PATH, { ...trueTypeFontFile(), bytes: new ArrayBuffer(8) })
    );

    expect(drawnMeshes(renderer.scene)).toHaveLength(0);
    expect(undrawnTypes()).toEqual(['TextMesh']);
  });
});

describe('<CSGMesh3D> mesh with no surfaces', () => {
  it("names no type in the node's details", async () => {
    const placeholder: TscnInternalResource = {
      id: 'PlaceholderMesh_csg',
      type: 'PlaceholderMesh',
      data: {},
    };
    expect(await undrawnTypesFor(placeholder)).toEqual([]);
  });
});
