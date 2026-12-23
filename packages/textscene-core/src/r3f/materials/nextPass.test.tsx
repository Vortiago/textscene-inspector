import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { drawnMeshes } from '../../nodes/3d/testing/reactThreeTestInstance';
import { untilTranslated } from '../../nodes/3d/testing/translatedMaterial';
import { nodeReference } from '../../resources/reading';
import { subResource } from '../../testing/subResource';
import { shadowCastingEffects } from '../shadowCasting';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import { drawnElementOf, NextPassChain } from './nextPass';

describe('drawnElementOf', () => {
  const skeleton = new THREE.Skeleton([new THREE.Bone()]);

  it('skins a triangles draw by the given skeleton, detached, in mesh space', () => {
    const { Drawn, skin } = drawnElementOf('triangles', skeleton);
    expect(Drawn).toBe('skinnedMesh');
    expect(skin).toEqual({ skeleton, bindMode: THREE.DetachedBindMode });
  });

  it.each([
    ['points', 'points'],
    ['lines', 'lineSegments'],
  ] as const)('keeps the %s primitive when a pass uses the surface skeleton', (primitive, tag) => {
    const { Drawn, skin } = drawnElementOf(primitive, skeleton);
    expect(Drawn).toBe(tag);
    expect(skin).toEqual({ godotSkeleton: skeleton });
    expect(drawnElementOf(primitive, null).skin).toEqual({ godotSkeleton: null });
  });

  it('draws a lines surface as line segments', () => {
    expect(drawnElementOf('lines', null).Drawn).toBe('lineSegments');
  });

  it('draws an unskinned triangles surface as a mesh', () => {
    expect(drawnElementOf('triangles', null).Drawn).toBe('mesh');
    expect(drawnElementOf('triangles', undefined).Drawn).toBe('mesh');
  });
});

it('keeps the alpha draws of each surface together across its overlay and both pass chains', async () => {
  const materials = [
    subResource('StandardMaterial3D', 'First', { transparency: '1', next_pass: 'SubResource("Last")' }),
    subResource('StandardMaterial3D', 'Last', { transparency: '1' }),
  ];
  const first = nodeReference('SubResource("First")', {
    internalResources: materials,
    externalResources: [],
  });
  const outline = new THREE.PlaneGeometry();
  const fill = new THREE.PlaneGeometry();
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={materials}>
      {[outline, fill].map((geometry) => (
        <NextPassChain
          key={geometry.uuid}
          geometry={geometry}
          primitive="triangles"
          sources={[first]}
          overlay={first}
          laterSurfaces={geometry === outline ? 1 : 0}
          godotLayers={1}
          shadow={shadowCastingEffects(undefined)}
        />
      ))}
    </SceneResourcesProvider>
  );
  try {
    const draws = await Promise.all(drawnMeshes(renderer.scene).map(untilTranslated));
    const orders = (part: THREE.BufferGeometry) =>
      draws.filter((draw) => draw.geometry === part).map((draw) => draw.renderOrder);
    const outlines = orders(outline);
    const fills = orders(fill);
    expect(outlines).toHaveLength(3);
    expect(fills).toHaveLength(3);
    expect(Math.min(...outlines)).toBeGreaterThan(Math.max(...fills));
  } finally {
    await renderer.unmount();
    outline.dispose();
    fill.dispose();
  }
});
