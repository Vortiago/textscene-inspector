import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext';
import { parseReflectionProbe } from '../../nodes/3d/reflectionprobe/parser';
import { heading } from '../../parser/testing/parserKit';
import { bakeAtlasLayers } from '../../shaders/sky/radiance/skyLayers';
import { nodeTestRenderer } from '../../testing/nodeTestRenderer';
import { fireSceneRender } from '../testing/fireSceneRender';
import { setCameraCullMask, setVisualLayers } from '../visualLayers';
import { drawAsProbeCapture } from '../testing/worldRenders';
import { rootViewportDescription } from '../viewportRender/viewportDescription';
import { ReflectionProbeObject } from './reflectionProbeObject';
import { SceneProbes } from './sceneProbes';

function probeObject(): ReflectionProbeObject {
  const object = new ReflectionProbeObject();
  object.probe = parseReflectionProbe(heading('ReflectionProbe', { name: 'Probe' }), {});
  object.treeOrder = [0];
  return object;
}

/** Probes over `probes` in a scene, and a function that updates them through the frames a capture takes. */
async function probesOver(...probes: ReflectionProbeObject[]) {
  const { renderer } = await nodeTestRenderer();
  const scene = new THREE.Scene();
  for (const probe of probes) scene.add(probe);
  scene.updateMatrixWorld();
  const sceneProbes = new SceneProbes(renderer, scene);
  const settle = () => {
    for (let frame = 0; frame <= COMMIT_FRAMES_AFTER_SETTLE; frame += 1)
      sceneProbes.update(false, {
        clearColor: new THREE.Color(),
        viewport: rootViewportDescription(null),
        fastFilterQuality: 'low',
        bakeAtlasLayers,
      });
  };
  /** The probes a translated surface reads in a render through a camera of `cullMask`. */
  const shownThrough = (cullMask?: number) => {
    const camera = new THREE.Camera();
    if (cullMask !== undefined) setCameraCullMask(camera, cullMask);
    fireSceneRender(scene, camera);
    return sceneProbes.shownToTranslated();
  };
  return { sceneProbes, settle, shownThrough };
}

describe('SceneProbes.shownToTranslated', () => {
  it('shows no probe of a scene with none', async () => {
    const { settle, shownThrough } = await probesOver();
    settle();

    expect(shownThrough()).toBeUndefined();
  });

  it('shows a captured probe, with the atlas it was captured in', async () => {
    const { settle, shownThrough } = await probesOver(probeObject());
    settle();

    const shown = shownThrough();

    expect([shown?.probes.length, shown?.atlas instanceof THREE.Texture]).toEqual([1, true]);
  });

  it('shows each camera the probes on its mask, with the layer each captured into', async () => {
    const other = probeObject();
    other.treeOrder = [1];
    setVisualLayers(other, 2);
    const { settle, shownThrough } = await probesOver(probeObject(), other);
    settle();
    settle();

    const layersThrough = (cullMask: number) =>
      shownThrough(cullMask)?.probes.map(({ atlasLayer }) => atlasLayer) ?? [];

    expect([3, 1, 2, 4, 3].map(layersThrough)).toEqual([[1, 0], [0], [1], [], [1, 0]]);
  });

  it('shows no probe to a capture, as Godot captures without them (edge case)', async () => {
    const { sceneProbes, settle, shownThrough } = await probesOver(probeObject());
    settle();
    expect(shownThrough()?.probes).toHaveLength(1);
    let shown: unknown = 'unread';

    drawAsProbeCapture(
      { isInterior: false, hasShadows: true, isRealTime: false, meshLodThreshold: 1 },
      () => {
        shown = sceneProbes.shownToTranslated();
      }
    );

    expect(shown).toBeUndefined();
  });
});
