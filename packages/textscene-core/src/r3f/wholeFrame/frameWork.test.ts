import type * as THREE from 'three';
import { expect, it, onTestFinished } from 'vitest';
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
  /** Equal meshes share a geometry, and a second wrap of its groups would count each read twice. */
  const groupLists = new Set<object>();
  scene.traverse((object) => {
    const { isPointLight } = object as Partial<THREE.PointLight>;
    if (isPointLight) noteReads(object, ['decay'], () => reads.light++);
    if (!object.name.startsWith('Mesh')) return;
    groupLists.add((object as THREE.Mesh).geometry.groups);
    noteReads(object, DRAW_FIELDS, () => reads.mesh++);
  });
  for (const groups of groupLists) noteReads(groups, Object.keys(groups), () => reads.group++);
  Object.assign(reads, { light: 0, mesh: 0, group: 0 });
  renderer.render(scene, camera);
  return { ...reads };
}

/** The reads of one frame of `count` surfaces of each kind. */
async function readsOfSurfaces(count: number): Promise<FrameReads> {
  const canvas = await mountWholeFrame(manySurfaces(count));
  onTestFinished(canvas.unmount);
  return readsOfFrame(canvas);
}

const SCALE = 3;

it(
  'does at most three times the work for three times the meshes and surfaces',
  async () => {
    const small = await readsOfSurfaces(4);
    const large = await readsOfSurfaces(4 * SCALE);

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
    expect((await readsOfSurfaces(12)).light).toBe(2);
  },
  WHOLE_FRAME_TIMEOUT
);
