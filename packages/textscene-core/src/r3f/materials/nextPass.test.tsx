import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { drawnMeshes } from '../../nodes/3d/testing/reactThreeTestInstance';
import { untilTranslated } from '../../nodes/3d/testing/translatedMaterial';
import { nodeReference } from '../../resources/reading';
import { subResource } from '../../testing/subResource';
import { rangedShadowCastingEffects } from '../shadowCasting';
import { CulledInstance } from '../visibilityRange/culledInstance';
import { compareTransparentDraws } from '../../godot/rendering/drawSort';
import { LABEL_3D_SURFACES } from '../../godot/scene/label3d';
import { RepeatView } from '../../shaders/pipeline/repeats/surfaceRepeat';
import { fillTransparentKeys, type TransparentDraw } from '../../shaders/pipeline/transparentOrder';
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
    expect(skin).toMatchObject({ godotSkeleton: skeleton });
    expect(drawnElementOf(primitive, null).skin).toMatchObject({ godotSkeleton: null });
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
  const shadow = rangedShadowCastingEffects(undefined, new CulledInstance());
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={materials}>
      {[outline, fill].map((geometry) => (
        <NextPassChain
          key={geometry.uuid}
          geometry={geometry}
          primitive="triangles"
          sources={[first]}
          overlay={first}
          surfaceIndices={[geometry === outline ? LABEL_3D_SURFACES.outline : LABEL_3D_SURFACES.fill]}
          godotLayers={1}
          shadow={shadow}
        />
      ))}
    </SceneResourcesProvider>
  );
  try {
    const draws = await Promise.all(drawnMeshes(renderer.scene).map(untilTranslated));
    const list: TransparentDraw[] = draws.map((object) => ({
      object,
      id: object.id,
      geometry: object.geometry,
      material: object.material as THREE.Material,
      group: null,
      groupOrder: 0,
      renderOrder: object.renderOrder,
    }));
    fillTransparentKeys(list, new RepeatView());
    // render_forward_clustered.cpp:4147-4148
    list.sort((a, b) => compareTransparentDraws(a.transparentKey!, b.transparentKey!));
    expect(
      list.map((draw) => [draw.geometry === outline ? 'outline' : 'fill', draw.transparentKey!.pass])
    ).toEqual([
      ['fill', 3],
      ['fill', 2],
      ['fill', 1],
      ['outline', 3],
      ['outline', 2],
      ['outline', 1],
    ]);
  } finally {
    await renderer.unmount();
    outline.dispose();
    fill.dispose();
  }
});
