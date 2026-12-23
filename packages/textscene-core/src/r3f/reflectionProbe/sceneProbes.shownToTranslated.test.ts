import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext';
import { parseReflectionProbe } from '../../nodes/3d/reflectionprobe/parser';
import { heading } from '../../parser/testing/parserKit';
import { bakeAtlasLayers } from '../../shaders/sky/radiance/skyLayers';
import { nodeTestRenderer } from '../../testing/nodeTestRenderer';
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
  return { sceneProbes, settle };
}

describe('SceneProbes.shownToTranslated', () => {
  it('shows no probe of a scene with none', async () => {
    const { sceneProbes, settle } = await probesOver();
    settle();

    expect(sceneProbes.shownToTranslated()).toBeUndefined();
  });

  it('shows a captured probe, with the atlas it was captured in', async () => {
    const { sceneProbes, settle } = await probesOver(probeObject());
    settle();

    const shown = sceneProbes.shownToTranslated();

    expect([shown?.probes.length, shown?.atlas instanceof THREE.Texture]).toEqual([1, true]);
  });

  it('shows no probe to a capture, as Godot captures without them (edge case)', async () => {
    const { sceneProbes, settle } = await probesOver(probeObject());
    settle();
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
