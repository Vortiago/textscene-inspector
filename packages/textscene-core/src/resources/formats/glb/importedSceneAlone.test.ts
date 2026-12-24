import { describe, expect, it } from 'vitest';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { createGLBMesh } from './glbProcessing';
import { godotNodeName } from './godotNodes';
import { importedSceneAlone } from './importedSceneAlone';
import { nodesGlb } from './testing/nodesGlb';
import { NO_SIDECAR } from './testing/noSidecar';

const TWO_SCENES = { scenes: [{ nodes: [0] }, { name: 'Yard', nodes: [1, 0] }] };

describe('importedSceneAlone', () => {
  async function scenesAfter(json: Record<string, unknown>, namingVersion = 2) {
    await importedSceneAlone(namingVersion)({ json } as unknown as GLTFParser).beforeRoot!();
    return { scene: json.scene, scenes: json.scenes };
  }

  it('leaves the scene that the file names', async () => {
    expect(await scenesAfter({ ...TWO_SCENES, scene: 1 })).toEqual({
      scene: 0,
      scenes: [TWO_SCENES.scenes[1]],
    });
  });

  it('leaves the first scene of a file that names none', async () => {
    expect(await scenesAfter({ ...TWO_SCENES })).toEqual({ scene: 0, scenes: [TWO_SCENES.scenes[0]] });
  });

  it('leaves a file whose scene does not exist as it is (edge case)', async () => {
    expect(await scenesAfter({ ...TWO_SCENES, scene: 2 })).toEqual({ scene: 2, scenes: TWO_SCENES.scenes });
  });

  // gltf_document.cpp:655-676
  it('gives a scene of Godot 4.4 each node with no parent, in node order', async () => {
    const nodes = [{ children: [1] }, {}, {}];
    const scenes = [{ name: 'Yard', nodes: [2] }];
    expect((await scenesAfter({ nodes, scenes }, 1)).scenes).toEqual([{ name: 'Yard', nodes: [0, 2] }]);
  });
});

describe('a glTF with a node outside its first scene', () => {
  const glb = (scene: number) =>
    nodesGlb(
      [
        { name: 'Body', mesh: 0 },
        { name: 'Door', mesh: 0 },
      ],
      { ...TWO_SCENES, scene }
    );
  const legacy = {
    ...NO_SIDECAR,
    importOptions: { ...NO_SIDECAR.importOptions, namingVersion: 1 },
  };

  it.each([
    ['its first scene', 0, NO_SIDECAR, ['Body']],
    ['its second scene', 1, NO_SIDECAR, ['Door', 'Body']],
    ['its first scene as Godot 4.4 did', 0, legacy, ['Body', 'Door']],
  ])('loads the named nodes of %s', async (_, scene, options, names) => {
    expect((await createGLBMesh(glb(scene), options)).children.map(godotNodeName)).toEqual(names);
  });
});
