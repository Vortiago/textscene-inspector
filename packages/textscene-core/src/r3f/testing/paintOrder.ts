import * as THREE from 'three';
import { isMesh } from './threeNarrow';
import { canvasRenderOrder, layerRankOf, layerRanks } from '../canvasPaintOrder';
import { WORLD_CANVAS_LAYER } from '../lighting2d/canvasItemPlacement';

/** three's `groupOrder`: the nearest `Group` ancestor's render order, or 0 (r187 `WebGLRenderer.js:1882`). */
export function nearestGroupOrder(object: THREE.Object3D): number {
  for (let ancestor = object.parent; ancestor; ancestor = ancestor.parent) {
    if ((ancestor as THREE.Group).isGroup) return ancestor.renderOrder;
  }
  return 0;
}

/** The alpha order's key, smallest first. The 2D camera looks down -Z, so depth falls as z rises. */
export function paintKey(object: THREE.Object3D): [number, number, number] {
  const world = new THREE.Vector3();
  object.getWorldPosition(world);
  return [nearestGroupOrder(object), object.renderOrder, -world.z];
}

/** Orders two `paintKey`s as an array sort does: negative when `a` draws first. */
export function compareKeys(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < a.length; i++) {
    const [ai, bi] = [a[i]!, b[i]!];
    if (ai !== bi) return ai - bi;
  }
  return 0;
}

/** The world canvas's rank in a scene that declares no `CanvasLayer`. */
const WORLD_LAYER_RANK = layerRankOf(layerRanks([]), WORLD_CANVAS_LAYER);

/** The packed key of a world canvas item in a scene that declares no `CanvasLayer`. */
export function worldCanvasKey(zFinal: number, sequence: number): number {
  return canvasRenderOrder({ layerRank: WORLD_LAYER_RANK, zFinal, sequence });
}

/** Whether the packed `key` lies in the world canvas's `zFinal` bucket, at any sequence. */
export function isInZBucket(key: number, zFinal: number): boolean {
  return key >= worldCanvasKey(zFinal, 0) && key < worldCanvasKey(zFinal + 1, 0);
}

/** The first mesh drawn under `group`, which three orders by its nearest group's key. */
export function firstMeshUnder(group: THREE.Object3D): THREE.Object3D {
  let mesh: THREE.Object3D | undefined;
  group.traverse((o) => {
    if (!mesh && isMesh(o)) mesh = o;
  });
  if (!mesh) throw new Error(`expected a mesh under ${group.name}, found none`);
  return mesh;
}

/** The names of the objects under `root` that `isDrawn` accepts, in the order three paints them. */
export function namesInPaintOrder(
  root: THREE.Object3D,
  isDrawn: (object: THREE.Object3D) => boolean
): string[] {
  const drawn: Array<{ name: string; key: [number, number, number] }> = [];
  root.traverse((o) => {
    if (isDrawn(o)) drawn.push({ name: o.name, key: paintKey(firstMeshUnder(o)) });
  });
  return drawn.sort((a, b) => compareKeys(a.key, b.key)).map((d) => d.name);
}
