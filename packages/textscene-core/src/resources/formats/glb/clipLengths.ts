import type * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { gltfObjects, type GltfJsonObject } from '../../../godot/import/gltf';
import { keyTimeAccessors } from '../../../godot/import/gltfKeyTimes';
import { ANIM_MIN_LENGTH } from '../../../godot/scene/animation';

/** Gives each clip, listed as the glTF lists its animations, the length that Godot's importer stores. */
export async function setClipLengths(
  clips: readonly THREE.AnimationClip[],
  parser: GLTFParser,
  sceneNodes: ReadonlySet<number>
): Promise<void> {
  const animations = gltfObjects(parser.json.animations);
  const lengths = clips.map(async (clip, i) => {
    clip.duration = Math.max(ANIM_MIN_LENGTH, await lastKeyOf(animations[i]!, parser, sceneNodes));
  });
  await Promise.all(lengths);
}

async function lastKeyOf(
  animation: GltfJsonObject,
  parser: GLTFParser,
  sceneNodes: ReadonlySet<number>
): Promise<number> {
  const accessors = keyTimeAccessors(parser.json, animation, sceneNodes);
  const keyTimes: THREE.BufferAttribute[] = await Promise.all(
    accessors.map((accessor) => parser.getDependency('accessor', accessor))
  );
  let last = 0;
  for (const times of keyTimes) {
    for (let key = 0; key < times.count; key++) last = Math.max(last, times.getX(key));
  }
  return last;
}
