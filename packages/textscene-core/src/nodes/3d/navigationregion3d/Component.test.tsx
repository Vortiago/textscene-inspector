/**
 * <NavigationRegion3D> renders its NavigationMesh as a translucent overlay
 * (filled faces + edge lines), gated on the showNavigation toggle. The .tres is
 * injected into the 'resource' processor cache so it resolves synchronously.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode, TscnExternalResource } from '../../../parser/types';
import type { ParsedResource } from '../../../parser/parsedResource';
import { parseNavigationRegion3D } from './parser';
import { NavigationRegion3D } from './Component';
import { NAV_OVERLAY_COLOR } from '../../../r3f/navigationOverlay';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { ResourceLoader } from '../../../index';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { instanceAs } from '../testing/reactThreeTestInstance';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { preloadResource } from '../../../resources/testing/preloadResource';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { nearestGroupOrder } from '../../../r3f/testing/paintOrder';

const NAVMESH_TRES: ParsedResource = {
  resourceType: 'NavigationMesh',
  properties: {
    vertices: 'PackedVector3Array(0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1)',
    polygons: '[PackedInt32Array(0, 1, 2), PackedInt32Array(0, 2, 3)]',
  },
  extResources: [],
  subResources: [],
};

const EXT: TscnExternalResource[] = [{ id: '2_nav', path: 'res://navmesh.tres', type: 'NavigationMesh' }];

function makeLoaderWith(path: string, tres: ParsedResource): ResourceLoader {
  const loader = loaderServing();
  preloadResource(loader, 'resource', path, tres);
  return loader;
}

function navNode(): TscnNode {
  return {
    rawProperties: {},
    name: 'Nav',
    type: 'NavigationRegion3D',
    children: [],
    properties: parseNavigationRegion3D(
      { type: 'node', attributes: { type: 'NavigationRegion3D', name: 'Nav' } },
      { navigation_mesh: 'ExtResource("2_nav")' }
    ),
  };
}

async function render(showNavigation: boolean) {
  const loader = makeLoaderWith('res://navmesh.tres', NAVMESH_TRES);
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={{ navigation: showNavigation }}>
      <ResourceLoaderProvider loader={loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={EXT}>
          <NavigationRegion3D node={navNode()} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    </ViewShowProvider>
  );
  await settleLoads();
  return renderer;
}

describe('<NavigationRegion3D>', () => {
  it('renders a translucent green overlay mesh + edge lines from the navmesh', async () => {
    const renderer = await render(true);
    const overlay = renderer.scene
      .findAllByType('Mesh')
      .map((m) => instanceAs<THREE.Mesh>(m).material as THREE.MeshBasicMaterial)
      .find((mat) => mat?.transparent && mat.color?.getHex() === NAV_OVERLAY_COLOR);
    expect(overlay).toBeDefined();
    expect(overlay!.depthWrite).toBe(false);
    expect(renderer.scene.findAllByType('LineSegments').length).toBeGreaterThan(0);
  });

  it('draws the overlay after every scene surface, whatever its render_priority', async () => {
    const renderer = await render(true);
    const overlay = [
      ...renderer.scene.findAllByType('Mesh'),
      ...renderer.scene.findAllByType('LineSegments'),
    ];

    expect(overlay).toHaveLength(2);
    expect(
      Math.min(...overlay.map((part) => nearestGroupOrder(instanceAs<THREE.Object3D>(part))))
    ).toBeGreaterThan(0);
  });

  it('hides the overlay when showNavigation is off', async () => {
    const renderer = await render(false);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });
});
