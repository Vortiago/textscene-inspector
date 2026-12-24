import type { GLTFLoaderPlugin, GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { gltfObjectAt } from '../../../godot/import/gltf';
import { LISTED_ROOTS_NAMING_VERSION, parentlessGltfNodes } from '../../../godot/import/gltfImportNames';

/** A GLTFLoader plugin that leaves `parser.json` the one scene Godot imports, with the roots it gives it. */
export function importedSceneAlone(namingVersion: number): (parser: GLTFParser) => GLTFLoaderPlugin {
  return ({ json }) => ({
    name: 'textscene_imported_scene',
    beforeRoot: async () => {
      const scene = gltfObjectAt(json.scenes, json.scene ?? 0);
      if (!scene) return;
      const isListed = namingVersion >= LISTED_ROOTS_NAMING_VERSION;
      // A second scene makes GLTFLoader forget which glTF node each object stands for (`GLTFLoader.js:4652`).
      json.scenes = [isListed ? scene : { ...scene, nodes: parentlessGltfNodes(json) }];
      json.scene = 0;
    },
  });
}
