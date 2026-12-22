import type * as THREE from 'three';
import { expect, it } from 'vitest';
import {
  cameraOnScene,
  manySurfaces,
  mountWholeFrame,
  WHOLE_FRAME_TIMEOUT,
  type WholeFrame,
} from './wholeFrame.testkit';

/** What a frame reads once for each draw it places, and more often only if a draw looks at the others. */
const DRAW_FIELDS = ['geometry', 'material', 'matrixWorld', 'parent', 'renderOrder'];

/** How often a frame reads a field of each light, a field of each mesh, and an entry of a draw group list. */
interface FrameReads {
  light: number;
  mesh: number;
  group: number;
}

/** Counts each read of `fields` of `target` with `note`, until the test ends with its scene. */
function noteReads(target: object, fields: readonly string[], note: () => void): void {
  for (const field of fields) {
    let value = (target as Record<string, unknown>)[field];
    Object.defineProperty(target, field, {
      configurable: true,
      enumerable: true,
      get: () => {
        note();
        return value;
      },
      set: (next) => {
        value = next;
      },
    });
  }
}

/** The reads of one frame of the open scene, after the frames that build its programs. */
function readsOfFrame({ renderer, scene }: WholeFrame): FrameReads {
  const camera = cameraOnScene();
  for (let frame = 0; frame < 3; frame++) renderer.render(scene, camera);
  const reads: FrameReads = { light: 0, mesh: 0, group: 0 };
  scene.traverse((object) => {
    const { isPointLight } = object as Partial<THREE.PointLight>;
    if (isPointLight) noteReads(object, ['decay'], () => reads.light++);
    if (!object.name.startsWith('Mesh')) return;
    noteReads(object, DRAW_FIELDS, () => reads.mesh++);
    const { groups } = (object as THREE.Mesh).geometry;
    noteReads(groups, Object.keys(groups), () => reads.group++);
  });
  renderer.render(scene, camera);
  return reads;
}

const SCALE = 3;

it(
  'does at most three times the work for three times the meshes and surfaces',
  async () => {
    const small = readsOfFrame(await mountWholeFrame(manySurfaces(4)));
    const large = readsOfFrame(await mountWholeFrame(manySurfaces(4 * SCALE)));

    expect(small.mesh).toBeGreaterThan(0);
    expect(small.group).toBeGreaterThan(0);
    expect(large.mesh).toBeLessThanOrEqual(small.mesh * SCALE);
    expect(large.group).toBeLessThanOrEqual(small.group * SCALE);
  },
  WHOLE_FRAME_TIMEOUT
);

it(
  'reads each light once for its row and once for three, however many surfaces it lights',
  async () => {
    expect(readsOfFrame(await mountWholeFrame(manySurfaces(12))).light).toBe(2);
  },
  WHOLE_FRAME_TIMEOUT
);
